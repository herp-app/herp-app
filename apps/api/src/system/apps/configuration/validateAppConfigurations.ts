import _ from 'lodash';
import type { IAppInstallationData, IValues } from 'herp-types';
import { isHid, isHidOfType } from 'herp-types';
import SchemaService from '../../schemas/SchemaService.js';
import FieldService from '../../fields/FieldService.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import ConfigTypeRegistry from '../../configTypes/ConfigTypeRegistry.js';
import { configNameProblems } from '../../configTypes/configNames.js';
import { globalNameClashes, stateOnlyNameClashes } from '../../configTypes/globalNames.js';
import FieldWidgetTypeService from '../../fieldWidgets/FieldWidgetTypeService.js';
import type { IFieldWidgetType } from '../../fieldWidgets/FieldWidgetType.js';
import AppError from '../AppError.js';
import { errorMessage } from '../../utils/errorMessage.js';
import { duplicateSlotIds, isConfigurationListShaped, mergeConfigurationList, configurationListEntryIdentities, type ConfigurationListKind } from '../../configTypes/configurationListMerge.js';
import { fieldListsOf } from '../../fields/fieldDeliveryRules.js';
import { ownedBundlesOf } from './appConfigurationGroups.js';

/**
 * @file Validation of the configurations an app delivers, before they are written: types an app may
 * never ship (those a capture never ships: app, appInstance, appSettings), duplicate hids, a workflow
 * `runAs` (never an app's to ship), a name that is no config name (configTypes/configNames: the name
 * of a document or a bundle, a translation's language, the key an entity docks a field under), a
 * build through each type's schema, the rules of a globally named type (configTypes/globalNames: a
 * counter name another bundle already defines, or one that already holds state without a definition
 * of the delivering bundle), and references to hids that neither the delivery nor the system knows.
 * A delivered type, name or hid is shown escaped, and every problem is one line of the message — a
 * line break a schema or a name clash carries into it from a delivered value is escaped too — so none
 * can forge another entry.
 *
 * What an app delivers into a bundle that is not its own (appConfigurationGroups) is a dock and held
 * to rules of its own instead of its type's schema: its target exists on this instance and is the
 * object the dock names, has a list to add to, the dock carries nothing but what it adds, takes no
 * key somebody else holds and places only what the app delivers in a bundle of its own. Dock or own,
 * two placements of one layout never share a stable id.
 */

type ServiceConfiguration = NonNullable<IAppInstallationData['configurations']>[number];

/**
 * A delivered value shown unquoted in a message: JSON-escaped, so a line break in it cannot start
 * another entry of the message. An ordinary type or hid reads as it is.
 */
function escaped(value: unknown): string {
    return JSON.stringify(String(value)).slice(1, -1);
}

const LINE_BREAKS: Record<string, string> = { '\r': '\\r', '\n': '\\n', '\u2028': '\\u2028', '\u2029': '\\u2029' };

/**
 * A problem as one entry of the message: a line break in it — from a schema error or a name clash
 * that quotes a delivered value as it is — is escaped, so it cannot start another entry.
 */
function oneLine(problem: string): string {
    return problem.replace(/[\r\n\u2028\u2029]/g, (lineBreak) => LINE_BREAKS[lineBreak]);
}

/**
 * How a configuration is named in a message — not every type has a `name`: its type escaped, its
 * identifier JSON-quoted as configNameProblems quotes a value, so `menu "parcels"` for an ordinary one.
 */
function describe(configuration: ServiceConfiguration): string {
    const identifier = configuration.name ?? configuration.language ?? configuration._hid;
    return `${escaped(configuration.type)} ${JSON.stringify(String(identifier))}`;
}

/**
 * The types a capture never ships (`capture: 'never'`), as their registered descriptors say. They
 * belong to this installation: an app's registration, where it runs and its settings. The core
 * alone writes them, so no app may deliver one. This holds although some of them have a schema
 * that a delivered document would build through.
 */
function notShippableTypes(): ReadonlySet<string> {
    return ConfigTypeRegistry.getInstance().notCapturedTypes();
}

/**
 * The type a delivered document builds as: SchemaService lower-cases the first letter, so an
 * `AppInstance` builds through the schema of `appInstance` and is refused like one.
 */
function schemaTypeOf(configuration: ServiceConfiguration): string {
    return _.lowerFirst(String(configuration.type ?? ''));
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
        throw new Error(`unknown configuration type ${JSON.stringify(String(configuration.type))}`);
    }
    schema.build(configuration as unknown as IValues);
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

/** The keys of a dock that only name its target. */
const DOCK_IDENTITY_KEYS: ReadonlySet<string> = new Set(['_hid', 'type', 'bundle', 'name']);

/**
 * The lists a dock can add entries to, by key: those of the target's field type for a field, the
 * keys whose rule says `merge` for a registered document type. None for a type without a list.
 */
function dockListsOf(configuration: ServiceConfiguration, target: Record<string, unknown> | undefined): Readonly<Record<string, ConfigurationListKind>> {
    if (configuration.type === 'field') {
        return fieldListsOf(String(target?.fieldType ?? configuration.fieldType ?? ''));
    }
    return ConfigTypeRegistry.getInstance().configurationListsOf(String(configuration.type));
}

/**
 * What is wrong with a dock: a configuration delivered into a bundle that is not the app's own.
 *
 * A dock only adds entries to an object another party delivers — fields to an entity, list entries
 * to a document or a field — so it is checked against this instance instead of its type's schema.
 * The writers add whatever they are told: this is the place that knows whose things these are.
 * Applied unchecked, a dock into a missing target fails half-way through the install, one under a
 * taken key flips that key between two apps on every update, and one that places an object of
 * somebody else changes a placement it does not own.
 *
 * @param ownDelivered the hids the app delivers in bundles of its own — all a dock may place
 */
function dockProblems(
    configuration: ServiceConfiguration,
    installed: ReadonlyArray<Record<string, unknown>>,
    ownDelivered: ReadonlySet<string>,
): Array<string> {
    const type = schemaTypeOf(configuration);
    const hid = String(configuration._hid ?? '');
    const target = installed.find((existing) => String(existing._hid) === hid);
    const isEntity = type === 'entity';
    // An entity takes fields (docked one by one, checked below) and entries of its own lists.
    const lists = dockListsOf(configuration, target);
    const listKeys = isEntity ? ['fields', ...Object.keys(lists)] : Object.keys(lists);
    const fieldTypeLabel = type === 'field' ? `${escaped(target?.fieldType ?? configuration.fieldType ?? '')} field` : type;

    if (listKeys.length === 0) {
        return [
            `${describe(configuration)}: bundle ${escaped(configuration.bundle)} is not the app's own, so the app can only add `
            + `entries to what is there — and a ${fieldTypeLabel} has no list to add to. Deliver it in a bundle of the app`,
        ];
    }
    if (!target) {
        return [`${describe(configuration)} is docked into, but this instance does not have it (${escaped(hid)}) — install the app that delivers it first`];
    }
    if (target.type !== type || String(target.name) !== String(configuration.name) || String(target.bundle) !== String(configuration.bundle)) {
        return [
            `${describe(configuration)}: ${escaped(hid)} is ${escaped(target.type)} ${JSON.stringify(String(target.name))} of bundle `
            + `${escaped(target.bundle)} on this instance, not what the dock names`,
        ];
    }

    const problems: Array<string> = [];
    const allowed = new Set([...DOCK_IDENTITY_KEYS, ...listKeys, ...(type === 'field' ? ['fieldType'] : [])]);
    const extra = Object.keys(configuration).filter((key) => !allowed.has(key));
    if (extra.length) {
        problems.push(
            `${describe(configuration)}: a dock carries only what it adds (${listKeys.join(', ')}) — ${extra.map(escaped).join(', ')} `
            + `belong${extra.length === 1 ? 's' : ''} to the ${type} itself, which is another party's`,
        );
    }

    const notDelivered: Array<string> = [];
    if (isEntity) {
        const docked = _.isPlainObject(configuration.fields) ? configuration.fields as Record<string, unknown> : {};
        const present = _.isPlainObject(target.fields) ? target.fields as Record<string, unknown> : {};
        for (const [key, fieldHid] of Object.entries(docked)) {
            if (Object.hasOwn(present, key) && String(present[key]) !== String(fieldHid)) {
                problems.push(
                    `${describe(configuration)}: key ${JSON.stringify(key)} already holds ${escaped(present[key])} — a dock never re-points `
                    + `a field somebody else docked. Dock it under a key of its own`,
                );
            } else if (!ownDelivered.has(String(fieldHid))) {
                notDelivered.push(String(fieldHid));
            }
        }
    }

    for (const [key, kind] of Object.entries(lists)) {
        const value: unknown = configuration[key];
        if (value === undefined) {
            continue;
        }
        if (!isConfigurationListShaped(kind, value)) {
            problems.push(`${describe(configuration)}: ${key} is not the list a ${type} holds under it`);
            continue;
        }
        if (isEntity && key === 'search') {
            // A search field names a field of the entity by its key: a dock may add one only for a
            // field it docks itself, the search of every other field is the owner's.
            const docked = _.isPlainObject(configuration.fields) ? Object.keys(configuration.fields as Record<string, unknown>) : [];
            for (const path of configurationListEntryIdentities(kind, value)) {
                if (!docked.includes(path.split('.')[0])) {
                    problems.push(`${describe(configuration)}: search field ${JSON.stringify(path)} names a field this dock does not dock — a dock adds search fields for its own fields only`);
                }
            }
        } else if (kind === 'keyedMap') {
            const present = _.isPlainObject(target[key]) ? target[key] as Record<string, unknown> : {};
            for (const [item, itemValue] of Object.entries(value as Record<string, unknown>)) {
                if (Object.hasOwn(present, item) && !_.isEqual(present[item], itemValue)) {
                    problems.push(`${describe(configuration)}: item ${JSON.stringify(item)} of ${key} is there already with another value — a dock adds items and never changes one`);
                }
            }
        } else {
            notDelivered.push(...configurationListEntryIdentities(kind, value).filter((identity) => !ownDelivered.has(identity)));
        }
        try {
            mergeConfigurationList(kind, target[key], value, 'dock');
        } catch (e) {
            problems.push(`${describe(configuration)}: ${errorMessage(e)}`);
        }
    }

    if (notDelivered.length) {
        problems.push(
            `${describe(configuration)} places ${[...new Set(notDelivered)].map(escaped).join(', ')}, which the app does not deliver in a bundle of `
            + `its own — a dock places only what its app delivers`,
        );
    }
    return problems;
}

/**
 * A docked document or field with the dock's entries merged in, built through its schema: an entry
 * of the wrong shape is found here instead of in the form it would break. Only a target that builds
 * by itself is held to it — what was wrong before is not the dock's to answer for.
 */
function dockedBuildProblems(configuration: ServiceConfiguration, installed: ReadonlyArray<Record<string, unknown>>): Array<string> {
    const target = installed.find((existing) => String(existing._hid) === String(configuration._hid));
    if (!target || configuration.type === 'entity') {
        return [];
    }
    try {
        buildThroughSchema(_.cloneDeep(target) as ServiceConfiguration);
    } catch {
        return [];
    }
    const merged: Record<string, unknown> = _.cloneDeep(target);
    for (const [key, kind] of Object.entries(dockListsOf(configuration, target))) {
        if (isConfigurationListShaped(kind, configuration[key])) {
            merged[key] = mergeConfigurationList(kind, merged[key], configuration[key], 'dock');
        }
    }
    try {
        buildThroughSchema(merged as ServiceConfiguration);
        return [];
    } catch (e) {
        return [`${describe(configuration)}: with the docked entries the ${escaped(configuration.type)} is invalid: ${errorMessage(e)}`];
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
 *
 * @param ownBundle the bundle hid of the app's manifest; what is delivered into any bundle but this
 *                  one and those whose bundle config the delivery ships is a dock
 */
export async function validateAppConfigurations(configurations: Array<ServiceConfiguration> | undefined, ownBundle: string): Promise<void> {
    if (!configurations?.length) {
        return;
    }

    const problems: Array<string> = [];
    const ownedBundles = ownedBundlesOf(configurations, ownBundle);
    /** Delivered into a bundle that is not the app's own: it adds to an object of another party. */
    const isDock = (configuration: ServiceConfiguration): boolean =>
        configuration.type !== 'bundle' && Boolean(configuration.bundle) && !ownedBundles.has(String(configuration.bundle));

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
            problems.push(`${describe(configuration)} is delivered twice (${escaped(configuration._hid)}) — one of its files is a stray copy`);
        }
        seenHids.add(configuration._hid);
    }

    // `runAs` names a user of this installation — a hid no app can know, and never an app's to
    // choose: every job of the workflow runs with that user's rights, and the app's own nodes in
    // it would act as a user who never delegated anything. Setting and clearing are both the
    // operator's (an empty value would wipe theirs on the next apply), so the key is refused
    // whatever it holds — by key on every type, so the refusal never hinges on a type's spelling.
    for (const configuration of configurations) {
        if (configuration.runAs !== undefined) {
            problems.push(`${describe(configuration)}: an app may not ship runAs — the operator alone picks the user a workflow runs as`);
        }
    }

    // The value a document is named by — a bundle's name, a translation's language — becomes part of
    // the path the operations derived from the delivery file it under, and an entity's field keys are
    // the keys its fields are docked under. One that is no config name is refused here, before the
    // first write, instead of by that write half-way through the installation.
    const registry = ConfigTypeRegistry.getInstance();
    for (const configuration of configurations) {
        const nameParam = registry.nameParamOf(String(configuration.type));
        const docked = configuration.type === 'entity' && _.isPlainObject(configuration.fields) ? Object.keys(configuration.fields) : [];
        const nameProblems = [
            ...nameParam ? configNameProblems(configuration, [nameParam]) : [],
            ...docked.flatMap((key) => configNameProblems({ key }, ['key'])),
        ];
        for (const problem of nameProblems) {
            problems.push(`${describe(configuration)}: ${problem}`);
        }
    }

    // A `fieldWidget` resolves its `widgetType` through the registry while it is built. An app that
    // ships the widget type next to the widget would fail on its own delivery, so the delivered
    // types are registered for the duration of this validation; the real registration follows the
    // write. A type that does not build is reported like any other configuration and not registered.
    const deliveredWidgetTypes: Array<IFieldWidgetType> = [];
    for (const configuration of configurations) {
        if (configuration.type !== 'fieldWidgetType' || isDock(configuration)) {
            continue;
        }
        try {
            buildThroughSchema(configuration);
            deliveredWidgetTypes.push(configuration as unknown as IFieldWidgetType);
        } catch (e) {
            problems.push(`${describe(configuration)}: ${errorMessage(e)}`);
        }
    }

    // The same for the fields: the widget of a multiple field is checked against the items of that
    // field, and an app delivers both together.
    const deliveredFields = configurations.filter((configuration) => configuration.type === 'field' && !isDock(configuration)) as unknown as Array<IValues>;
    await FieldWidgetTypeService.getInstance().withPendingTypes(deliveredWidgetTypes, () => FieldService.getInstance().withPendingFields(deliveredFields, async () => {
        for (const configuration of configurations) {
            // A dock is no whole document: it is checked against its target below.
            if (configuration.type === 'fieldWidgetType' || isDock(configuration)) {
                continue;
            }
            try {
                buildThroughSchema(configuration);
            } catch (e) {
                problems.push(`${describe(configuration)}: ${errorMessage(e)}`);
            }
        }
    }));

    // A name a globally named type addresses its documents by may stand for one document only, and a
    // delivered definition may not take over the state a name already holds.
    const installed = await ConfigurationDAO.getInstance().getAll();
    problems.push(...globalNameClashes(configurations, installed));
    problems.push(...await stateOnlyNameClashes(configurations, installed));

    // A placement is known by its stable id: two of one layout sharing one — a copied yml entry —
    // would be taken for the same placement by the next merge, which then drops one of them.
    for (const configuration of configurations) {
        for (const [key, kind] of Object.entries(dockListsOf(configuration, undefined))) {
            const twice = kind === 'slotList' ? duplicateSlotIds(configuration[key]) : [];
            if (twice.length) {
                problems.push(`${describe(configuration)}: ${key} holds the placement id ${twice.map(escaped).join(', ')} twice in one layout — give the copy an id of its own`);
            }
        }
    }

    // Docks: what the app adds to objects of another party. Only what it delivers in a bundle of
    // its own may be placed there.
    const ownDelivered = new Set<string>();
    for (const configuration of configurations) {
        if (!isDock(configuration) && typeof configuration._hid === 'string') {
            ownDelivered.add(configuration._hid);
        }
    }
    for (const configuration of configurations.filter(isDock)) {
        const found = dockProblems(configuration, installed, ownDelivered);
        problems.push(...found.length ? found : dockedBuildProblems(configuration, installed));
    }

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
        if (delivered.has(hid)) { return true; }
        if (SystemConfigurationService.getInstance().hasHid(hid)) { return true; }
        if (isHidOfType(hid, 'FieldWidgetType')) {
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
            `The app delivers ${problems.length} invalid configuration(s):\n- ${problems.map(oneLine).join('\n- ')}`,
        );
    }
}
