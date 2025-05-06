import { IValues } from "./general";

export interface IPersona extends IValues {
    type: "persona";
    bundle: string;
    name: string;
    label: string;
    tooltip?: string;
    icon: string;
    color: string;
    primaryMenu: string;
}