import { CORE_ON_OWN_FEATURE, coreBuildsOnOwnFeature, describe, escaped, notRequiredTail, schemaTypeOf } from './deliveryMessages.js';
import {
    deliveryUnitsOf, ownedBundlesOf, unitKey, type DeliveredDocument, type IDeliveryUnit, type IDeliveryUnitEntry, type UnitNames,
} from './deliveryUnits.js';
import { PLACING_KEYS, hidReferencesOf } from './hidReferences.js';
import type { IUnitIndex } from './unitIndex.js';
import { FEATURE_TYPE } from 'herp-types';

/**
 * @file The strict reference check of a package. Every document of the whole package but a
 * translation, whatever a run selects, may point at and dock into only what its unit may reach
 * (allowedUnitsOf): the unit itself, the core of its bundle, and what they require, transitively. A
 * reference is every hid-shaped value but those that place the document (its `bundle`, `feature`
 * and `requires`, hidReferences.PLACING_KEYS). The target of a dock is the object it docks into.
 * The unit of a target comes from the index hid → unit of the run. One line per document and target
 * unit:
 * - the core points at or docks into a feature of its own bundle. The core never builds on a
 *   feature of its bundle, whatever it requires;
 * - any other unit outside what the unit may reach, with the entry to add to its requires.
 * A system object and a hid nobody holds give no line: the validation names an unknown reference
 * when a run selects it. The core docking into a feature of its bundle keeps the one line of the
 * unit model (deliveryUnits.ts) and gets none here.
 *
 * Also the rule when a plan reads the instance at all (needsTheInstance, pointsOutside): only for a
 * package that has a feature yml, a `requires` that is not empty, a dock into a bundle it does not
 * own, or a reference to a hid that is neither its own nor a system object. The record of the app
 * the package belongs to counts as its own. The targets of its migrations do not decide it: their
 * check finds their units without the plan (applyAppMigrations). Pure.
 */

export interface IStrictReferencesInput {
    /** The whole package, whatever a run selects. */
    whole: ReadonlyArray<DeliveredDocument>;
    /** The bundle hid of the app's manifest. */
    ownBundle: string;
    /** The unit model of the whole package, when the caller has it already. */
    entries?: ReadonlyArray<IDeliveryUnitEntry>;
    /** The names of the units, with those of the tree and of the other packages of the run. */
    names: UnitNames;
    /** The unit of every hid the run knows. */
    index: IUnitIndex;
    /** The units a unit may point at or dock into, each as unitKey (requirementGraph.allowedUnitsOf). */
    allowedUnitsOf(unit: IDeliveryUnit): ReadonlySet<string>;
}

/** What one document reaches in one unit. */
interface ITarget {
    unit: IDeliveryUnit;
    /** The hids it reaches there: the object it docks into first. */
    hids: Array<string>;
    /** Whether it docks into an object of the unit. */
    docks: boolean;
}

/** The units a document reaches, in the order it reaches them: the object it docks into first. */
function targetsOf(document: DeliveredDocument, entry: IDeliveryUnitEntry, index: IUnitIndex): Array<ITarget> {
    const targets = new Map<string, ITarget>();
    const add = (hid: string, unit: IDeliveryUnit | 'system' | undefined, docks: boolean): void => {
        if (unit === undefined || unit === 'system') {
            return;
        }
        const target = targets.get(unitKey(unit)) ?? { unit, hids: [], docks: false };
        if (!target.hids.includes(hid)) {
            target.hids.push(hid);
        }
        target.docks = target.docks || docks;
        targets.set(unitKey(unit), target);
    };
    if (entry.role === 'dock' && typeof document._hid === 'string') {
        add(document._hid, entry.object === 'foreign' ? index.unitOf(document._hid) : entry.object, true);
    }
    for (const hid of hidReferencesOf(document, PLACING_KEYS)) {
        add(hid, index.unitOf(hid), false);
    }
    return [...targets.values()];
}

/**
 * The feature of its own bundle a dock of the core docks into, as unitKey: the unit model names that
 * dock already (deliveryUnits.ts), so it gets no second line. Undefined for any other document.
 */
function ownFeatureTheCoreDocksInto(entry: IDeliveryUnitEntry): string | undefined {
    if (entry.role !== 'dock' || entry.object === 'foreign' || entry.unit.feature !== undefined || entry.object.feature === undefined) {
        return undefined;
    }
    return unitKey(entry.object);
}

/**
 * The lines of the strict rule for a whole package, by the rule of the file header, in package
 * order and per document in the order it reaches its target units.
 */
export function strictReferenceProblems(input: IStrictReferencesInput): Array<string> {
    const { whole, names, index } = input;
    const entries = input.entries ?? deliveryUnitsOf(whole, input.ownBundle).entries;
    const allowed = new Map<string, ReadonlySet<string>>();
    const allowedOf = (unit: IDeliveryUnit): ReadonlySet<string> => {
        const key = unitKey(unit);
        const known = allowed.get(key) ?? input.allowedUnitsOf(unit);
        allowed.set(key, known);
        return known;
    };

    const lines: Array<string> = [];
    for (const entry of entries) {
        const document = whole[entry.index];
        if (document === undefined || schemaTypeOf(document) === 'translation') {
            continue;
        }
        const unit = entry.unit;
        const skipped = ownFeatureTheCoreDocksInto(entry);
        for (const target of targetsOf(document, entry, index)) {
            const key = unitKey(target.unit);
            if (key === skipped) {
                continue;
            }
            const reaches = `${describe(document)} of ${names.unit(unit)} ${target.docks ? 'docks into' : 'points at'} ${names.unit(target.unit)} (${target.hids.map(escaped).join(', ')})`;
            if (coreBuildsOnOwnFeature(unit, target.unit)) {
                lines.push(`${reaches} — ${CORE_ON_OWN_FEATURE}`);
            } else if (!allowedOf(unit).has(key)) {
                lines.push(`${reaches}, ${notRequiredTail(names.unit(unit), target.unit)}`);
            }
        }
    }
    return lines;
}

/** Every `_hid` of a package at any depth: what the package holds itself. */
function packageHidsOf(whole: ReadonlyArray<DeliveredDocument>): Set<string> {
    const hids = new Set<string>();
    const collect = (value: unknown): void => {
        if (Array.isArray(value)) {
            value.forEach(collect);
        } else if (value && typeof value === 'object') {
            for (const [key, entry] of Object.entries(value)) {
                if (key === '_hid' && typeof entry === 'string') {
                    hids.add(entry);
                } else {
                    collect(entry);
                }
            }
        }
    };
    whole.forEach(collect);
    return hids;
}

/**
 * Whether a package reaches beyond itself: a dock into a bundle it does not own, or a reference to a
 * hid that is neither one of its own (at any depth) nor a system object. The bundles it owns count as
 * its own, the bundle of its manifest also without its bundle yml, and so does the record of its app.
 *
 * @param isSystem whether a hid is a system object, as the core knows it without reading the instance
 * @param app      the hid of the app the package belongs to, when it is known
 */
export function pointsOutside(whole: ReadonlyArray<DeliveredDocument>, ownBundle: string, isSystem: (hid: string) => boolean, app?: string): boolean {
    const owned = ownedBundlesOf(whole, ownBundle);
    const own = packageHidsOf(whole);
    if (app !== undefined) {
        own.add(app);
    }
    return whole.some((document) => {
        if (document.type !== 'bundle' && document.bundle !== undefined && document.bundle !== null && document.bundle !== '' && !owned.has(String(document.bundle))) {
            return true;
        }
        return [...hidReferencesOf(document, PLACING_KEYS)].some((hid) => !own.has(hid) && !owned.has(hid) && !isSystem(hid));
    });
}

/**
 * Whether the plan of a package reads the instance: when the package has a feature yml, a
 * `requires` that is not empty, or reaches beyond itself (pointsOutside, with `app` the hid of the
 * app it belongs to). Any other package points only at itself, its app and system objects, so the
 * instance decides nothing about it.
 */
export function needsTheInstance(whole: ReadonlyArray<DeliveredDocument>, ownBundle: string, isSystem: (hid: string) => boolean, app?: string): boolean {
    const declares = (document: DeliveredDocument): boolean => (document.type === 'bundle' || document.type === FEATURE_TYPE)
        && Array.isArray(document.requires) && document.requires.length > 0;
    return whole.some((document) => document.type === FEATURE_TYPE || declares(document)) || pointsOutside(whole, ownBundle, isSystem, app);
}
