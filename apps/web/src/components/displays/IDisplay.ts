import { HerpId, IValues } from "../../app/IApp";
import { ISchema } from "../fields/ISchema";
import { IEntity } from "../forms/IForm";
import { LayoutField } from "../layout/ILayout";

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