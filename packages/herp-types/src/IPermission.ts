import type { FieldPosition, IValues } from "./general.js";

export interface IPermission extends IValues {
    label: string;
    type: "allow" | "disallow";
    schema: string;
    fields?: Array<FieldPosition>;
    filter?: string;
    actions: Array<string>;
}