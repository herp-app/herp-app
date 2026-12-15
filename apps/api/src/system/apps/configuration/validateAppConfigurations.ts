import _ from 'lodash';
import type { IAppInstallationData, IValues } from 'herp-types';
import { FEATURE_TYPE, isHidOfType } from 'herp-types';
import SchemaService from '../../schemas/SchemaService.js';
import FieldService from '../../fields/FieldService.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import ConfigTypeRegistry from '../../configTypes/ConfigTypeRegistry.js';
import { marksFeatureUnit } from '../../configTypes/defineConfigType.js';
import { featureOfNew } from '../../configTypes/keyRules.js';
import { configNameProblems } from '../../configTypes/configNames.js';
import { globalNameClashes, stateOnlyNameClashes } from '../../configTypes/globalNames.js';
import FieldWidgetTypeService from '../../fieldWidgets/FieldWidgetTypeService.js';
import type { IFieldWidgetType } from '../../fieldWidgets/FieldWidgetType.js';
import AppError from '../AppError.js';
import { errorMessage } from '../../utils/errorMessage.js';
import { duplicateSlotIds, isConfigurationListShaped, mergeConfigurationList, configurationListEntryIdentities, type ConfigurationListKind } from '../../configTypes/configurationListMerge.js';
import {
    UnitNames, deliveryUnitsOf, dockKeysOf, dockListsOf, ownedBundlesOf, selectionEntriesOf, unitFeatureOf, type ISelectedEntry,
} from '../../features/deliveryUnits.js';
import { describe, escaped, schemaTypeOf } from '../../features/deliveryMessages.js';
import { hidReferencesOf, requiresKeyOf } from '../../features/hidReferences.js';
import { overSystemEntity, systemEntityOf } from '../../entities/systemEntities.js';
import type { ICoDeliveredPackage } from '../../features/deliverySelection.js';
import { namesAfterRenames, type IConfigurationRename } from './migrationRenames.js';

/**
 * @file Validation of the configurations an app delivers, before they are written: types an app may
 * never ship (those a capture never ships: app, appInstance, appSettings), the structural problems
 * of the unit model (features/deliveryUnits: the feature a document names, delivered twice, an entry
 * one unit replaces of another, and the like), a workflow `runAs` (never an app's to ship), a name
 * that is no config name (configTypes/configNames: the name of a document or a bundle, a
 * translation's language, the key an entity docks a field under), a build through each type's
 * schema, the rules of a globally named type (configTypes/globalNames: a counter name another bundle
 * already defines, or one that already holds state without a definition of the delivering bundle),
 * one name under two hids in the package and an owner this instance holds under another hid, name or
 * bundle (a hid the renameEntity and renameField migrations of the run give the delivered name
 * passes), what the unit model cannot know of the key `feature` (no value at all on a type that
 * neither carries the key nor takes it as the marker of its unit, a feature that is delivered marked
 * deleted only, a feature hid of another bundle on this instance as well), and references to hids
 * that neither the delivery nor the system knows. The hids in `requires` of a bundle yml or a feature
 * yml name requirements, not references (features/requirementResolution resolves them), so they
 * count for neither the unknown references nor the test whether an owner of a feature that is off
 * is built.
 * A delivered type, name or hid is shown escaped, and every problem is one line of the message — a
 * line break a schema or a name clash carries into it from a delivered value is escaped too — so none
 * can forge another entry.
 *
 * Per unit: the delivered documents can be the selection of a run, checked with the whole
 * package they come from. Whether a document owns its object or docks into an object of another
 * unit is the answer of the unit model of the whole package. A dock is held to rules of its own
 * instead of its type's schema: its object is there (the owner the run delivers, over the copy of
 * this instance, else that copy; else it names the feature that is off), it is the object the dock
 * names, it has a list to add to, the dock carries nothing but what it adds and its unit marker,
 * takes no key somebody else holds and places only what the app delivers as an owner in a bundle
 * of its own. Dock or own, two placements of one layout never share a stable id. The owners of a
 * feature the run does not deliver are built through their schema as well, so a broken feature
 * shows whatever is selected.
 *
 * Across apps: a run that switches on features of other apps first validates their part, then its
 * own with what those parts deliver (option `coDelivered`). Their documents count as on the
 * instance: a reference to one is known, an owner of theirs is merged over the copy this instance
 * has and is then what a dock adds to and what a delivered owner is compared with, and their fields
 * and widget types are pending while the documents of the run are built, the owners of a feature
 * that is off included.
 */

type ServiceConfiguration = NonNullable<IAppInstallationData['configurations']>[number];

const LINE_BREAKS: Record<string, string> = { '\r': '\\r', '\n': '\\n', '\u2028': '\\u2028', '\u2029': '\\u2029' };

/**
 * A problem as one entry of the message: a line break in it — from a schema error or a name clash
 * that quotes a delivered value as it is — is escaped, so it cannot start another entry.
 */
function oneLine(problem: string): string {
    return problem.replace(/[\r\n\u2028\u2029]/g, (lineBreak) => LINE_BREAKS[lineBreak]);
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
 * Every hid a configuration points at (features/hidReferences): every hid-shaped value but one under
 * a `_hid` key, which belongs to the configuration itself. The `requires` of a bundle yml or a feature
 * yml names requirements, not references (features/requirementResolution resolves them).
 */
function referencesOf(configuration: ServiceConfiguration): Set<string> {
    return hidReferencesOf(configuration, requiresKeyOf(configuration));
}

/**
 * Whether the registry of widget types knows a hid. An unreachable registry says nothing about the
 * reference: reporting it as dangling would turn our own problem into the app's, so it counts as known.
 */
function isRegisteredWidgetType(hid: string): boolean {
    try {
        return FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(hid) !== undefined;
    } catch {
        return true;
    }
}

/** Whether a delivered document is a widget type: what the registry of widget types takes while pending. */
function isWidgetTypeDocument(document: ServiceConfiguration): document is ServiceConfiguration & IFieldWidgetType {
    return document.type === 'fieldWidgetType';
}

/** Whether a delivered document is a field: what the registry of fields takes while pending. */
function isFieldDocument(document: ServiceConfiguration): document is ServiceConfiguration & IValues {
    return document.type === 'field';
}

/**
 * The lists a dock can add entries to (deliveryUnits.dockListsOf), asked with the type as delivered,
 * the one the writers know. A field takes the lists of its target's field type, else of its own.
 */
function listsOf(configuration: ServiceConfiguration, target: Record<string, unknown> | undefined): Readonly<Record<string, ConfigurationListKind>> {
    return dockListsOf(String(configuration.type), String(target?.fieldType ?? configuration.fieldType ?? ''));
}

/**
 * What is wrong with a dock: a configuration that adds to an object of another unit — of a bundle
 * that is not the app's own, or of another unit of its own bundle (deliveryUnitsOf).
 *
 * A dock only adds entries to an object another unit delivers — fields to an entity, list entries
 * to a document or a field — so it is checked against that object instead of its type's schema.
 * The writers add whatever they are told: this is the place that knows whose things these are.
 * Applied unchecked, a dock into a missing target fails half-way through the install, one under a
 * taken key flips that key between two apps on every update, and one that places an object of
 * somebody else changes a placement it does not own.
 *
 * @param target       the object as it will be when the dock is applied (dockTargetOf), if any
 * @param ownDelivered the hids the app delivers as owners in bundles of its own — all a dock may place
 * @param inOwnBundle  whether the dock is one into an object of its own bundle
 * @param missing      the line for a target that is not there
 */
function dockProblems(
    configuration: ServiceConfiguration,
    target: Record<string, unknown> | undefined,
    ownDelivered: ReadonlySet<string>,
    inOwnBundle: boolean,
    missing: string,
): Array<string> {
    const type = schemaTypeOf(configuration);
    const hid = String(configuration._hid ?? '');
    const isEntity = type === 'entity';
    // An entity takes fields (docked one by one, checked below) and entries of its own lists.
    const lists = listsOf(configuration, target);
    const listKeys = isEntity ? ['fields', ...Object.keys(lists)] : Object.keys(lists);
    const fieldTypeLabel = type === 'field' ? `${escaped(target?.fieldType ?? configuration.fieldType ?? '')} field` : type;

    if (listKeys.length === 0) {
        if (inOwnBundle) {
            return [`${describe(configuration)}: a ${fieldTypeLabel} has no list to add to, so only its owner unit delivers it — another unit cannot dock into it`];
        }
        return [
            `${describe(configuration)}: bundle ${escaped(configuration.bundle)} is not the app's own, so the app can only add `
            + `entries to what is there — and a ${fieldTypeLabel} has no list to add to. Deliver it in a bundle of the app`,
        ];
    }
    if (!target) {
        return [missing];
    }
    if (target.type !== type || String(target.name) !== String(configuration.name) || String(target.bundle) !== String(configuration.bundle)) {
        return [
            `${describe(configuration)}: ${escaped(hid)} is ${escaped(target.type)} ${JSON.stringify(String(target.name))} of bundle `
            + `${escaped(target.bundle)} on this instance, not what the dock names`,
        ];
    }

    const problems: Array<string> = [];
    const allowed = dockKeysOf(type, lists);
    const extra = Object.keys(configuration).filter((key) => !allowed.has(key));
    if (extra.length) {
        problems.push(
            `${describe(configuration)}: a dock carries only what it adds (${listKeys.join(', ')}) — ${extra.map(escaped).join(', ')} `
            + `belong${extra.length === 1 ? 's' : ''} to the ${type} itself, which is another ${inOwnBundle ? 'unit' : 'party'}'s`,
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
function dockedBuildProblems(configuration: ServiceConfiguration, target: Record<string, unknown> | undefined): Array<string> {
    if (!target || configuration.type === 'entity') {
        return [];
    }
    try {
        buildThroughSchema(_.cloneDeep(target) as ServiceConfiguration);
    } catch {
        return [];
    }
    const merged: Record<string, unknown> = _.cloneDeep(target);
    for (const [key, kind] of Object.entries(listsOf(configuration, target))) {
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

/** A plain object as a record; anything else as an empty one. */
function plainOf(value: unknown): Record<string, unknown> {
    return _.isPlainObject(value) ? value as Record<string, unknown> : {};
}

/**
 * The object a dock into an object of its own bundle adds to: the owner the run delivers, merged
 * over the copy this instance has, as the owner's write leaves it. Its lists are the stored ones
 * with the owner's entries merged in (mergeConfigurationList 'owner'), and an entity keeps the
 * fields the instance has, with the owner's over them. Without a copy it is the owner as delivered.
 */
function ownerOverInstalled(owner: ServiceConfiguration, installedCopy: Record<string, unknown> | undefined): Record<string, unknown> {
    const object: Record<string, unknown> = { ..._.cloneDeep(installedCopy ?? {}), ..._.cloneDeep(owner) };
    if (!installedCopy) {
        return object;
    }
    for (const [key, kind] of Object.entries(listsOf(owner, installedCopy))) {
        if (!isConfigurationListShaped(kind, owner[key])) {
            continue;
        }
        try {
            object[key] = mergeConfigurationList(kind, installedCopy[key], owner[key], 'owner');
        } catch {
            // The owner's list as delivered: its own write names what cannot be merged.
        }
    }
    if (schemaTypeOf(owner) === 'entity') {
        object.fields = { ...plainOf(installedCopy.fields), ...plainOf(owner.fields) };
    }
    return object;
}

/**
 * Whether a document, delivered or on this instance, is a feature. The type is read as it is
 * written: the capture and the writers know a feature by this spelling only.
 */
function isFeature(document: Readonly<Record<string, unknown>>): boolean {
    return document.type === FEATURE_TYPE;
}

/**
 * The line of a document whose type never carries the key `feature` and that holds a value there
 * (null and "" are no value). Such a type neither takes the key nor reads it as the marker of its
 * unit: the bundle, the feature, the list. Undefined for every other document.
 */
function keyOnTypeWithoutIt(configuration: ServiceConfiguration): string | undefined {
    const descriptor = ConfigTypeRegistry.getInstance().get(schemaTypeOf(configuration));
    const value: unknown = configuration.feature;
    if (!descriptor || marksFeatureUnit(descriptor) || value === undefined || value === null || value === '') {
        return undefined;
    }
    return `${describe(configuration)}: a ${descriptor.type} never carries the key feature (${escaped(value)}) — it belongs to no feature`;
}

/** The line of a document whose feature is there only marked deleted. */
function markedDeleted(configuration: ServiceConfiguration, feature: string): string {
    return `${describe(configuration)}: feature ${escaped(feature)} is marked deleted — a document belongs to a feature that is delivered or installed`;
}

/**
 * The feature hid the key `feature` of a document names, read by the rule of the writers
 * (keyRules.featureOfNew). Undefined for no value, and for a value the writers refuse: the unit
 * model of the package names that one.
 */
function featureHidOf(configuration: ServiceConfiguration): string | undefined {
    try {
        return featureOfNew(configuration, 'owner');
    } catch {
        return undefined;
    }
}

/**
 * What is wrong with the key `feature` of a delivered document, as one line, beyond the rule of the
 * unit model (deliveryUnitsOf). That model owns the rule which feature a document may name: a feature
 * yml the package delivers in the bundle of the document, for a foreign dock one of an own bundle.
 * It names every other value. What it cannot know is checked here:
 * - a type that never carries the key holds a value (keyOnTypeWithoutIt);
 * - every delivered feature yml of that hid is marked deleted, and this instance has no live one in
 *   the bundle: a feature marked deleted is not installed (FeatureService);
 * - of a document of an own bundle, the hid of its feature names a feature of another bundle as
 *   well, delivered or on this instance: the hid of a feature names one feature only.
 * On a foreign dock the key is the marker of the unit that delivers it, so only the first two hold.
 *
 * This instance shows only what ConfigurationDAO has loaded, and that is never a document marked
 * deleted. A copy of a delivered feature that lies marked deleted in another bundle raises no line.
 * The writers agree with that: they take the yml of the own bundle first.
 *
 * @param features   every feature yml of the whole package and of this instance
 * @param foreignDock whether the document is a dock into a bundle the app does not own
 */
function featureKeyProblem(
    configuration: ServiceConfiguration,
    features: ReadonlyArray<Readonly<Record<string, unknown>>>,
    foreignDock: boolean,
): string | undefined {
    const withoutIt = keyOnTypeWithoutIt(configuration);
    if (withoutIt !== undefined) {
        return withoutIt;
    }
    const feature = unitFeatureOf(configuration) === undefined ? undefined : featureHidOf(configuration);
    if (feature === undefined) {
        return undefined;
    }
    const holding = features.filter((candidate) => String(candidate._hid) === feature);
    if (foreignDock) {
        return holding.length > 0 && holding.every((candidate) => candidate.deleted === true) ? markedDeleted(configuration, feature) : undefined;
    }
    const bundle = String(configuration.bundle);
    const own = holding.filter((candidate) => String(candidate.bundle) === bundle);
    const foreign = holding.find((candidate) => String(candidate.bundle) !== bundle);
    if (own.length === 0) {
        return undefined;
    }
    if (foreign) {
        return `${describe(configuration)}: feature ${escaped(feature)} is a feature of bundle ${escaped(foreign.bundle)} as well, `
            + `not of ${escaped(bundle)} alone — the hid of a feature names one feature only`;
    }
    return own.some((candidate) => candidate.deleted !== true) ? undefined : markedDeleted(configuration, feature);
}

/**
 * The name a document is found by when a writer looks for it in its bundle. Undefined for a type
 * found by another key (a translation by its language) and for a document without a name.
 */
function writerNameOf(configuration: Readonly<Record<string, unknown>>): string | undefined {
    if (ConfigTypeRegistry.getInstance().nameParamOf(schemaTypeOf(configuration as ServiceConfiguration)) !== 'name') {
        return undefined;
    }
    return typeof configuration.name === 'string' ? configuration.name : undefined;
}

/** ` of bundle <hid>` for a document of a bundle, nothing for a bundle yml. */
function ofBundle(document: Readonly<Record<string, unknown>>): string {
    return document.bundle === undefined ? '' : ` of bundle ${escaped(document.bundle)}`;
}

/**
 * Two owners of the package that a writer would take for one document: the same type, bundle and
 * name under two hids. A writer finds a document by its name, so the second would overwrite the
 * first and keep its hid. A translation is found by its language and is merged per bundle and
 * language, so it is left out. So is a globally named type: a name it delivers twice is refused
 * across all bundles already (globalNameClashes).
 */
function namesUnderTwoHids(owners: ReadonlyArray<ServiceConfiguration>): Array<string> {
    const registry = ConfigTypeRegistry.getInstance();
    const lines: Array<string> = [];
    const first = new Map<string, string>();
    for (const document of owners) {
        const name = writerNameOf(document);
        if (name === undefined || typeof document._hid !== 'string' || registry.isNamedGlobally(schemaTypeOf(document))) {
            continue;
        }
        const key = `${schemaTypeOf(document)}|${String(document.bundle ?? '')}|${name}`;
        const hid = first.get(key);
        if (hid === undefined) {
            first.set(key, document._hid);
        } else if (hid !== document._hid) {
            lines.push(
                `${describe(document)}: ${escaped(document.type)} ${JSON.stringify(name)}${ofBundle(document)} is delivered under ${escaped(hid)} `
                + `and under ${escaped(document._hid)} — a writer finds a document by its name, so one name holds one hid`,
            );
        }
    }
    return lines;
}

/**
 * An owner the run delivers, compared with this instance. Refused: its hid held by a document of
 * another type, name or bundle (a delivery never renames or moves a document, and a writer would
 * write a second file with the same hid), and its name held in its bundle under another hid (a
 * writer would take over that file and keep that hid). The renames of the run (`renamed`: the name
 * of each document a renameEntity or renameField of the run changes) only free: they run before the
 * configuration, so a document they give the delivered name passes, and a name they move away is
 * no longer held. A translation is left out: its file has its own hid, found by the language. So is
 * a document marked deleted: it is no live document.
 */
function heldOtherwise(
    configuration: ServiceConfiguration,
    installed: ReadonlyArray<Record<string, unknown>>,
    renamed: ReadonlyMap<Readonly<Record<string, unknown>>, string>,
): Array<string> {
    const type = schemaTypeOf(configuration);
    const name = writerNameOf(configuration);
    if (name === undefined || typeof configuration._hid !== 'string') {
        return [];
    }
    const hid = configuration._hid;
    const lines: Array<string> = [];
    // ConfigurationDAO holds no document marked deleted: such a document is no live one.
    const live = installed.filter((document) => document.deleted !== true);
    /** The name of a document of this instance once the renames of the run ran. */
    const nameAfter = (document: Record<string, unknown>): unknown => (renamed.has(document) ? renamed.get(document) : document.name);
    const held = live.find((document) => String(document._hid) === hid);
    const heldUnderName = held !== undefined && (String(held.name) === name || String(nameAfter(held)) === name);
    if (held && (schemaTypeOf(held as ServiceConfiguration) !== type || !heldUnderName || String(held.bundle ?? '') !== String(configuration.bundle ?? ''))) {
        lines.push(
            `${describe(configuration)}: ${escaped(hid)} is ${escaped(held.type)} ${JSON.stringify(String(held.name))}${ofBundle(held)} on this instance — `
            + 'a delivery never renames or moves a document',
        );
    }
    const namesake = live.find((document) => schemaTypeOf(document as ServiceConfiguration) === type && document.name === name && nameAfter(document) === name
        && String(document.bundle ?? '') === String(configuration.bundle ?? '') && String(document._hid) !== hid);
    if (namesake) {
        lines.push(
            `${describe(configuration)}: this instance has ${escaped(configuration.type)} ${JSON.stringify(name)}${ofBundle(configuration)} under `
            + `${escaped(namesake._hid)} — a writer would take over its file and keep that hid`,
        );
    }
    return lines;
}

/** How the validation of a delivery is asked. */
export interface IValidateAppConfigurationsOptions {
    /**
     * The whole package, when `configurations` is the selection of a run (deliveryPlan). The roles
     * (owner or dock) and the structural problems come from it, and a dock into an object of a
     * feature that is off names that feature. Left out, the delivered documents are the whole package.
     */
    package?: ReadonlyArray<ServiceConfiguration>;
    /**
     * The renames the migrations of the run execute before the configuration is written
     * (migrationRenames.renamesOfRun, from the range and the features the migrations get). They
     * only free: an owner whose hid they give the delivered name passes, and a name they move away
     * is no longer held. Left out, the instance is compared as it is: a run that executes no migration.
     */
    renames?: ReadonlyArray<IConfigurationRename>;
    /**
     * What the other apps of the run deliver before this one, each its whole package and its
     * selection: the activations a run switches on first (coActivation.ts). Their documents count as
     * on the instance, their owners over the copies it has, and their fields and widget types are
     * pending. Left out, the run delivers nothing of other apps.
     */
    coDelivered?: ReadonlyArray<ICoDeliveredPackage>;
}

/** What other apps of the run deliver, as the validation of the run takes it. */
interface ICoDeliveredDocuments {
    /** Every document of their selections: a reference to one is known. */
    documents: Array<ServiceConfiguration>;
    /** The owners of their selections, each the whole object it writes. */
    owners: Array<ServiceConfiguration>;
}

/**
 * The documents of the selections of other apps of the run, and which of them are owners: by the
 * unit model of the whole package of each app, as its own validation and its writers tell them.
 */
function coDeliveredDocumentsOf(packages: ReadonlyArray<ICoDeliveredPackage>): ICoDeliveredDocuments {
    const documents: Array<ServiceConfiguration> = [];
    const owners: Array<ServiceConfiguration> = [];
    for (const other of packages) {
        const entries = selectionEntriesOf(other.selected, other.ownBundle, other.configurations);
        other.selected.forEach((document, index) => {
            documents.push(document);
            if (entries[index]?.role === 'owner') {
                owners.push(document);
            }
        });
    }
    return { documents, owners };
}

/**
 * This instance as the run meets it: the owners other apps of the run deliver before it, each over
 * the copy this instance has, then every other document of the instance as it is.
 */
function instanceWith(installed: ReadonlyArray<Record<string, unknown>>, coOwners: ReadonlyArray<ServiceConfiguration>): Array<Record<string, unknown>> {
    if (coOwners.length === 0) {
        return [...installed];
    }
    const copies = new Map(installed.map((document) => [String(document._hid), document]));
    const merged = coOwners.map((owner) => ownerOverInstalled(owner, copies.get(String(owner._hid))));
    const coHids = new Set(coOwners.map((owner) => String(owner._hid)));
    return [...merged, ...installed.filter((document) => !coHids.has(String(document._hid)))];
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
 * Per unit: the role of every document comes from the unit model of the whole package
 * (deliveryUnitsOf). An owner is built through the schema of its type, the owners of a feature
 * that is off too. A dock adds to an object of another unit, own or foreign, and is checked against
 * that object: the owner the run delivers merged over the copy this instance has, else that copy.
 * The structural problems of the unit model are named for the whole package, whatever is selected.
 * What compares with this instance (the names, the hids, the docks, the references) is asked of the
 * selected documents.
 *
 * @param configurations the documents the run delivers: the whole package, or the selection of a run
 * @param ownBundle      the bundle hid of the app's manifest; what is delivered into any bundle but
 *                       this one and those whose bundle config the delivery ships is a dock
 */
export async function validateAppConfigurations(
    configurations: Array<ServiceConfiguration> | undefined,
    ownBundle: string,
    options: IValidateAppConfigurationsOptions = {},
): Promise<void> {
    if (!configurations?.length) {
        return;
    }

    const problems: Array<string> = [];

    // Refused outright, and left out of every other check: what such a document would build to or
    // point at is beside the point.
    const notShippable = notShippableTypes();
    const shippable = (configuration: ServiceConfiguration): boolean => !notShippable.has(schemaTypeOf(configuration));
    const refused = configurations.filter((configuration) => !shippable(configuration));
    for (const configuration of refused) {
        problems.push(`${describe(configuration)}: an app may not ship ${schemaTypeOf(configuration)} configurations — the core alone writes them`);
    }
    configurations = configurations.filter(shippable);
    const whole = options.package === undefined ? configurations : options.package.filter(shippable);

    // The unit model of the whole package. Its structural problems are named first: the feature a
    // document names (the one place of that rule), the same object twice in one unit or one hid in
    // two bundles (typically a stray copy of a file that was meant to be edited in place), two whole
    // documents of one object, a dock that names another object than its owner, a core dock into a
    // feature of its bundle, one entity key for two fields and an entry one unit replaces of another.
    // A package without features gets only the "delivered twice" line, which names no unit.
    const units = deliveryUnitsOf(whole, ownBundle);
    problems.push(...units.problems);
    const ownedBundles = ownedBundlesOf(whole, ownBundle);
    const names = new UnitNames(whole);
    // The entry of each delivered document in the model of the whole package. A copy of a document
    // in its own unit is named as delivered twice above, and is checked like its owner.
    const selectedEntries = selectionEntriesOf(configurations, ownBundle, whole, units.entries);
    const entries = new Map<ServiceConfiguration, ISelectedEntry>(configurations.map((configuration, index) => [configuration, selectedEntries[index]]));
    /** The entry of a document, as the validation takes it. */
    const entryOf = (configuration: ServiceConfiguration): ISelectedEntry | undefined => entries.get(configuration);
    /** A document that adds to an object of another unit: of a bundle that is not the app's own, or of its own bundle. */
    const isDock = (configuration: ServiceConfiguration): boolean => entryOf(configuration)?.role === 'dock';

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
    // The fields and widget types the other apps of the run deliver before it are pending as well.
    const coDelivered = coDeliveredDocumentsOf(options.coDelivered ?? []);
    const coWidgetTypes = coDelivered.owners.filter(isWidgetTypeDocument);
    const coFields = coDelivered.owners.filter(isFieldDocument);
    const withPending = (check: () => Promise<void>): Promise<void> => FieldWidgetTypeService.getInstance().withPendingTypes(
        [...deliveredWidgetTypes, ...coWidgetTypes], () => FieldService.getInstance().withPendingFields([...deliveredFields, ...coFields], check),
    );
    await withPending(async () => {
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
    });

    // This instance as the run meets it: what the other apps of the run deliver before it is on it.
    const onInstance = await ConfigurationDAO.getInstance().getAll();
    const installed = instanceWith(onInstance, coDelivered.owners);

    // The owners of a feature this run does not deliver (off, or marked deleted) are built through
    // their schema too, with the widget types and fields of the whole package pending: an authoring
    // error shows whatever is selected, and its line names the feature. An owner that points at a
    // hid nobody knows (not in the package, not on this instance, no system hid, no registered
    // widget type) gets no line: it may be built for another app, and the run that selects it names
    // the reference. Its widget type or field is pending all the same. The checks against this
    // instance stay on the selection.
    const selectedFeatures = new Set(configurations.map((configuration) => entryOf(configuration)?.unit.feature));
    const anywhere = new Set([...whole, ...installed, ...coDelivered.documents].map((document) => String(document._hid)));
    const knownAnywhere = (hid: string): boolean => anywhere.has(hid) || SystemConfigurationService.getInstance().hasHid(hid)
        || (isHidOfType(hid, 'FieldWidgetType') && isRegisteredWidgetType(hid));
    const offOwners = units.entries
        .filter((entry) => entry.role === 'owner' && entry.unit.feature !== undefined && !selectedFeatures.has(entry.unit.feature))
        .map((entry) => ({
            document: whole[entry.index],
            line: `${describe(whole[entry.index])} of ${names.unit(entry.unit)} (not selected)`,
            named: [...referencesOf(whole[entry.index])].every(knownAnywhere),
        }));
    const offBuild = (owner: { document: ServiceConfiguration; line: string; named: boolean }): boolean => {
        try {
            buildThroughSchema(owner.document);
            return true;
        } catch (e) {
            if (owner.named) {
                problems.push(`${owner.line}: ${errorMessage(e)}`);
            }
            return false;
        }
    };
    const offWidgetTypes = offOwners.filter((owner) => isWidgetTypeDocument(owner.document) && offBuild(owner)).map((owner) => owner.document).filter(isWidgetTypeDocument);
    const offFields = offOwners.map((owner) => owner.document).filter(isFieldDocument);
    await FieldWidgetTypeService.getInstance().withPendingTypes([...deliveredWidgetTypes, ...coWidgetTypes, ...offWidgetTypes], () => FieldService.getInstance().withPendingFields(
        [...deliveredFields, ...coFields, ...offFields], async () => {
            offOwners.filter((owner) => !isWidgetTypeDocument(owner.document) && owner.named).forEach(offBuild);
        },
    ));

    // A name a globally named type addresses its documents by may stand for one document only, and a
    // delivered definition may not take over the state a name already holds.
    problems.push(...globalNameClashes(configurations, installed));
    problems.push(...await stateOnlyNameClashes(configurations, installed));

    // A writer finds a document by its type, bundle and name. One name under two hids in the whole
    // package, and an owner the instance holds under another hid, name or bundle, would be written
    // over or written twice. The instance is taken as the renames of the run leave it.
    problems.push(...namesUnderTwoHids(units.entries.filter((entry) => entry.role === 'owner').map((entry) => whole[entry.index])));
    // The renames run on this instance: what other apps deliver in the run is not renamed.
    const renamed = namesAfterRenames(options.renames ?? [], onInstance);
    for (const configuration of configurations) {
        if (!isDock(configuration)) {
            problems.push(...heldOtherwise(configuration, installed, renamed));
        }
    }

    // A placement is known by its stable id: two of one layout sharing one — a copied yml entry —
    // would be taken for the same placement by the next merge, which then drops one of them.
    for (const configuration of configurations) {
        for (const [key, kind] of Object.entries(listsOf(configuration, undefined))) {
            const twice = kind === 'slotList' ? duplicateSlotIds(configuration[key]) : [];
            if (twice.length) {
                problems.push(`${describe(configuration)}: ${key} holds the placement id ${twice.map(escaped).join(', ')} twice in one layout — give the copy an id of its own`);
            }
        }
    }

    // Docks: what the app adds to objects of another unit. Only what it delivers as an owner in a
    // bundle of its own may be placed there. A dock into an own object adds to the owner the run
    // delivers (over the copy of this instance), else to that copy. When neither is there, its
    // object belongs to a feature that is off: the line names it, a safety net for a selection that
    // leaves out a feature a selected feature needs.
    const ownDelivered = new Set<string>();
    for (const configuration of configurations) {
        if (!isDock(configuration) && typeof configuration._hid === 'string') {
            ownDelivered.add(configuration._hid);
        }
    }
    await withPending(async () => {
        for (const configuration of configurations) {
            const entry = entryOf(configuration);
            if (entry?.role !== 'dock') {
                continue;
            }
            const hid = String(configuration._hid ?? '');
            const installedCopy = installed.find((existing) => String(existing._hid) === hid);
            // An entity the system provides is a target although this instance has no file of it, and
            // its own fields count whatever the file of the instance lists (entities/systemEntities).
            const system = schemaTypeOf(configuration) === 'entity' ? systemEntityOf({ hid }) : undefined;
            let target: Record<string, unknown> | undefined = system ? overSystemEntity(system, installedCopy as IValues | undefined) : installedCopy;
            let missing = `${describe(configuration)} is docked into, but this instance does not have it (${escaped(hid)}) — install the app that delivers it first`;
            if (entry.object !== 'foreign') {
                const owner = configurations.find((candidate) => String(candidate._hid) === hid && entryOf(candidate)?.role === 'owner');
                target = owner ? ownerOverInstalled(owner, installedCopy) : installedCopy;
                if (entry.object.feature !== undefined) {
                    const feature = names.feature(entry.object.feature);
                    missing = `${describe(configuration)}: its object belongs to feature ${feature}, which this run does not deliver and this instance does not have — select ${feature} too`;
                }
            }
            const found = dockProblems(configuration, target, ownDelivered, entry.object !== 'foreign', missing);
            problems.push(...found.length ? found : dockedBuildProblems(configuration, target));
        }
    });

    // What the app brings along and what this instance already has on disk.
    const delivered = new Set<string>();
    for (const configuration of configurations) {
        if (typeof configuration._hid === 'string') {
            delivered.add(configuration._hid);
        }
    }
    for (const configuration of [...installed, ...coDelivered.documents]) {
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
        return isHidOfType(hid, 'FieldWidgetType') && isRegisteredWidgetType(hid);
    };

    // The key `feature` beyond the rule of the unit model, which named its lines first. On a
    // foreign dock the key marks the unit that delivers it: a feature yml of an own bundle of the
    // package. Which feature the object belongs to is its owner's to say, and no writer applies
    // the key of a dock.
    const features = [...configurations, ...installed].filter(isFeature);
    const appFeatures = whole.filter((document) => isFeature(document) && ownedBundles.has(String(document.bundle)));
    for (const configuration of configurations) {
        const entry = entryOf(configuration);
        const foreignDock = entry?.role === 'dock' && entry.object === 'foreign';
        const problem = featureKeyProblem(configuration, foreignDock ? appFeatures : features, foreignDock);
        if (problem) {
            problems.push(problem);
        }
    }

    // Reported per configuration rather than as one list of hids: knowing that a reference dangles
    // is only half the answer, the other half is which object points at it.
    for (const configuration of configurations) {
        const missing = [...referencesOf(configuration)].filter((hid) => !isKnown(hid));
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
