import { IValues } from "./general";

export interface IBundle extends IValues {
    type: "bundle";
    name: string;
    label: string;
    description?: string;
    icon?: string;
}