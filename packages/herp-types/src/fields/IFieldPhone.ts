import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldPhoneOptions extends IFieldOptions {
    /**
     * ISO 3166 region used to interpret national input ("0170…"). Without it
     * only international form (+49…) is accepted.
     */
    defaultRegion?: string;
}

/**
 * A phone number normalized to E.164 on write ("+491701234567"): every input
 * variant of the same number becomes the SAME stored value, so search and
 * duplicate detection work. Display formats per locale; stored values are
 * never rejected on read.
 */
export interface IFieldPhone extends IField<IFieldPhoneOptions> {
    fieldType: "phone";
    defaultValue?: string;
}
