import type { IAppMigration, IMigration, IMigrationOperation } from 'herp-types';
import { FEATURE_HID_PREFIX, FEATURE_TYPE, hidPattern } from 'herp-types';
import { createHash } from 'node:crypto';
import Semver from 'semver';
import MigrationService from '../../migrations/MigrationService.js';
import type { MigrationProgress } from '../../migrations/MigrationExecutor.js';
import AdministrationError from '../../systemLogMessages/AdministrationError.js';
import AppError from '../AppError.js';
import ConfigTypeRegistry from '../../configTypes/ConfigTypeRegistry.js';
import { configNameParamsOf, configNameProblems } from '../../configTypes/configNames.js';
import { migrationsOfUnits } from '../../features/deliverySelection.js';
import { CORE_ON_OWN_FEATURE, coreBuildsOnOwnFeature, describe, notRequiredTail, schemaTypeOf } from '../../features/deliveryMessages.js';
import { UnitNames, ownedBundlesOf, unitFeatureOf, unitKey, type IDeliveryUnit } from '../../features/deliveryUnits.js';
import type { IUnitScope } from './deliveryContext.js';
import { withMissingTargetsSkipped } from '../../migrations/configOperations/helpers.js';
import { consoleError, consoleLog, consoleWarn } from '../../utils/helper.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file The migrations an app ships: which of them an install or update runs (selectMigrations),
 * the identity each is tracked under (appMigrationKey), the validation that refuses a set before the
 * first write of the installation (validateAppMigrations: actions outside the app contract or of no
 * adapter, an operation that writes a feature, the system bundle, a workflow runAs, a feature param,
 * a value that is no config name, targets nothing knows, a migration's `feature` that is no
 * feature of the package in the migration's bundle, and, in the unit scope of a run, a target in a
 * unit the migration's unit may not build on because its requires do not declare it), and applying
 * them (applyAppMigrations).
 * A run names the features whose migrations may run (IApplyAppMigrationsOptions). The migrations of
 * every other feature are left out and, once the migration step went through, marked as applied, so
 * a retry never runs them either. A feature whose objects did not all arrive skips a missing target.
 */

/**
 * Which of an app's migrations to apply.
 *
 * An app ships its whole update path, so the core picks the stretch between what is installed
 * and what is being installed. `from` omitted marks a **fresh installation**, and then nothing runs:
 * the shipped configuration already is the target state, and replaying the history that led to it
 * would at best be redundant and at worst destructive — a `renameField` has nothing to rename.
 */
export interface IMigrationRange {
    /** Currently installed app version. Omitted on a fresh installation. */
    from?: string;
    /** Version being installed. */
    to: string;
}

/** How a run applies the migrations of an app. */
export interface IApplyAppMigrationsOptions {
    /**
     * The features whose migrations this run may run (deliveryPlan.runFeatures). Every caller
     * names them: the migrations of every other feature are marked as applied without running. A
     * run of the core alone passes an empty set.
     */
    runFeatures: ReadonlySet<string>;
    /**
     * The features of `runFeatures` whose objects did not all arrive on the instance
     * (deliveryPlan.incompleteFeatures). Their migrations skip an operation whose target is
     * missing: the delivery of the run brings that object in its new shape. Left out, every
     * migration fails on a missing target.
     */
    incompleteFeatures?: ReadonlySet<string>;
}

/**
 * Order by version, keeping the incoming order within one version.
 *
 * The SDK hands migrations over in filename order, which is how an app author sequences several
 * migrations of the same version. Array.prototype.sort is stable, so comparing only the versions
 * preserves that.
 */
function byVersion(a: IAppMigration, b: IAppMigration): number {
    return Semver.compare(a.version, b.version);
}

/**
 * Select the migrations that lie between the installed and the target version.
 *
 * Exported for the tests: this is the whole correctness of the update path in one function, and the
 * interesting cases (fresh install, multi-version jump, downgrade, equal versions) are far easier to
 * pin down here than through an installation.
 */
export function selectMigrations(
    migrations: Array<IAppMigration>,
    range: IMigrationRange,
): Array<IAppMigration> {
    // A fresh installation gets the state, never the history that produced it.
    if (!range.from) {
        return [];
    }

    // An app is free to carry any version string — an externally hosted one might report "v1".
    // Without two comparable versions there is no range, and guessing one would risk running a
    // mutative migration that was never meant for this instance.
    if (!Semver.valid(range.from) || !Semver.valid(range.to)) {
        return [];
    }

    // A downgrade cannot be expressed by migrations — they only ever run forwards. Selecting
    // nothing is the honest answer; the caller decides whether to refuse the whole operation.
    if (Semver.lt(range.to, range.from)) {
        return [];
    }

    return migrations
        .filter((migration) => Semver.gt(migration.version, range.from) && Semver.lte(migration.version, range.to))
        .sort(byVersion);
}

/**
 * The operations an app is allowed to ship in a migration.
 *
 * Everything `ensure*` (idempotent config writes), plus the structural data operations an update
 * path legitimately needs — each of which names the entity and bundle it touches, so an operator
 * can read what it does. What is *not* here is deliberate: `script` and `databaseScript` execute
 * arbitrary pipelines or modules against any collection, which no review can make legible — a
 * app that needs one is asking for the core's keys.
 */
const ALLOWED_DATA_ACTIONS = new Set([
    'addField', 'removeField', 'renameField', 'changeFieldType', 'setDefault',
    'renameEntity', 'removeEntity',
    // The one way an entry leaves a list a delivery only adds to (a placement, an action, a column,
    // an enum item) — an app ships it when it stops delivering the entry.
    'removeConfigurationListEntry',
]);

function isAllowedServiceAction(action: string): boolean {
    return /^ensure[A-Z]/.test(action) || ALLOWED_DATA_ACTIONS.has(action);
}

/**
 * The stable identity a shipped migration is tracked under.
 *
 * The files the core writes get fresh `_mid`s per run, so they cannot say "this already happened".
 * This key can: app, version, and a fingerprint of the migration's content — so a retried
 * update skips exactly the migrations that already ran, and an author who edits one between
 * attempts gets the edited one executed. The label is part of the content on purpose: two
 * migrations of one version may legitimately carry identical operations, and without it the second
 * would be mistaken for the first. The feature is part of it too. A migration without one keeps the
 * key it always had, because JSON.stringify leaves out a key whose value is undefined.
 */
export function appMigrationKey(appName: string, migration: IAppMigration): string {
    const fingerprint = createHash('sha256')
        .update(JSON.stringify({ label: migration.label, operations: migration.operations, feature: migration.feature }))
        .digest('hex')
        .slice(0, 12);
    return `AppMigration.${appName}.${migration.version}.${fingerprint}`;
}

/** The shape of a delivered config object as far as target validation cares. */
interface IDeliveredConfiguration {
    type: string;
    _hid?: string;
    bundle?: string;
    name?: string;
    fields?: Record<string, unknown>;
    [key: string]: unknown;
}

/**
 * Refuse a shipped migration set the core would not, or must not, run.
 *
 * Called from the install/update validation step — before the first write, where the operator sees
 * the reason — and again defensively by {@link applyAppMigrations}. The classes of refusal:
 * an operation that writes a feature (a feature is installed by the selection of a run, never by a
 * migration); an action outside the app contract (see {@link isAllowedServiceAction}); an action no
 * registered adapter supports at all — a typo that would otherwise be reported "done" without
 * anything having happened; an operation carrying a workflow's `runAs`, which only the operator
 * picks; an operation carrying a `feature`, with any value, because the delivered configuration
 * says what a document belongs to and runs after the migrations;
 * a migration bundle or an operation param that names a config file by something that is no
 * config name (configNames), which the write would refuse only after the installation's earlier
 * writes; and, when the delivered configurations are handed in, an operation whose target entity
 * or field exists neither today nor in the delivery. That last check is what
 * keeps the migrations-before-configuration order honest: a migration referencing state that
 * nothing ships would wedge the update at apply time, in a retry loop far harder to read than a
 * validation message — and a typo'd setDefault target would otherwise write a bogus field onto
 * every document while the config side silently skips. Last, a migration's `feature` must be a
 * Feature hid, and with the delivered configurations at hand a feature yml of the package whose
 * bundle has the name of the migration's bundle.
 *
 * A run hands in its unit scope too (`scope`, deliveryContext.ts). What the other apps of the run
 * deliver before it (scope.coDelivered) is then a known target as well. And every operation that
 * passes the checks above is checked by unit (migrationUnitsOf): a target in a unit the migration's
 * unit may not build on is a line in the words of the strict reference check. Those lines refuse
 * the run where scope.strictRefuses says so. Elsewhere the run goes on, and they are handed to
 * `warn` once the set passes every other check (without `warn` they go to the console). The
 * defensive call before the apply passes no scope and checks no unit.
 */
export async function validateAppMigrations(
    migrations: Array<IAppMigration> | undefined,
    delivered?: Array<IDeliveredConfiguration>,
    scope?: IUnitScope,
    warn?: (lines: Array<string>) => void,
): Promise<void> {
    if (!migrations?.length) {
        return;
    }

    const executor = MigrationService.getInstance().executor;
    const problems: Array<string> = [];
    /** The lines of the unit check that do not refuse this run. */
    const warnings: Array<string> = [];
    const targets = delivered ? await knownMigrationTargets([...delivered, ...(scope?.coDelivered ?? [])]) : undefined;
    const features = delivered && migrations.some((migration) => migration.feature !== undefined)
        ? await deliveredFeatures(delivered)
        : undefined;
    const units = delivered && scope ? migrationUnitsOf(delivered, scope) : undefined;
    /** Where the lines of the unit check go: they refuse, or they are warnings (strictLinesRefuse decides). */
    const unitLines = scope?.strictRefuses === false ? warnings : problems;

    for (const migration of migrations) {
        const ofFeature = featureProblems(migration, features);
        problems.push(...ofFeature.map((problem) => `${migration.label} (${migration.version}): ${problem}`));
        // A migration whose feature is refused already has no unit to check.
        const unit = units && ofFeature.length === 0 ? units.unitOf(migration) : undefined;
        // The system bundle is the core's own configuration and data (users, api keys, meta). No
        // app delivery has business there. Shared bundles like masterdata stay open. There is no
        // full ownership model per bundle yet, but the rule for the system bundle is already clear.
        if (String(migration.bundle) === 'system') {
            problems.push(`${migration.label} (${migration.version}): an app migration may not target the system bundle`);
        }
        for (const problem of configNameProblems({ bundle: migration.bundle }, ['bundle'])) {
            problems.push(`${migration.label} (${migration.version}): ${problem}`);
        }

        for (const operation of migration.operations) {
            const params = operation.params as Record<string, unknown>;

            // A feature is installed by the selection of a run, which writes its yml before its
            // documents. A migration that writes or removes one would bypass the choice.
            if (ConfigTypeRegistry.getInstance().operationFor(operation.action)?.descriptor.type === FEATURE_TYPE) {
                problems.push(`${migration.label} (${migration.version}): "${operation.action}" writes a feature — a feature is installed by the selection only`);
                continue;
            }
            if (!isAllowedServiceAction(operation.action)) {
                problems.push(`${migration.label} (${migration.version}): "${operation.action}" is not an operation an app may ship`);
                continue;
            }
            if (!executor.supportsAction(operation.action)) {
                problems.push(`${migration.label} (${migration.version}): no adapter implements "${operation.action}" — most likely a typo`);
                continue;
            }
            if (String(params?.bundle ?? '') === 'system') {
                problems.push(`${migration.label} (${migration.version}): "${operation.action}" targets the system bundle, which no app may touch`);
                continue;
            }
            // A workflow's runAs, refused as in validateAppConfigurations: a migration is only another
            // road to the same yml key (ensureWorkflow writes it, setting and clearing alike).
            if (params?.runAs !== undefined) {
                problems.push(`${migration.label} (${migration.version}): "${operation.action}" carries runAs, which no app may ship — the operator alone picks the user a workflow runs as`);
                continue;
            }
            // The feature a document belongs to is no business of a migration. The delivered
            // configuration says it. It runs after the migrations and sets or clears the key as the
            // owner. A writer reads the param, and on an update the feature it names may not be in
            // the tree yet. So no value is taken, also not null or "".
            if (params?.feature !== undefined) {
                problems.push(`${migration.label} (${migration.version}): "${operation.action}" carries feature, which no app migration may ship — the delivered configuration says what a document belongs to`);
                continue;
            }
            const nameProblems = configNameProblems(params ?? {}, configNameParamsOf(operation.action));
            if (nameProblems.length) {
                problems.push(...nameProblems.map((problem) => `${migration.label} (${migration.version}): "${operation.action}" ${problem}`));
                continue;
            }

            if (!targets) {
                continue;
            }

            // Target sanity, against what exists plus what this very delivery and the other apps of
            // the run ship. Entity names only — bundles are not resolved here — so this is a typo
            // gate. The unit check below is the ownership one.
            const entity = String(params?.entity ?? '');
            if (entity && !targets.entities.has(entity)) {
                problems.push(`${migration.label} (${migration.version}): "${operation.action}" targets entity "${entity}", which neither exists nor is delivered`);
                continue;
            }

            // The one operation whose data half writes a key onto every document: a typo'd field
            // name must not pass just because the config half now tolerates it.
            if (operation.action === 'setDefault') {
                const field = String(params?.name ?? '');
                if (field && !targets.fields.has(field)) {
                    problems.push(`${migration.label} (${migration.version}): setDefault targets field "${field}", which neither exists nor is delivered`);
                    continue;
                }
            }

            if (units && unit) {
                unitLines.push(...await units.linesOf(migration, unit, operation));
            }
        }
    }

    if (problems.length) {
        throw new AppError('badData', `The shipped migrations cannot be applied: ${problems.join(' | ')}`);
    }
    if (warnings.length) {
        (warn ?? ((lines: Array<string>) => lines.forEach((line) => consoleWarn(line))))(warnings);
    }
}

/** A document a migration target is looked up in: one of the package, of another app of the run, or of the instance. */
type TargetDocument = Readonly<Record<string, unknown>>;

/** A target of an operation: how a line names it, and its hid and type when one is found. */
interface IMigrationTarget {
    /** The target as a line names it: `entity "order"`, `field "note"`, `menu "billing"`. */
    named: string;
    hid: string | undefined;
    /** The type of the document the hid names: for a create, the bundle it lands in. */
    type: string;
}

/** The unit check of the migrations of a run, by the rule of migrationUnitsOf. */
interface IMigrationUnits {
    /** The unit a migration belongs to. */
    unitOf(migration: IAppMigration): IDeliveryUnit;
    /** The lines of an operation of a migration of `unit`: one per unit of its targets the unit may not build on. */
    linesOf(migration: IAppMigration, unit: IDeliveryUnit, operation: IMigrationOperation): Promise<Array<string>>;
}

/** The documents of a type the instance holds, best-effort: none without the registries. */
async function instanceDocumentsOf(type: string): Promise<ReadonlyArray<TargetDocument>> {
    try {
        const { default: ConfigurationService } = await import('../../configurations/ConfigurationService.js');
        return await ConfigurationService.getInstance().getConfigurationsByType(type);
    } catch {
        // Then the package and the other apps of the run alone know the targets.
        return [];
    }
}

/** A text param of an operation, or undefined when it is empty or no text. */
function textOf(value: unknown): string | undefined {
    return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * The unit check of the migrations of a run: the strict reference rule for the targets of a
 * migration. A migration belongs to the core of the bundle of the package whose bundle yml has the
 * name of migration.bundle (else the core of the manifest bundle), or to its `feature` there. Each
 * operation reaches targets:
 * - an entity, by the name of its bundle and its name (the `entity` param; `from` of renameEntity,
 *   `name` of removeEntity), else by its entityHid;
 * - a field, by the key its entity holds it under (`name`, `from` of renameField) in the package
 *   (the owner and the docks), in what the other apps of the run deliver, then on the instance;
 *   the field hid that addField (`_hid`) and ensureFieldInEntity (`field`) name;
 * - the document an ensure of a registered type or a removeConfigurationListEntry writes, found
 *   the way its writer finds it: by its name (a translation by its language) in the bundle of
 *   `bundleHid`, else of the name `bundle`. Nothing found is a create: its target is the bundle it
 *   lands in. A `_hid` that names another document is a target too. An ensure of a field or a
 *   bundle finds its document by its hid first, as their writers do.
 * Each target is looked up in the package, then in what the other apps deliver, then on the
 * instance. Its unit comes from the scope: a package owner first, so an object of the package
 * belongs to the unit that delivers it. A document of the instance the scope does not know (a plan
 * that did not read the instance) belongs to its bundle and its feature. A system object and a
 * target nobody knows give no line: the name checks of validateAppMigrations name a typo. One line
 * per operation and target unit, naming the first target there:
 * - the core reaches a feature of its own bundle: `the core never builds on a feature of its bundle`;
 * - any other unit outside what the migration's unit may build on: what to add to its requires.
 */
function migrationUnitsOf(delivered: ReadonlyArray<IDeliveredConfiguration>, scope: IUnitScope): IMigrationUnits {
    const instance = new Map<string, Promise<ReadonlyArray<TargetDocument>>>();
    const allowed = new Map<string, ReadonlySet<string>>();
    const owned = ownedBundlesOf(delivered, scope.ownBundle);

    /** The documents of a type: the package, then what the other apps deliver, then the instance. */
    const documentsOf = async (type: string): Promise<Array<TargetDocument>> => {
        const held = instance.get(type) ?? instanceDocumentsOf(type);
        instance.set(type, held);
        return [...delivered, ...scope.coDelivered, ...await held].filter((document) => schemaTypeOf(document) === type);
    };
    const bundlesNamed = async (name: unknown): Promise<Set<string>> => {
        const wanted = textOf(name);
        const bundles = wanted === undefined ? [] : (await documentsOf('bundle')).filter((document) => document.name === wanted);
        return new Set(bundles.map((document) => String(document._hid)));
    };
    /** The hid of a document of a type in the bundle of a name, by its name (a translation by its language). */
    const hidNamed = async (type: string, bundleName: unknown, name: string): Promise<string | undefined> => {
        if (type === 'bundle') {
            return [...await bundlesNamed(name)][0];
        }
        const bundles = await bundlesNamed(bundleName);
        const found = (await documentsOf(type)).find((document) => (
            typeof document._hid === 'string' && bundles.has(String(document.bundle)) && String(document.name ?? document.language) === name
        ));
        return found === undefined ? undefined : String(found._hid);
    };
    const nameOfEntity = async (hid: string): Promise<string | undefined> => (
        textOf((await documentsOf('entity')).find((document) => document._hid === hid)?.name)
    );
    /** The field hid an entity holds under a key. */
    const fieldOf = async (entity: string, key: string): Promise<string | undefined> => {
        for (const document of await documentsOf('entity')) {
            const fields = document.fields;
            if (document._hid === entity && fields && typeof fields === 'object' && Object.prototype.hasOwnProperty.call(fields, key)) {
                return String((fields as Record<string, unknown>)[key]);
            }
        }
        return undefined;
    };

    const entityTarget = async (params: Record<string, unknown>, name: unknown): Promise<IMigrationTarget | undefined> => {
        const named = textOf(name);
        const hid = (named === undefined ? undefined : await hidNamed('entity', params.bundle, named)) ?? textOf(params.entityHid);
        const shown = named ?? (hid === undefined ? undefined : await nameOfEntity(hid) ?? hid);
        return shown === undefined ? undefined : { named: describe({ type: 'entity', name: shown }), hid, type: 'entity' };
    };
    const fieldTargets = async (entity: IMigrationTarget | undefined, key: unknown, hid?: unknown): Promise<Array<IMigrationTarget>> => {
        const named = textOf(key);
        const found = textOf(hid) ?? (named !== undefined && entity?.hid !== undefined ? await fieldOf(entity.hid, named) : undefined);
        const shown = named ?? found;
        return shown === undefined ? [] : [{ named: describe({ type: 'field', name: shown }), hid: found, type: 'field' }];
    };
    const documentTargets = async (type: unknown, params: Record<string, unknown>): Promise<Array<IMigrationTarget>> => {
        if (textOf(type) === undefined) {
            return [];
        }
        const kind = schemaTypeOf({ type });
        const name = textOf(params.name) ?? textOf(params.language);
        const given = textOf(params._hid);
        if (kind === 'field' || kind === 'bundle') {
            const hid = given ?? (name === undefined ? undefined : await hidNamed(kind, params.bundle, name));
            const shown = name ?? hid;
            return shown === undefined ? [] : [{ named: describe({ type: kind, name: shown }), hid, type: kind }];
        }
        // As the writer finds it: by its name in the bundle of bundleHid, else of the bundle name.
        const bundleHid = textOf(params.bundleHid);
        const bundles = bundleHid === undefined ? await bundlesNamed(params.bundle) : new Set([bundleHid]);
        const found = name === undefined ? undefined : (await documentsOf(kind)).find((document) => (
            typeof document._hid === 'string' && bundles.has(String(document.bundle)) && String(document.name ?? document.language) === name
        ));
        const shown = name ?? given;
        if (shown === undefined) {
            return [];
        }
        const named = describe({ type: kind, name: shown });
        const targets: Array<IMigrationTarget> = found === undefined
            // A create lands in its bundle.
            ? [{ named, hid: [...bundles][0], type: 'bundle' }]
            : [{ named, hid: String(found._hid), type: kind }];
        return given === undefined || given === found?._hid ? targets : [...targets, { named, hid: given, type: kind }];
    };
    /** The names of the units of the instance, for a unit the scope does not know. */
    let instanceNames: Promise<UnitNames> | undefined;
    const unitNameOnInstance = async (unit: IDeliveryUnit): Promise<string> => {
        instanceNames ??= Promise.all([documentsOf('bundle'), documentsOf(FEATURE_TYPE)]).then(([bundles, features]) => new UnitNames([], [...bundles, ...features]));
        return (await instanceNames).unit(unit);
    };
    /** The unit of a document of the instance by its hid, when the scope does not know it. */
    const unitOnInstance = async (type: string, hid: string): Promise<IDeliveryUnit | 'system' | undefined> => {
        const document = (await documentsOf(type)).find((candidate) => candidate._hid === hid && candidate.deleted !== true);
        const bundle = type === 'bundle' ? hid : textOf(document?.bundle);
        if (document === undefined || bundle === undefined) {
            return undefined;
        }
        if (scope.unitOf(bundle) === 'system') {
            return 'system';
        }
        const feature = unitFeatureOf(document);
        return feature === undefined ? { bundle } : { bundle, feature };
    };

    /** The targets an operation reaches, by the rule of the function header. */
    const targetsOf = async (operation: IMigrationOperation): Promise<Array<IMigrationTarget | undefined>> => {
        const params = (operation.params ?? {}) as Record<string, unknown>;
        switch (operation.action) {
            case 'setDefault':
            case 'removeField':
            case 'changeFieldType': {
                const entity = await entityTarget(params, params.entity);
                return [entity, ...await fieldTargets(entity, params.name)];
            }
            case 'renameField': {
                const entity = await entityTarget(params, params.entity);
                return [entity, ...await fieldTargets(entity, params.from)];
            }
            case 'addField':
                return [await entityTarget(params, params.entity), ...textOf(params._hid) === undefined ? [] : await fieldTargets(undefined, params.name, params._hid)];
            case 'ensureFieldInEntity':
                return [await entityTarget(params, params.entity), ...await fieldTargets(undefined, params.key, params.field)];
            case 'renameEntity':
                return [await entityTarget(params, params.from)];
            case 'removeEntity':
                return [await entityTarget(params, params.name)];
            case 'removeConfigurationListEntry':
                return documentTargets(params.configType, params);
            default: {
                const registered = ConfigTypeRegistry.getInstance().operationFor(operation.action);
                if (registered?.verb !== 'ensure') {
                    return [];
                }
                const written = await documentTargets(registered.descriptor.type, params);
                // An ensureField that names an entity docks the field into it as well.
                return registered.descriptor.type === 'field' && textOf(params.entity) !== undefined ? [...written, await entityTarget(params, params.entity)] : written;
            }
        }
    };

    return {
        unitOf: (migration) => {
            const named = delivered.find((document) => (
                document.type === 'bundle' && typeof document._hid === 'string' && owned.has(document._hid) && document.name === String(migration.bundle)
            ));
            const bundle = named === undefined ? scope.ownBundle : String(named._hid);
            return migration.feature === undefined ? { bundle } : { bundle, feature: String(migration.feature) };
        },
        linesOf: async (migration, unit, operation) => {
            const key = unitKey(unit);
            const mayReach = allowed.get(key) ?? scope.allowedUnits(unit);
            allowed.set(key, mayReach);
            const reached = new Set<string>();
            const lines: Array<string> = [];
            for (const target of await targetsOf(operation)) {
                const known = target?.hid === undefined ? undefined : scope.unitOf(target.hid);
                const to = known ?? (target?.hid === undefined ? undefined : await unitOnInstance(target.type, target.hid));
                if (target === undefined || to === undefined || to === 'system' || reached.has(unitKey(to))) {
                    continue;
                }
                reached.add(unitKey(to));
                const head = `${migration.label} (${migration.version}): "${operation.action}" targets ${target.named} of `
                    + `${known === undefined ? await unitNameOnInstance(to) : scope.unitName(to)} — `;
                if (coreBuildsOnOwnFeature(unit, to)) {
                    lines.push(`${head}${CORE_ON_OWN_FEATURE}`);
                } else if (!mayReach.has(unitKey(to))) {
                    lines.push(`${head}${notRequiredTail(scope.unitName(unit), to)}`);
                }
            }
            return lines;
        },
    };
}

/** A feature yml of the package: its name and the name of its bundle, when that is known. */
interface IDeliveredFeature {
    name: string;
    bundleName?: string;
}

/**
 * The features the package delivers, by hid, with the name of their bundle. The name comes from a
 * bundle yml of the package. A bundle the package does not ship (the bundle of the manifest may
 * already lie on the instance) is looked up on the instance, best-effort.
 */
async function deliveredFeatures(delivered: Array<IDeliveredConfiguration>): Promise<Map<string, IDeliveredFeature>> {
    const bundleNames = new Map<string, string>();
    const remember = (configuration: IDeliveredConfiguration): void => {
        if (configuration.type === 'bundle' && configuration._hid && configuration.name && !bundleNames.has(String(configuration._hid))) {
            bundleNames.set(String(configuration._hid), String(configuration.name));
        }
    };
    delivered.forEach(remember);

    const featureYmls = delivered.filter((configuration) => configuration.type === FEATURE_TYPE && configuration._hid);
    if (featureYmls.some((feature) => !bundleNames.has(String(feature.bundle)))) {
        try {
            const { default: ConfigurationService } = await import('../../configurations/ConfigurationService.js');
            const existing = await ConfigurationService.getInstance().getConfigurationsByType('bundle');
            for (const configuration of existing) {
                remember(configuration as IDeliveredConfiguration);
            }
        } catch {
            // Without the registries the package alone names the bundles — stricter, never looser.
        }
    }

    return new Map(featureYmls.map((feature) => [String(feature._hid), {
        name: String(feature.name ?? feature._hid),
        bundleName: bundleNames.get(String(feature.bundle)),
    }]));
}

/**
 * What is wrong with the feature a migration names. A feature's migration runs only where the
 * feature is installed, so the feature must be one the package delivers, and the migration runs in
 * the bundle of that feature. Without the package only the shape of the hid is checked.
 */
function featureProblems(migration: IAppMigration, features: Map<string, IDeliveredFeature> | undefined): Array<string> {
    const feature = migration.feature;
    if (feature === undefined) {
        return [];
    }
    if (typeof feature !== 'string' || !hidPattern(FEATURE_HID_PREFIX).test(feature)) {
        return [`feature "${String(feature)}" is no Feature hid`];
    }
    if (!features) {
        return [];
    }
    const delivered = features.get(feature);
    if (!delivered) {
        return [`feature ${feature} is no feature this package delivers`];
    }
    if (delivered.bundleName !== String(migration.bundle)) {
        return [`feature "${delivered.name}" belongs to bundle "${delivered.bundleName ?? 'unknown'}", not to "${migration.bundle}" — a migration runs in the bundle of its feature`];
    }
    return [];
}

/** Every entity and field name an operation may legitimately reference: current state ∪ delivery. */
async function knownMigrationTargets(
    delivered: Array<IDeliveredConfiguration>,
): Promise<{ entities: Set<string>; fields: Set<string> }> {
    const entities = new Set<string>();
    const fields = new Set<string>();

    const collect = (configuration: IDeliveredConfiguration): void => {
        if (configuration.type === 'entity') {
            if (configuration.name) { entities.add(String(configuration.name)); }
            for (const key of Object.keys(configuration.fields ?? {})) {
                fields.add(key);
            }
        }
        if (configuration.type === 'field' && configuration.name) {
            fields.add(String(configuration.name));
        }
    };

    for (const configuration of delivered) {
        collect(configuration);
    }

    // Best-effort: without the registries (early boot, isolated tests) the delivery alone decides.
    try {
        const { default: ConfigurationService } = await import('../../configurations/ConfigurationService.js');
        const existing = await ConfigurationService.getInstance().getConfigurationsByType('entity');
        for (const configuration of existing) {
            collect(configuration as IDeliveredConfiguration);
        }
    } catch {
        // The check then only knows what is delivered — stricter, never looser.
    }

    return { entities, fields };
}

/**
 * Apply the migrations an app ships, for the version range being installed.
 *
 * Each is applied through {@link MigrationService.createAndApplyMigration}, which assigns the
 * sequence + `_mid` and writes it into `configurations/<bundle>/migrations/` — unlike the shipped
 * configuration, a migration is worth recording: it is the only trace of a change that the config
 * files cannot express. A config-only one (all `ensure*`) is written only when the operator turned
 * on `configurationManagement.writeEnsureMigrations`; the identity marked below covers it either way. The app is trusted for its own `source` name only; sequencing stays
 * collision-free because the core assigns it.
 *
 * Every selected migration is attempted, and then a single aggregate error names every failure —
 * mirroring {@link applyAppConfigurations}. Throwing is what keeps the version honest: the
 * caller must not advance `installedVersion` past a migration that did not run, because the next
 * update's range would start above it and the change would be skipped forever.
 *
 * Sequential (not parallel) is mandatory: `_getNextSequence` reads disk + tracker between
 * iterations, so concurrent applies would compute duplicate sequence numbers.
 *
 * The feature gate: of the selected migrations, a feature's runs only when the feature is in
 * `options.runFeatures`. That set holds the features installed at the start of the run and every
 * feature that owns a live object there, so it counts as installed (also one marked deleted). So
 * the gate leaves out only a feature that is neither: one chosen in this run or one that stays off.
 * Its documents arrive in their new shape, now or at a later activation, which runs no migrations.
 * So the gate marks such a migration as applied, once the migration step went through: a retry
 * after a run that stopped later finds the feature installed and must still not run it. A run whose
 * migration step fails marks none of them, so its retry decides again from the tree.
 *
 * A feature of `options.incompleteFeatures` lacks some of its objects on the instance: a run that
 * stopped halfway wrote its yml but not all its documents, or the run adopted it as installed
 * because some of its objects already lay there. Its migrations run with missing targets skipped
 * (withMissingTargetsSkipped): they move what is there, and the delivery brings the rest in its new
 * shape. The core and a feature with all its objects fail on a missing target.
 */
export async function applyAppMigrations(
    appName: string,
    migrations: Array<IAppMigration> | undefined,
    range: IMigrationRange,
    onOperation: MigrationProgress | undefined,
    options: IApplyAppMigrationsOptions,
): Promise<void> {
    if (!migrations?.length) {
        return;
    }

    await validateAppMigrations(migrations);

    const invalid = migrations.filter((migration) => !Semver.valid(migration.version));
    if (invalid.length) {
        // Not fatal: the remaining migrations are still applicable, and refusing the whole update
        // over one malformed version string would be worse than skipping it loudly.
        consoleWarn(
            `Skipping ${invalid.length} migration(s) of "${appName}" with an unusable version: `
            + invalid.map((migration) => `${migration.label} (${migration.version})`).join(', '),
        );
    }

    const selected = selectMigrations(migrations.filter((migration) => Semver.valid(migration.version)), range);
    const runs = new Set(migrationsOfUnits(selected, options.runFeatures));
    const failures: Array<string> = [];
    const tracker = MigrationService.getInstance().tracker;
    /** The migrations the feature gate left out, marked only when no migration failed. */
    const leftOut: Array<{ identity: string; migration: IAppMigration }> = [];
    let notAttempted = 0;

    for (const [position, migration] of selected.entries()) {
        // A retried update selects the same range — installedVersion only advances on total
        // success — so each shipped migration carries a stable identity and is marked once it ran.
        // Content-addressed rather than positional: an author editing a migration between attempts
        // gets the edited one executed, an untouched one is never executed twice.
        const identity = appMigrationKey(appName, migration);
        if (await tracker.isApplied(identity)) {
            consoleLog(`Skipping "${migration.label}" (${migration.version}) — already applied by an earlier attempt`);
            continue;
        }
        if (!runs.has(migration)) {
            leftOut.push({ identity, migration });
            continue;
        }

        try {
            const apply = (): Promise<unknown> => MigrationService.getInstance().createAndApplyMigration(
                migration.bundle,
                appName,
                migration.label,
                migration.operations,
                onOperation,
                // Unlike a designer, an app has no registry of its own to update — it writes
                // files and nothing else. Per migration rather than once at the end, because the
                // next migration may build on what this one created, and some operations resolve
                // what they need through the registries.
                { reloadConfiguration: true },
            );
            await (migration.feature && options.incompleteFeatures?.has(migration.feature) ? withMissingTargetsSkipped(apply) : apply());
            await tracker.markApplied(trackedAs(identity, appName, migration));
        } catch (e) {
            const message = errorMessage(e);
            consoleError('App migration failed', message);
            failures.push(`${migration.label} (${migration.version}): ${message}`);
            // Migrations are an ordered history: a successor builds on this one and must stay
            // unexecuted — and unmarked — until it has run, so the retry replays the tail in
            // order. Continuing here would mark later migrations applied while an earlier one is
            // missing, and no retry could ever put that sequence back together.
            notAttempted = selected.length - position - 1;
            break;
        }
    }

    if (!failures.length) {
        for (const { identity, migration } of leftOut) {
            consoleLog(`Not running "${migration.label}" (${migration.version}): feature ${String(migration.feature)} was not installed and had no objects on this instance when this run started. It is marked as applied.`);
            await tracker.markApplied(trackedAs(identity, appName, migration));
        }
    }

    if (failures.length) {
        throw new AdministrationError({
            message: `Shipped migration of "${appName}" failed: ${failures.join(' | ')}. `
                + `${notAttempted > 0 ? `${notAttempted} later migration(s) were not attempted — the history stays in order. ` : ''}`
                + `The installed version was not advanced, so the update stays pending and can be retried.`,
            readableOnUi: true,
            variant: 'error',
            source: 'applyAppMigrations',
        });
    }
}

/** The tracker entry a shipped migration is marked under, whether it ran or the feature gate left it out. */
function trackedAs(identity: string, appName: string, migration: IAppMigration): IMigration {
    return {
        _mid: identity,
        source: appName,
        sequence: 0,
        bundle: migration.bundle,
        label: migration.label,
        operations: migration.operations,
    };
}
