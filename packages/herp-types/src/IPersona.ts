import type { IValues } from "./general.js";

export interface IPersona extends IValues {
    type: "persona";
    bundle: string;
    name: string;
    label: string;
    tooltip?: string;
    icon: string;
    color: string;
    primaryMenu: string;
    weight?: number;
}