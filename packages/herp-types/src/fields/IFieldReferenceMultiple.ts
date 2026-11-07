import type { FieldPath } from "../general.js";
import type { IField } from "../IFields.js";
import { parseContentType } from "../hid/contentType.js";

/**
 * @file The definition of a `referenceMultiple` field: one reference whose target may be a record
 * of one of several types. Without `references` (unset or empty) it accepts a record of any content
 * entity (`Content__<bundle>__<entity>`); listing types narrows it to exactly those.
 * `referenceMultipleAccepts` is that rule, shared by the api (validation, usages) and the web.
 */

export interface IFieldReferenceMultiple extends IField {
    fieldType: "referenceMultiple";
    defaultValue?: string;
    /** The types a value may reference. Unset or empty: any content entity. */
    references?: Array<{
        type: string;
        path?: FieldPath;
    }>;
}

/** Whether a `referenceMultiple` with these `references` names no type, so any content entity is allowed. */
export function referenceMultipleAcceptsAnyContent(references: IFieldReferenceMultiple["references"]): boolean {
    return !references || references.length === 0;
}

/**
 * Whether a `referenceMultiple` with these `references` may hold a record of `type` (a hid type,
 * e.g. `Content__crm__customers`): one of the listed types, or any content entity when none is listed.
 */
export function referenceMultipleAccepts(references: IFieldReferenceMultiple["references"], type: string): boolean {
    if (referenceMultipleAcceptsAnyContent(references)) {
        return parseContentType(type) !== undefined;
    }
    return (references ?? []).some((reference) => reference.type === type);
}
