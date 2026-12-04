import _ from 'lodash';
import type { IDeliveryUnit } from './deliveryUnits.js';

/**
 * @file How the checks of a delivery name a delivered value and a delivered document in a problem
 * line: the unit model of the package (deliveryUnits) and the validation of a delivery
 * (validateAppConfigurations) say them alike. A delivered value is escaped, so a line break in it
 * cannot start another line of the message. The lines of the strict reference check end in
 * the same words for a document and for a migration target: the core building on a feature of its
 * bundle, or the entry to add to the requires of a unit.
 */

/** The end of a line where the core of a bundle builds on a feature of that bundle. */
export const CORE_ON_OWN_FEATURE = 'the core never builds on a feature of its bundle';

/** The entry a unit adds to its requires to build on another unit. */
export function requirementOf(unit: IDeliveryUnit): string {
    return unit.feature === undefined ? `{bundle: ${escaped(unit.bundle)}}` : `{bundle: ${escaped(unit.bundle)}, feature: ${escaped(unit.feature)}}`;
}

/** The end of a line where a unit (as a line names it) reaches a unit it does not require: what to add. */
export function notRequiredTail(unitName: string, target: IDeliveryUnit): string {
    return `which ${unitName} does not require — add ${requirementOf(target)} to its requires`;
}

/** Whether `unit` builds on `target` as the core of a bundle on a feature of that bundle. */
export function coreBuildsOnOwnFeature(unit: IDeliveryUnit, target: IDeliveryUnit): boolean {
    return unit.feature === undefined && target.feature !== undefined && target.bundle === unit.bundle;
}

/**
 * A delivered value shown unquoted in a message: JSON-escaped, so a line break in it cannot start
 * another entry of the message. An ordinary type or hid reads as it is.
 */
export function escaped(value: unknown): string {
    return JSON.stringify(String(value)).slice(1, -1);
}

/** A delivered value in a message, JSON-quoted, so a line break in it cannot start another line. */
export function quoted(value: unknown): string {
    return JSON.stringify(String(value));
}

/**
 * How a document is named in a message (not every type has a `name`): its type escaped, its
 * identifier (name, else language, else hid) JSON-quoted, so `menu "parcels"` for an ordinary one.
 */
export function describe(document: Readonly<Record<string, unknown>>): string {
    const identifier = document.name ?? document.language ?? document._hid;
    return `${escaped(document.type)} ${JSON.stringify(String(identifier))}`;
}

/**
 * The type a delivered document builds as: SchemaService lower-cases the first letter, so an
 * `AppInstance` builds through the schema of `appInstance`.
 */
export function schemaTypeOf(document: Readonly<Record<string, unknown>>): string {
    return _.lowerFirst(String(document.type ?? ''));
}
