import type { IValues } from "./general.js";

export interface IBundle extends IValues {
    type: "bundle";
    name: string;
    label: string;
    description?: string;
    icon?: string;
}