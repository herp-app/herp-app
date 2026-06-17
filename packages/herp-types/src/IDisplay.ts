import type { HerpId, IEntity, ISchema, IValues } from "./types.js";
import type { LayoutField } from "./ILayout.js";
import type { IMenu } from "./IMenu.js";

export interface IDisplay extends IValues {
    _hid: HerpId;
    type: "display";
    bundle: string;
    name: string;
    label: string;
    description?: string;
    /** Optional herp-expression template overriding the rendered section
     *  header title. Resolved against the `contentValues` context. Falls back
     *  to `label` when empty/unset. */
    headerTitle?: string;
    entity: IEntity;
    layouts?: LayoutField;
    /** Custom navigation actions shown in the section header (references to
     *  Menu documents, populated by the display resolver). */
    actions?: Array<IMenu>;
}

export interface IDisplayState {
    layouts?: LayoutField;
    schema: ISchema;
    values: IValues;
}