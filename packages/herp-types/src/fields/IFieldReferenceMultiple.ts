import type { FieldPath } from "../general.js";
import type { IField } from "../IFields.js";

export interface IFieldReferenceMultiple extends IField {
    fieldType: "referenceMultiple";
    defaultValue?: string;
    references: Array<{
        type: string;
        path?: FieldPath;
    }>;
}
