import { HerpId, IEntity, ISchema, IValues } from "./types.js";
import { Layout2Field } from "./ILayout2.js";

export interface IDisplay extends IValues {
    _hid: HerpId;
    type: "display";
    bundle: string;
    name: string;
    label: string;
    description?: string;
    entity: IEntity;
    layouts2?: Layout2Field;
}

export interface IDisplayState {
    layouts2?: Layout2Field;
    schema: ISchema;
    values: IValues;
}