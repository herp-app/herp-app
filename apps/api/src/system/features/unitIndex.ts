import { deliveryUnitsOf, unitFeatureOf, type DeliveredDocument, type IDeliveryUnit, type IDeliveryUnitEntry } from './deliveryUnits.js';
import { schemaTypeOf } from './deliveryMessages.js';

/**
 * @file The index hid → unit of a delivery run: which unit an object belongs to. The owners of the
 * package of the run answer first, then the owners of the packages of other apps the run switches
 * on, then the live documents of the tree. In a package, a bundle yml belongs to its core, a
 * feature yml to itself and any other owner to the unit the unit model gives it. In the tree, a
 * document belongs to its bundle (a bundle yml to itself) and to the feature its key `feature`
 * names. A dock never says which unit its object belongs to, and neither does a translation. A
 * system object, and any document of a system bundle, is 'system'. A hid nobody holds has no unit.
 * Pure: the caller hands in the packages, the tree and the test of a system hid, which the index
 * asks once per hid.
 */

/** The unit of a hid: a unit, 'system' for a system object, undefined when nobody holds it. */
export type UnitOfHid = IDeliveryUnit | 'system' | undefined;

/** A package whose owners the index reads. */
export interface IUnitIndexPackage {
    configurations: ReadonlyArray<DeliveredDocument>;
    /** The bundle hid of the manifest of its app. */
    ownBundle: string;
    /** Its unit model, when the caller has it already. */
    entries?: ReadonlyArray<IDeliveryUnitEntry>;
}

export interface IUnitIndexInput {
    /** The package of the run first, then the packages (or the selections) of the other apps it switches on. */
    packages: ReadonlyArray<IUnitIndexPackage>;
    /** The live documents of the tree. A document marked deleted is left out. */
    documents: ReadonlyArray<Readonly<Record<string, unknown>>>;
    /** Whether a hid is a system object: a system configuration, a registered widget type of a system bundle, a system bundle. */
    isSystem(hid: string): boolean;
}

/** Which unit an object belongs to. */
export interface IUnitIndex {
    unitOf(hid: string): UnitOfHid;
}

/** Whether a document is a translation: it belongs to the unit that delivers it, but no object of it is a target. */
function isTranslation(document: Readonly<Record<string, unknown>>): boolean {
    return schemaTypeOf(document) === 'translation';
}

/** The index hid → unit over the packages of a run and the tree, by the rule of the file header. */
export function unitIndexOf(input: IUnitIndexInput): IUnitIndex {
    const units = new Map<string, Exclude<UnitOfHid, undefined>>();
    // The test reads the lists of the system: it is asked once per hid.
    const system = new Map<string, boolean>();
    const isSystem = (hid: string): boolean => {
        const known = system.get(hid) ?? input.isSystem(hid);
        system.set(hid, known);
        return known;
    };
    const take = (hid: string, unit: IDeliveryUnit): void => {
        if (!units.has(hid)) {
            units.set(hid, isSystem(unit.bundle) ? 'system' : unit);
        }
    };

    for (const { configurations, ownBundle, entries } of input.packages) {
        for (const entry of entries ?? deliveryUnitsOf(configurations, ownBundle).entries) {
            const document = configurations[entry.index];
            if (entry.role === 'owner' && typeof document?._hid === 'string' && !isTranslation(document)) {
                take(document._hid, entry.unit);
            }
        }
    }
    for (const document of input.documents) {
        if (typeof document._hid !== 'string' || document.deleted === true || isTranslation(document)) {
            continue;
        }
        const bundle = document.type === 'bundle' ? document._hid : document.bundle;
        if (typeof bundle !== 'string' || bundle === '') {
            continue;
        }
        const feature = unitFeatureOf(document);
        take(document._hid, feature === undefined ? { bundle } : { bundle, feature });
    }

    return {
        unitOf: (hid) => (isSystem(hid) ? 'system' : units.get(hid)),
    };
}
