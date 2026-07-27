import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldReferenceOptions extends IFieldOptions {
    /**
     * Store this key of the referenced BC's values instead of the hid
     * (e.g. `valueKey: "name"` persists `bundle: "his"` while display and
     * selection still resolve through the referenced BC's option list).
     * Unset keeps the default hid storage.
     */
    valueKey?: string;
}


export interface IFieldReference extends IField<IFieldReferenceOptions> {
    fieldType: "reference";
    defaultValue?: string;
    reference: {
        type: string;
        filter?: string;
    }
}
