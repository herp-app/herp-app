import type { FieldPath } from "../general.js";
import { IField } from "../IFields.js";

export interface IFieldReferenceMultiple extends IField {
    fieldType: "referenceMultiple";
    defaultValue?: string;
    references: Array<{
        type: string;
        path?: FieldPath;
    }>;
}
