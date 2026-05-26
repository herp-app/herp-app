import type { HerpId, IEntity, ISchema, IValues } from "./types.js";
import type { LayoutField } from "./ILayout.js";

export interface IDisplay extends IValues {
    _hid: HerpId;
    type: "display";
    bundle: string;
    name: string;
    label: string;
    description?: string;
    entity: IEntity;
    layouts?: LayoutField;
}

export interface IDisplayState {
    layouts?: LayoutField;
    schema: ISchema;
    values: IValues;
}