import { HerpId, IValues } from "../../../app/IApp";


export interface IBundle extends IValues {
    _hid: HerpId;
    type: "bundle";
    name: string;
    label: string;
    description?: string;
    icon?: string;
}
