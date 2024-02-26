import { IValues } from "../../app/IApp";

export default interface IPersona extends IValues {
    type: "persona";
    bundle: string;
    name: string;
    label: string;
    tooltip?: string;
    icon: string;
    color: string;
    primaryMenu: string;
}