import type { HerpId, IEntity, ISchema, IValues } from "./types.js";
import type { LayoutField } from "./ILayout.js";
import type { IMenu } from "./IMenu.js";
import type { FieldDesignMode } from "./IFields.js";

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
    /** Display-level default field-design (box) mode for every field rendered
     *  through this display — flip the framing for the whole display without
     *  touching each widget. A per-slot `fieldDesign` overrides it; unset
     *  resolves to `'boxWhenLabeled'` (see `resolveFieldDesign`). */
    defaultFieldDesign?: FieldDesignMode;
    entity: IEntity;
    layouts?: LayoutField;
    /** Custom navigation actions shown in the section header (references to
     *  Menu documents, populated by the display resolver). */
    actions?: Array<IMenu>;
    /** Extra context keys this display declares, bundled under the `hostContext`
     *  data context. Each entry is a field definition; the picker offers them
     *  and the runtime resolves them (absent ⇒ undefined). Filled by
     *  workflows/services. */
    contextSchema?: ISchema;
}

export interface IDisplayState {
    layouts?: LayoutField;
    schema: ISchema;
    values: IValues;
}