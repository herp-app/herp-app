import _ from 'lodash';
import type { IAppInstallationData } from 'herp-types';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import { marksFeatureUnit } from '../configTypes/defineConfigType.js';
import { featureKeyUpdateOf } from '../configTypes/keyRules.js';
import { isConfigurationListShaped, mergeConfigurationList, type ConfigurationListKind } from '../configTypes/configurationListMerge.js';
import { fieldListsOf, fieldListsOfAnyType } from '../fields/fieldDeliveryRules.js';
import { errorMessage } from '../utils/errorMessage.js';
import { CORE_ON_OWN_FEATURE, describe, escaped, schemaTypeOf } from './deliveryMessages.js';
import { FEATURE_KEY, FEATURE_TYPE } from 'herp-types';

/**
 * @file The unit model of a delivered package, read from the package alone. A unit is the core of a
 * bundle or one feature of it. Every delivered document belongs to one delivering unit: a bundle
 * yml to the core of itself, a feature yml to itself, any other document to the feature its
 * top-level key `feature` names, or to the core when the key is missing, null or "", or its type
 * never carries the key. A document in a bundle the package owns has the unit (its bundle, its
 * feature). A document in a bundle the package does not own is a dock. Its unit is the feature it
 * names, or the core of the manifest bundle.
 *
 * Owner or dock: an object is a hid in its bundle. In an own bundle, an object with one document has
 * it as its owner, in whatever unit it names. An object with more documents has one whole document,
 * the owner. Every other document of it is dock-shaped: it carries only its identity, `feature` and
 * the lists of its type (dockKeysOf, the one rule of what a dock may carry). It is a dock of its unit
 * into the owner's unit. Bundle and feature ymls are always owners.
 *
 * The structural problems of the whole package are found here too, one line each, and apart the
 * ones about hids and objects (hidProblems). This is the one place of the rule which feature a
 * document may name: a feature yml of the package in the bundle of the document, for a foreign
 * dock one of an own bundle. The validation of a delivery names all these lines as well. The entries
 * of the documents a run delivers come from the whole package (selectionEntriesOf), which the
 * validation, the groups and the review share. The bundles the app owns (ownedBundlesOf) live here
 * too. Pure: no service and no instance, so the delivery and an export of a bundle can both ask it.
 * A unit is keyed as one text by unitKey. The names a line gives units (UnitNames) come from the
 * package first, then from the other documents a caller hands in (other packages, the tree).
 */

/** A document an app delivers. */
export type DeliveredDocument = NonNullable<IAppInstallationData['configurations']>[number];

/**
 * The bundles an app delivers as their owner: the bundle of its manifest and every bundle whose
 * bundle config it ships. What it delivers into any other bundle is a dock.
 */
export function ownedBundlesOf(configurations: ReadonlyArray<DeliveredDocument>, ownBundle: string): Set<string> {
    const owned = new Set<string>([String(ownBundle)]);
    for (const configuration of configurations) {
        if (configuration.type === 'bundle' && configuration._hid) {
            owned.add(String(configuration._hid));
        }
    }
    return owned;
}

/** A unit: the core of a bundle (no feature) or one feature of it. */
export interface IDeliveryUnit {
    bundle: string;
    feature?: string;
}

/** Whether a document delivers its object (owner) or only adds entries to an object of another unit (dock). */
export type DeliveryRole = 'owner' | 'dock';

/** What the unit model says about one delivered document. */
export interface IDeliveryUnitEntry {
    /** The position of the document in the package. */
    index: number;
    /** The unit that delivers the document. */
    unit: IDeliveryUnit;
    role: DeliveryRole;
    /**
     * The unit of the object the document delivers into: its own unit for an owner, the owner's unit
     * for a dock in an own bundle, and 'foreign' for a dock into a bundle the package does not own.
     */
    object: IDeliveryUnit | 'foreign';
}

/**
 * The entry of a document a run delivers (selectionEntriesOf): its entry in the whole package, with
 * the position there as `packageIndex`.
 */
export interface ISelectedEntry extends Omit<IDeliveryUnitEntry, 'index'> {
    /**
     * The position in the whole package of the document, or of the document whose hid it keeps in
     * its unit (a merged translation). Undefined for a document the whole package does not hold in
     * its unit: a translation merged from features only, which belongs to the core.
     */
    packageIndex?: number;
}

/** The unit model of a package: one entry per document, in package order, and the structural problems. */
export interface IDeliveryUnits {
    entries: Array<IDeliveryUnitEntry>;
    /** Every structural problem: the lines about the feature a document names, then `hidProblems`. */
    problems: Array<string>;
    /** The structural problems about the hids and the objects of the package. */
    hidProblems: Array<string>;
    /** The lines about the feature a document names: `problems` without `hidProblems`. */
    featureKeyProblems: Array<string>;
}

/**
 * The keys every dock may carry: what names its object, and `feature`, the marker of the unit that
 * delivers it. No writer applies `feature` on a dock.
 */
export const DOCK_IDENTITY_KEYS: ReadonlyArray<string> = ['_hid', 'type', 'bundle', 'name', FEATURE_KEY];

/**
 * The lists a dock of a type can add entries to, by key: those of the field type for a field, the
 * keys whose rule says `merge` for a registered document type. None for a type without a list. The
 * type is read as the caller spells it: the unit model asks with the type a document builds as,
 * the validation with the type as delivered, which is the one the writers know.
 */
export function dockListsOf(type: string, fieldType: string | undefined): Readonly<Record<string, ConfigurationListKind>> {
    if (type === 'field') {
        return fieldListsOf(fieldType ?? '');
    }
    return ConfigTypeRegistry.getInstance().configurationListsOf(type);
}

/**
 * Every key a dock may carry: its identity keys, the lists it adds to (dockListsOf), `fields` on an
 * entity and `fieldType` on a field. The unit model (isDockShaped) and the validation of a dock ask
 * this one rule. Each caller picks the field type: the unit model reads the document's own first, the
 * validation its target's.
 *
 * @param type  the type the document builds as
 * @param lists the lists of the dock, from dockListsOf
 */
export function dockKeysOf(type: string, lists: Readonly<Record<string, ConfigurationListKind>>): Set<string> {
    const keys = new Set([...DOCK_IDENTITY_KEYS, ...Object.keys(lists)]);
    if (type === 'entity') {
        keys.add('fields');
    }
    if (type === 'field') {
        keys.add('fieldType');
    }
    return keys;
}

/**
 * The line of a document whose key `feature` names no feature the package delivers: a value that
 * is no hid of a feature in the words of the writers (keyRules.featureKeyUpdateOf), a foreign dock
 * in the words of a dock, any other document in the words of the unit model.
 */
function notDeliveredFeature(document: DeliveredDocument, feature: string, isOwned: boolean): string {
    try {
        featureKeyUpdateOf(document, 'owner');
    } catch (e) {
        return `${describe(document)}: ${errorMessage(e)}`;
    }
    if (!isOwned) {
        return `${describe(document)}: feature ${escaped(feature)} is no feature this app delivers — a dock names the feature of its own app it belongs to`;
    }
    return `${describe(document)}: feature ${escaped(feature)} is no feature this package delivers — a document belongs to the core or to a feature of its package`;
}

/** The bundle a document lies in: a bundle yml lies in itself. */
function bundleOf(document: DeliveredDocument): string {
    return document.type === 'bundle' ? String(document._hid ?? '') : String(document.bundle ?? '');
}

/** One object of the package: its hid in its bundle. Copies in another bundle are other objects. */
function objectKeyOf(document: DeliveredDocument): string {
    return `${String(document._hid)}|${bundleOf(document)}`;
}

/** A unit as one text, to compare two of them: `<bundle hid>|<feature hid or ''>`. */
export function unitKey(unit: IDeliveryUnit): string {
    return `${unit.bundle}|${unit.feature ?? ''}`;
}

/** The unit a text of unitKey stands for. */
export function unitOfKey(key: string): IDeliveryUnit {
    const [bundle, feature = ''] = key.split('|');
    return feature === '' ? { bundle } : { bundle, feature };
}

/**
 * The key of a live document, as the test whether a feature is already there looks it up: its hid
 * and its bundle. A bundle yml has no bundle.
 */
export function liveKey(hid: unknown, bundle: unknown): string {
    return `${String(hid)}|${String(bundle ?? '')}`;
}

/**
 * The feature a document belongs to, by its top-level key `feature`. A feature yml belongs to
 * itself. A document without the key, or with null or "", belongs to the core: undefined. So does
 * a document of a type that never carries the key (a bundle yml, a list): the validation of the
 * delivery refuses the key there. An inner block's key is the document's own and is not read.
 */
export function unitFeatureOf(document: Readonly<Record<string, unknown>>): string | undefined {
    if (document.type === FEATURE_TYPE) {
        return document._hid === undefined || document._hid === null ? undefined : String(document._hid);
    }
    const descriptor = ConfigTypeRegistry.getInstance().get(schemaTypeOf(document));
    if (document.type === 'bundle' || (descriptor !== undefined && !marksFeatureUnit(descriptor))) {
        return undefined;
    }
    const feature = document.feature;
    if (feature === undefined || feature === null || feature === '') {
        return undefined;
    }
    return String(feature);
}

/**
 * Whether a document carries only what a dock may carry: `_hid`, `type`, `bundle`, `name`,
 * `feature`, the lists of its type, `fields` on an entity, and `fieldType` and the lists of its field
 * type on a field. A bundle yml and a feature yml are never dock-shaped.
 *
 * @param fieldType the field type of a field that does not state its own (the owner's)
 */
export function isDockShaped(document: Readonly<Record<string, unknown>>, fieldType?: string): boolean {
    const type = schemaTypeOf(document);
    if (type === 'bundle' || type === FEATURE_TYPE) {
        return false;
    }
    const allowed = dockKeysOf(type, dockListsOf(type, String(document.fieldType ?? fieldType ?? '')));
    return Object.keys(document).every((key) => allowed.has(key));
}

/**
 * Whether a document is a dock only: dock-shaped (isDockShaped), of a type a dock can add to (a
 * list, or fields on an entity). Such a document is no whole object: its build through the schema
 * of its type fails (the guard in deliveryUnits.spec). A dock-shaped document of a type without
 * lists may be a whole one, where the schema needs nothing more.
 */
export function isDockOnly(document: Readonly<Record<string, unknown>>): boolean {
    const type = schemaTypeOf(document);
    return isDockShaped(document) && (type === 'entity' || Object.keys(dockListsOf(type, String(document.fieldType ?? ''))).length > 0);
}

/**
 * The names a message gives the units of a package. A unit the package does not deliver is named
 * after the other documents handed in (those of other apps a run switches on, then those of the
 * tree), else by its hid. The first name found wins, so the package names its own units.
 */
export class UnitNames {
    private readonly _bundles = new Map<string, string>();
    private readonly _features = new Map<string, string>();

    /**
     * @param configurations the package
     * @param others         more documents that name units, in the order their names count
     */
    constructor(configurations: ReadonlyArray<DeliveredDocument>, others: ReadonlyArray<Readonly<Record<string, unknown>>> = []) {
        for (const document of [...configurations, ...others]) {
            const hid = String(document._hid ?? '');
            if (document.type === 'bundle' && document.name !== undefined && !this._bundles.has(hid)) {
                this._bundles.set(hid, String(document.name));
            }
            if (document.type === FEATURE_TYPE && document.name !== undefined && !this._features.has(hid)) {
                this._features.set(hid, String(document.name));
            }
        }
    }

    /** A bundle by its name in the package, else by its hid. */
    bundle(hid: string): string {
        return JSON.stringify(this._bundles.get(hid) ?? hid);
    }

    /** A feature by its name in the package, else by its hid. */
    feature(hid: string): string {
        return JSON.stringify(this._features.get(hid) ?? hid);
    }

    /** A unit: `the core of "safety"` or `feature "tracking"`. */
    unit(unit: IDeliveryUnit): string {
        return unit.feature === undefined ? `the core of ${this.bundle(unit.bundle)}` : `feature ${this.feature(unit.feature)}`;
    }
}

/** A document with its position and its unit, while the model is worked out. */
interface IPlaced {
    index: number;
    document: DeliveredDocument;
    unit: IDeliveryUnit;
    owned: boolean;
}

/**
 * The unit model of a package: for every document its delivering unit, whether it is the owner of
 * its object or a dock, and the unit of that object. And the structural problems of the whole
 * package, whatever is selected:
 * - the same hid twice in one unit (a dock into an object of its own unit is one of these). The
 *   line names a feature unit, and names no unit for a core;
 * - one hid in two bundles: a dock names the bundle of its owner, so this is a stray copy as well,
 *   with the same line as for a core. Each copy keeps its own role (an owner in an own bundle, else
 *   a dock);
 * - two whole documents of one object in two units;
 * - documents of one own object in two or more units that are all dock-shaped, so no unit
 *   delivers the object whole;
 * - a dock whose type or name differs from its owner in the package;
 * - a core dock into a feature of its bundle;
 * - one entity key that maps to two fields across the documents of one entity in two units;
 * - an entry of one object that one unit delivers and another unit replaces (replacedEntries);
 * - a document that names a feature the package does not deliver, or a feature of another bundle;
 * - a feature yml in a bundle the package does not own.
 * An object is a hid in its bundle. In a package without any `feature`, every document of an own
 * bundle is an owner and every other document is a dock. A second copy of one hid gets only the line
 * "delivered twice", which names no unit. The lines of the last two points come first in
 * `problems`. `hidProblems` holds the others.
 *
 * @param ownBundle the bundle hid of the app's manifest
 */
export function deliveryUnitsOf(configurations: ReadonlyArray<DeliveredDocument>, ownBundle: string): IDeliveryUnits {
    const owned = ownedBundlesOf(configurations, ownBundle);
    const names = new UnitNames(configurations);
    // The lines about the feature a document names, and the lines about its hid.
    const naming: Array<string> = [];
    const problems: Array<string> = [];

    // The features the package delivers: feature ymls of an own bundle, by hid.
    const featureBundles = new Map<string, string>();
    for (const document of configurations) {
        if (document.type === FEATURE_TYPE && owned.has(String(document.bundle)) && !featureBundles.has(String(document._hid))) {
            featureBundles.set(String(document._hid), String(document.bundle));
        }
    }

    const placed: Array<IPlaced> = configurations.map((document, index) => {
        const feature = unitFeatureOf(document);
        if (document.type === 'bundle') {
            return { index, document, unit: { bundle: String(document._hid ?? '') }, owned: true };
        }
        const bundle = String(document.bundle ?? '');
        // Without a bundle a document is no dock: the groups report it.
        const isOwned = !document.bundle || owned.has(bundle);
        if (document.type === FEATURE_TYPE && !isOwned) {
            naming.push(`${describe(document)}: a feature belongs to a bundle of the app, and ${names.bundle(bundle)} is not the app's own`);
            return { index, document, unit: { bundle, feature }, owned: false };
        }
        if (document.type !== FEATURE_TYPE && feature !== undefined) {
            const featureBundle = featureBundles.get(feature);
            if (featureBundle === undefined) {
                naming.push(notDeliveredFeature(document, feature, isOwned));
            } else if (isOwned && featureBundle !== bundle) {
                naming.push(
                    `${describe(document)}: feature ${names.feature(feature)} belongs to bundle `
                    + `${names.bundle(featureBundle)}, not to ${names.bundle(bundle)} — a document belongs to a feature of its own bundle`,
                );
            }
            if (!isOwned) {
                return { index, document, unit: { bundle: featureBundle ?? String(ownBundle), feature }, owned: false };
            }
        }
        if (!isOwned) {
            return { index, document, unit: { bundle: String(ownBundle) }, owned: false };
        }
        return { index, document, unit: feature === undefined ? { bundle } : { bundle, feature }, owned: true };
    });

    // The same hid twice in one unit, own or foreign: a stray copy, or a dock into its own unit.
    // Only a feature names itself in the line, a core does not. A hid lies in one bundle, and a dock
    // names the bundle of its owner: one hid in two bundles is a stray copy too, with the core's line.
    const seenInUnit = new Set<string>();
    const bundleOfHid = new Map<string, string>();
    for (const { document, unit } of placed) {
        if (typeof document._hid !== 'string') {
            continue;
        }
        const key = `${unitKey(unit)}|${document._hid}`;
        const firstBundle = bundleOfHid.get(document._hid);
        if (seenInUnit.has(key)) {
            const by = unit.feature === undefined ? '' : ` by ${names.unit(unit)}`;
            problems.push(`${describe(document)} is delivered twice${by} (${escaped(document._hid)}) — one of its files is a stray copy`);
        } else if (firstBundle !== undefined && firstBundle !== bundleOf(document)) {
            problems.push(`${describe(document)} is delivered twice (${escaped(document._hid)}) — one of its files is a stray copy`);
        }
        seenInUnit.add(key);
        if (firstBundle === undefined) {
            bundleOfHid.set(document._hid, bundleOf(document));
        }
    }

    const entries: Array<IDeliveryUnitEntry> = placed.map(({ index, unit, owned: isOwned }) => (
        isOwned ? { index, unit, role: 'owner', object: unit } : { index, unit, role: 'dock', object: 'foreign' }
    ));

    // Own objects that occur more than once: one whole document owns the object, the others dock
    // into it. Copies in another bundle are no docks: they keep their roles and are named above.
    const byObject = _.groupBy(placed.filter((entry) => entry.owned && typeof entry.document._hid === 'string'), (entry) => objectKeyOf(entry.document));
    for (const group of Object.values(byObject)) {
        if (group.length < 2) {
            continue;
        }
        const hid = String(group[0].document._hid);
        const fieldType = group.map((entry) => entry.document.fieldType).find((value) => value !== undefined);
        const whole = group.filter((entry) => !isDockShaped(entry.document, fieldType === undefined ? undefined : String(fieldType)));
        const owner = whole[0] ?? group[0];

        const wholeUnits = _.uniqBy(whole, (entry) => unitKey(entry.unit));
        if (wholeUnits.length > 1) {
            problems.push(
                `${describe(owner.document)} is delivered whole by ${names.unit(wholeUnits[0].unit)} and by ${names.unit(wholeUnits[1].unit)} (${escaped(hid)}) — `
                + 'one unit owns an object, every other unit docks into it with its identity and the lists it adds only',
            );
        }
        const groupUnits = _.uniqBy(group, (entry) => unitKey(entry.unit)).map((entry) => names.unit(entry.unit));
        // Copies in one unit only are named as delivered twice above: that unit delivers the object.
        if (whole.length === 0 && groupUnits.length > 1) {
            problems.push(`${describe(owner.document)} is docked into by ${groupUnits.join(' and ')} (${escaped(hid)}), but no unit delivers it whole — the package must hold its owner`);
        }

        for (const dock of group) {
            if (dock === owner) {
                continue;
            }
            entries[dock.index] = { index: dock.index, unit: dock.unit, role: 'dock', object: owner.unit };
            if (unitKey(dock.unit) === unitKey(owner.unit)) {
                // Reported above as delivered twice by that unit.
                continue;
            }
            const differs = ['type', 'name'].some((key) => String(dock.document[key]) !== String(owner.document[key]));
            if (differs) {
                problems.push(
                    `${describe(dock.document)} of ${names.unit(dock.unit)}: ${escaped(hid)} is ${escaped(owner.document.type)} ${JSON.stringify(String(owner.document.name))} `
                    + `of bundle ${escaped(owner.document.bundle)} in ${names.unit(owner.unit)}, not what the dock names`,
                );
            }
            if (dock.unit.feature === undefined && owner.unit.feature !== undefined) {
                problems.push(
                    `${describe(dock.document)}: ${names.unit(dock.unit)} docks into ${names.unit(owner.unit)}, which owns it (${escaped(hid)}) — `
                    + CORE_ON_OWN_FEATURE,
                );
            }
        }
    }

    // One key of an entity holds one field, across every document of that entity, own or foreign.
    const entities = _.groupBy(placed.filter((entry) => schemaTypeOf(entry.document) === 'entity' && typeof entry.document._hid === 'string'), (entry) => objectKeyOf(entry.document));
    for (const group of Object.values(entities)) {
        const held = new Map<string, { field: string; unit: IDeliveryUnit }>();
        const reported = new Set<string>();
        for (const { document, unit } of group) {
            const fields = _.isPlainObject(document.fields) ? document.fields as Record<string, unknown> : {};
            for (const [key, field] of Object.entries(fields)) {
                const first = held.get(key);
                if (!first) {
                    held.set(key, { field: String(field), unit });
                } else if (first.field !== String(field) && !reported.has(key) && unitKey(first.unit) !== unitKey(unit)) {
                    // A second document of one unit is named as delivered twice above.
                    reported.add(key);
                    problems.push(
                        `${describe(document)}: key ${JSON.stringify(key)} holds ${escaped(first.field)} in ${names.unit(first.unit)} and ${escaped(field)} in `
                        + `${names.unit(unit)} — one key holds one field`,
                    );
                }
            }
        }
    }

    problems.push(...replacedEntries(placed, names));

    return { entries, problems: [...naming, ...problems], hidProblems: problems, featureKeyProblems: naming };
}

/**
 * The lists of an object a dock adds to, by key, read from the documents of the object: the lists of
 * its field type for a field, else those of its type. A foreign field dock may name no field type:
 * then every list a field type has counts.
 */
function objectListsOf(group: ReadonlyArray<IPlaced>): Readonly<Record<string, ConfigurationListKind>> {
    const type = schemaTypeOf(group[0].document);
    if (type !== 'field') {
        return dockListsOf(type, undefined);
    }
    const fieldType = group.map((entry) => entry.document.fieldType).find((value) => value !== undefined && value !== null);
    return fieldType === undefined ? fieldListsOfAnyType() : dockListsOf(type, String(fieldType));
}

/**
 * Entries of one object that one unit delivers and another unit replaces: a keyed item with
 * another value, a placement with the same stable id, or one that shows the same object. The
 * writer merges the lists of every unit into the object one after the other (mergeConfigurationList),
 * so the last one wins and the other is lost, on every run. The check asks that merge itself: the
 * lists of all units of the object merged in package order, and merged once more with the list of
 * one unit, change nothing, unless another unit replaced one of its entries. One line per object
 * and list, naming the unit that loses and the one that replaces. A list two units cannot merge at
 * all (a dock into a body of another variant) is left to the validation of the dock.
 */
function replacedEntries(placed: ReadonlyArray<IPlaced>, names: UnitNames): Array<string> {
    const lines: Array<string> = [];
    const byObject = _.groupBy(placed.filter((entry) => typeof entry.document._hid === 'string'), (entry) => objectKeyOf(entry.document));
    for (const group of Object.values(byObject)) {
        if (_.uniqBy(group, (entry) => unitKey(entry.unit)).length < 2) {
            continue;
        }
        for (const [key, kind] of Object.entries(objectListsOf(group))) {
            const giving = group.filter((entry) => isConfigurationListShaped(kind, entry.document[key]));
            if (_.uniqBy(giving, (entry) => unitKey(entry.unit)).length < 2) {
                continue;
            }
            const merge = (lists: ReadonlyArray<IPlaced>): unknown => lists.reduce<unknown>((merged, entry) => mergeConfigurationList(kind, merged, entry.document[key], 'dock'), undefined);
            const loses = (first: IPlaced, after: ReadonlyArray<IPlaced>): boolean => {
                const merged = merge([first, ...after]);
                return !_.isEqual(mergeConfigurationList(kind, merged, first.document[key], 'dock'), merged);
            };
            try {
                const all = merge(giving);
                const lost = giving.find((entry) => !_.isEqual(mergeConfigurationList(kind, all, entry.document[key], 'dock'), all));
                if (!lost) {
                    continue;
                }
                const replacer = giving.find((entry) => unitKey(entry.unit) !== unitKey(lost.unit) && loses(lost, [entry]));
                const by = replacer ? names.unit(replacer.unit) : 'another unit';
                lines.push(
                    `${describe(lost.document)}: ${names.unit(lost.unit)} adds an entry of ${key} that ${by} replaces (${escaped(lost.document._hid)}) — `
                    + 'each unit adds entries of its own',
                );
            } catch {
                // Two lists that do not merge: the validation of the dock names it.
            }
        }
    }
    return lines;
}

/**
 * The entry of every document a run delivers, in the order of `selected`. The roles come from the
 * whole package, because a selection can leave out the owner of an object a selected unit docks
 * into (a reapply leaves out a feature that is only already there). Asked of the selection alone,
 * such a dock would be the only document of its hid, so its owner.
 *
 * A selected document is found in the whole package as the same object, else by its hid in its
 * unit (a merged translation is a new object), else the model of the selection answers, without a
 * position in the whole package. A copy of a document in its own unit (a dock into its own unit)
 * is taken as an owner, and the validation names it delivered twice.
 * The validation, the groups and the review all ask this, so they agree on the roles.
 *
 * @param whole        the whole package `selected` is taken from; the selection itself when left out
 * @param wholeEntries the entries of `whole`, when the caller has them already
 */
export function selectionEntriesOf(
    selected: ReadonlyArray<DeliveredDocument>,
    ownBundle: string,
    whole: ReadonlyArray<DeliveredDocument> = selected,
    wholeEntries: ReadonlyArray<IDeliveryUnitEntry> = deliveryUnitsOf(whole, ownBundle).entries,
): Array<ISelectedEntry> {
    const inPackage = ({ index, ...entry }: IDeliveryUnitEntry): ISelectedEntry => ({ ...entry, packageIndex: index });
    let found: ReadonlyArray<ISelectedEntry> = wholeEntries.map(inPackage);
    if (whole !== selected) {
        const byDocument = new Map<DeliveredDocument, IDeliveryUnitEntry>();
        whole.forEach((document, index) => byDocument.set(document, wholeEntries[index]));
        const own = deliveryUnitsOf(selected, ownBundle).entries;
        found = selected.map((document, index) => {
            const entry = byDocument.get(document)
                ?? wholeEntries.find((candidate) => whole[candidate.index]._hid === document._hid && unitKey(candidate.unit) === unitKey(own[index].unit));
            if (entry) {
                return inPackage(entry);
            }
            const { index: _inSelection, ...ofSelection } = own[index];
            return ofSelection;
        });
    }
    return found.map((entry) => {
        const strayCopy = entry.role === 'dock' && entry.object !== 'foreign' && unitKey(entry.object) === unitKey(entry.unit);
        return strayCopy ? { ...entry, role: 'owner' } : entry;
    });
}
