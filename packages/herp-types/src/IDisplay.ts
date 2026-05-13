import { HerpId, IEntity, ISchema, IValues } from "./types.js";
import { LayoutField, type IWidgetOverride } from "./ILayout.js";

export interface IDisplay extends IValues {
    _hid: HerpId;
    type: "display";
    bundle: string;
    name: string;
    label: string;
    description?: string;
    entity: IEntity;
    layouts?: LayoutField;
    /** Flat per-host-display widget overrides. See `IWidgetOverride` and
     *  `notes/WIDGET_OVERRIDES_MIGRATION.md`. Optional — absent / empty
     *  array means "every field uses its own `defaultDisplayWidget`". */
    widgetOverrides?: Array<IWidgetOverride>;
}

export interface IDisplayState {
    layouts?: LayoutField;
    schema: ISchema;
    values: IValues;
}