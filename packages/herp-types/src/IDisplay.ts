import type { HerpId, IEntity, ISchema, IValues } from "./types.js";
import type { LayoutField } from "./ILayout.js";
import type { IMenu } from "./IMenu.js";
import type { FieldDesignMode, LabelPlacement } from "./IFields.js";

/**
 * @file Shared display contracts: the display configuration document (entity, layouts, header
 * actions, host-level presentation defaults) and the display state the web renders from.
 */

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
     *  touching each widget. A slot's or placement's `fieldDesign` overrides it;
     *  unset resolves to `'boxWhenLabeled'` (provided to the fields through the
     *  field presentation cascade, read with `useFieldPresentation().fieldDesign`). */
    defaultFieldDesign?: FieldDesignMode;
    /** Display-level default label placement. A slot's or placement's
     *  `labelPlacement` and a widget instance/type setting win; unset falls back
     *  to `DEFAULT_LABEL_PLACEMENT`. */
    defaultLabelPlacement?: LabelPlacement;
    /** Opt-in: hide fields without a value in read mode; the person can show them
     *  again with the page's "Show empty fields" toggle. Absent = false. */
    hideEmptyFields?: boolean;
    entity: IEntity;
    layouts?: LayoutField;
    /** Custom navigation actions shown in the section header (references to
     *  Menu documents, populated by the display resolver). */
    actions?: Array<IMenu>;
    /** Extra context keys this display declares, bundled under the `hostContext`
     *  data context. Each entry is a field definition; the picker offers them
     *  and the runtime resolves them (absent ⇒ undefined). Filled by
     *  workflows/apps. */
    contextSchema?: ISchema;
}

export interface IDisplayState {
    layouts?: LayoutField;
    schema: ISchema;
    values: IValues;
}