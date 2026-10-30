import type { IAppInstallationData, IValues } from 'herp-types';
import { CONFIG_TYPES, isHid } from 'herp-types';
import SchemaService from '../../schemas/SchemaService.js';
import FieldService from '../../fields/FieldService.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import ConfigTypeRegistry from '../../configTypes/ConfigTypeRegistry.js';
import { createdFilePath } from '../../configTypes/configTypeOperations.js';
import FieldWidgetTypeService from '../../fieldWidgets/FieldWidgetTypeService.js';
import type { IFieldWidgetType } from '../../fieldWidgets/FieldWidgetType.js';
import AppError from '../AppError.js';

/**
 * @file Validation of the configurations an app delivers, before they are written: types an app may
 * never ship (those a capture never ships: app, appInstance), duplicate hids, a build through each
 * type's schema, names of a globally named type (counter) that another bundle already defines or
 * that already hold state without a definition of the delivering bundle (BQ3b), and references to
 * hids that neither the delivery nor the system knows.
 */

type ServiceConfiguration = NonNullable<IAppInstallationData['configurations']>[number];

/** How a configuration is named in a message — not every type has a `name`. */
function describe(configuration: ServiceConfiguration): string {
    const identifier = configuration.name ?? configuration.language ?? configuration._hid;
    return `${configuration.type} "${identifier}"`;
}

/**
 * The types a capture never ships (`capture: 'never'`): the ones a registered descriptor says so of,
 * and the rows of unregistered types (app). They are this installation's own — an app's
 * registration and where it runs, written by the core alone — so no app may deliver one, although
 * some of them have a schema a delivered document would build through (design C10).
 */
function notShippableTypes(): ReadonlySet<string> {
    const rows = CONFIG_TYPES.flatMap((row): Array<string> => (row.capture === 'never' ? [row.type] : []));
    return new Set([...ConfigTypeRegistry.getInstance().notCapturedTypes(), ...rows]);
}

/**
 * The type a delivered document builds as: SchemaService lower-cases the first letter, so an
 * `AppInstance` builds through the schema of `appInstance` and is refused like one.
 */
function schemaTypeOf(configuration: ServiceConfiguration): string {
    const type = String(configuration.type ?? '');
    return type.charAt(0).toLocaleLowerCase() + type.slice(1);
}

/**
 * Build a configuration through the schema of its type.
 *
 * A field is the one type without a schema of its own: it is validated by the schema of its
 * `fieldType`, which also rejects an unknown type outright.
 */
function buildThroughSchema(configuration: ServiceConfiguration): void {
    if (configuration.type === 'field') {
        const fieldType = String(configuration.fieldType ?? '');
        if (!fieldType) {
            throw new Error('field without fieldType');
        }
        FieldService.getInstance().getFieldSchemaByName(fieldType).build(configuration as unknown as IValues);
        return;
    }

    const schema = SchemaService.getInstance().getSchemaGeneric(configuration.type);
    if (!schema) {
        throw new Error(`unknown configuration type "${configuration.type}"`);
    }
    schema.build(configuration as unknown as IValues);
}

/**
 * Names of a type whose consumer addresses its documents by name alone (`nameScope: 'global'`:
 * a counter, `{{index(name)}}`) that the delivery defines twice or that another bundle of this
 * instance already defines. Applied, the delivered document would be filed beside the other one
 * under its own bundle and silently share the other's state (a counter's draws live by name) or
 * lose against it (CounterService uses the first definition of a name) — so it is refused, and the
 * operator or the app renames one of them. The delivering bundle's own document of that name is
 * the one an install updates, never a clash.
 */
function globalNameClashes(configurations: Array<ServiceConfiguration>, installed: ReadonlyArray<Record<string, unknown>>): Array<string> {
    const registry = ConfigTypeRegistry.getInstance();
    const clashes: Array<string> = [];
    const delivered = new Set<string>();
    for (const configuration of configurations) {
        const { type, name } = configuration;
        if (!registry.isNamedGlobally(type) || typeof name !== 'string') {
            continue;
        }
        const key = `${type}.${name}`;
        if (delivered.has(key)) {
            clashes.push(`${describe(configuration)} is delivered more than once — ${type} names are global`);
        }
        delivered.add(key);
        const other = installed.find((existing) => existing.type === type && existing.name === name && String(existing.bundle) !== String(configuration.bundle));
        if (other) {
            clashes.push(`${describe(configuration)} is already defined by bundle ${String(other.bundle)} (${String(other._hid)}) — ${type} names are global`);
        }
    }
    return clashes;
}

/** The name of a bundle hid, from the delivered or the installed bundle documents; else the hid. */
function bundleNameOf(bundleHid: string, configurations: ReadonlyArray<ServiceConfiguration>, installed: ReadonlyArray<Record<string, unknown>>): string {
    const bundle = [...configurations, ...installed].find((document) => document.type === 'bundle' && String(document._hid) === bundleHid);
    return typeof bundle?.name === 'string' ? bundle.name : bundleHid;
}

/**
 * Names of a globally named type that already hold state in this installation — a counter exists
 * from its first draw on, without any yml definition, which is the common case — while no live
 * document of the type defines them. Applied, the delivered definition would silently take that
 * state over: the app would share the operator's numbering (invoice numbers, say) and impose its
 * period, start and kind on it. A name the delivering bundle defines is the app's own (an update), a
 * name another bundle defines is globalNameClashes' finding, a name without state is new — all
 * accepted here. The state comes from the type's runtime (`namesInUse`, across every tenant), asked
 * once per type and only when the delivery holds a name of such a type that no live document defines;
 * a state that cannot be read fails the validation, it never lets a name through. Names compare
 * exactly, as CounterService keys a counter's state and its definition: another letter case or
 * surrounding whitespace names another counter.
 *
 * Accepted drawback: an app that drew its counter before shipping a definition is refused on its
 * next update until an administrator adds the definition to the app's bundle in this installation.
 */
async function stateOnlyNameClashes(configurations: Array<ServiceConfiguration>, installed: ReadonlyArray<Record<string, unknown>>): Promise<Array<string>> {
    const registry = ConfigTypeRegistry.getInstance();
    const notDefined = new Map<string, Map<string, ServiceConfiguration>>();
    for (const configuration of configurations) {
        const { type, name } = configuration;
        if (!registry.isNamedGlobally(type) || typeof name !== 'string') {
            continue;
        }
        // A soft-deleted definition defines nothing: the delivery would revive it over the state.
        if (installed.some((existing) => existing.type === type && existing.name === name && existing.deleted !== true)) {
            continue;
        }
        const byName = notDefined.get(type) ?? new Map<string, ServiceConfiguration>();
        if (!byName.has(name)) {
            byName.set(name, configuration);
        }
        notDefined.set(type, byName);
    }

    const clashes: Array<string> = [];
    for (const [type, byName] of notDefined) {
        const inUse = await registry.namesInUse(type);
        const descriptor = registry.get(type);
        if (!inUse || !descriptor) {
            // A globally named type is registered and its runtime answers, else the registry threw.
            throw new Error(`validateAppConfigurations: the state of the globally named type "${type}" cannot be checked`);
        }
        for (const [name, configuration] of byName) {
            if (!inUse.has(name)) {
                continue;
            }
            const bundleHid = String(configuration.bundle);
            const bundleName = bundleNameOf(bundleHid, configurations, installed);
            const file = createdFilePath(descriptor, { name, bundle: bundleName });
            clashes.push(`${describe(configuration)} already holds state in this installation and bundle ${bundleName} (${bundleHid}) does not define it — `
                + `if it belongs to this app, add ${file} to this installation's configuration and reload it; otherwise rename the app's ${type}`);
        }
    }
    return clashes;
}

/**
 * Every hid a configuration points at.
 *
 * Values are collected, keys are not: a nested block carries its own `_hid`, which belongs to the
 * configuration rather than being a reference to something else. Everything else that is
 * hid-shaped — an entity's field map, a form's layout, a menu's parent — is a reference.
 */
function collectReferences(value: unknown, into: Set<string>): void {
    if (typeof value === 'string') {
        // `Type.<24 hex>` — a hid, whatever the type in front of the dot looks like.
        if (isHid(value)) {
            into.add(value);
        }
        return;
    }
    if (Array.isArray(value)) {
        for (const entry of value) {
            collectReferences(entry, into);
        }
        return;
    }
    if (value && typeof value === 'object') {
        for (const [key, entry] of Object.entries(value)) {
            if (key === '_hid') {
                continue;
            }
            collectReferences(entry, into);
        }
    }
}

/**
 * Validate the configuration an app delivers, before anything is written.
 *
 * Two questions, both of which the ensure writers leave unanswered. Is each configuration
 * well-formed — the writers whitelist the keys they know and drop the rest, but never check what
 * they keep, so an invalid value reaches the operator's configuration tree unnoticed and surfaces
 * much later in the UI. And does everything it points at exist — a schema says nothing about
 * whether a `parent` hid resolves, yet a dangling reference is what an app delivered to an
 * instance without the bundles it builds on produces.
 *
 * Reusing the schemas that already validate a configuration created through the designer holds a
 * app to the same standard as a person.
 *
 * This is a system-level guard, deliberately not the operator-facing install review: it asks whether
 * the delivery is sound at all, not whether the operator wants it.
 *
 * Everything is checked so one call reports every problem — fixing an app one error per attempt
 * is a guessing game. Any finding aborts the installation before the first write: a half-written
 * bundle is worse than one that was never installed.
 */
export async function validateAppConfigurations(configurations?: Array<ServiceConfiguration>): Promise<void> {
    if (!configurations?.length) {
        return;
    }

    const problems: Array<string> = [];

    // Refused outright, and left out of every other check: what such a document would build to or
    // point at is beside the point.
    const notShippable = notShippableTypes();
    const refused = configurations.filter((configuration) => notShippable.has(schemaTypeOf(configuration)));
    for (const configuration of refused) {
        problems.push(`${describe(configuration)}: an app may not ship ${schemaTypeOf(configuration)} configurations — the core alone writes them`);
    }
    configurations = configurations.filter((configuration) => !notShippable.has(schemaTypeOf(configuration)));

    // The same object delivered twice is always an authoring mistake — typically a stray copy of a
    // file that was meant to be edited in place. Applied, the later one wins by parse order; in the
    // review, the object appears twice. Both silently confusing, so it fails loudly here instead.
    const seenHids = new Set<string>();
    for (const configuration of configurations) {
        if (typeof configuration._hid !== 'string') {
            continue;
        }
        if (seenHids.has(configuration._hid)) {
            problems.push(`${describe(configuration)} is delivered twice (${configuration._hid}) — one of its files is a stray copy`);
        }
        seenHids.add(configuration._hid);
    }

    // A `fieldWidget` resolves its `widgetType` through the registry while it is built. An app that
    // ships the widget type next to the widget would fail on its own delivery, so the delivered
    // types are registered for the duration of this validation; the real registration follows the
    // write. A type that does not build is reported like any other configuration and not registered.
    const deliveredWidgetTypes: Array<IFieldWidgetType> = [];
    for (const configuration of configurations) {
        if (configuration.type !== 'fieldWidgetType') {
            continue;
        }
        try {
            buildThroughSchema(configuration);
            deliveredWidgetTypes.push(configuration as unknown as IFieldWidgetType);
        } catch (e) {
            problems.push(`${describe(configuration)}: ${e instanceof Error ? e.message : String(e)}`);
        }
    }

    await FieldWidgetTypeService.getInstance().withPendingTypes(deliveredWidgetTypes, async () => {
        for (const configuration of configurations) {
            if (configuration.type === 'fieldWidgetType') {
                continue;
            }
            try {
                buildThroughSchema(configuration);
            } catch (e) {
                problems.push(`${describe(configuration)}: ${e instanceof Error ? e.message : String(e)}`);
            }
        }
    });

    const installed = await ConfigurationDAO.getInstance().getAll();
    problems.push(...globalNameClashes(configurations, installed));
    problems.push(...await stateOnlyNameClashes(configurations, installed));

    // What the app brings along and what this instance already has on disk.
    const delivered = new Set<string>();
    for (const configuration of configurations) {
        if (typeof configuration._hid === 'string') {
            delivered.add(configuration._hid);
        }
    }
    for (const configuration of installed) {
        if (typeof configuration._hid === 'string') {
            delivered.add(configuration._hid);
        }
    }

    /**
     * Deliberately conservative: a reference counts as resolvable unless no source knows it.
     *
     * Not everything referenceable lives in the configurations folder. Layouts and the base fields
     * every entity docks are seeded in code, and widget types live in their own in-memory registry.
     * Missing a source here would reject a perfectly valid app, which is far worse than letting
     * a dangling reference through — the installation is not the last line of defence.
     */
    const isKnown = (hid: string): boolean => {
        if (delivered.has(hid)) return true;
        if (SystemConfigurationService.getInstance().hasHid(hid)) return true;
        if (hid.startsWith('FieldWidgetType.')) {
            try {
                return FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(hid) !== undefined;
            } catch {
                // An unreachable registry says nothing about the reference — reporting it as
                // dangling would turn our own problem into the app's.
                return true;
            }
        }
        return false;
    };

    // Reported per configuration rather than as one list of hids: knowing that a reference dangles
    // is only half the answer, the other half is which object points at it.
    for (const configuration of configurations) {
        const references = new Set<string>();
        collectReferences(configuration, references);

        const missing = [...references].filter((hid) => !isKnown(hid));
        if (missing.length) {
            problems.push(`${describe(configuration)} points at ${missing.length} unknown reference(s): ${missing.join(', ')}`);
        }
    }

    if (problems.length) {
        throw new AppError(
            'badData',
            `The app delivers ${problems.length} invalid configuration(s):\n- ${problems.join('\n- ')}`,
        );
    }
}
