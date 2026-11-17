import type { ISchema } from "./ISchema.js";
import type { ExpressionType } from "herp-expressions";
import type { IFieldMultiple } from "./fields/IFieldMultiple.js";
import type { IFormFieldState, IFormState } from "./IForm.js";
import type { FieldPath, HerpId, IValues } from "./general.js";

/**
 * @file Field contracts shared by the core and its clients: a field's definition and options, its
 * widgets and their props, the field types that name another record, and the presentation
 * vocabulary of a field (framing modes, label placements and the one system default label placement).
 */

/**
 * The field types whose value names another record by its hid: the references and the asset slot.
 * Populate follows only these; a hid-shaped string in any other field is data.
 */
/**
 * The record meta system fields every content record carries (created / updated, date and user):
 * hid, value key and label. The api builds their field definitions from it; the web reads the
 * values and the (translated) labels from it, e.g. the `recordInfo` layout element.
 */
export const RECORD_META_FIELDS = {
    createdBy: { _hid: "Field__reference.6075957b7867c07d94d7c841", name: "createdBy", label: "Created by" },
    createdAt: { _hid: "Field__date.6075958f7f15687dd627c75e", name: "createdAt", label: "Created at" },
    updatedBy: { _hid: "Field__reference.607599f7fab2fd835017bd59", name: "updatedBy", label: "Updated by" },
    updatedAt: { _hid: "Field__date.60759a42b274fe83b67b6671", name: "updatedAt", label: "Updated at" },
} as const;

export const REFERENCE_FIELD_TYPES: ReadonlyArray<string> = ["reference", "referenceMultiple", "referenceBackwards", "asset"];

export interface IFieldExpressions {
    mode: 'store' | 'resolve';
    allowed: ExpressionType[];
}

export interface IFieldWidget<C extends IValues = IValues> extends IValues {
    _hid: HerpId;
    widgetType: string;
    type: "fieldWidget";
    bundle: string;
    name: string;
    description?: string;
    label: string;
    configuration: C;
    forField?: string;
}

export interface IField<Options = IFieldOptions> extends IValues {
    type: "field";
    fieldType: string;
    bundle: string;
    name: string;
    label: string;
    optional?: boolean;
    description?: string;
    protected?: boolean;
    defaultValue?: unknown;
    forbidden?: boolean;
    /**
     * The value is a credential: a password hash, an api-key secret, a refresh-token hash. The core
     * never hands it out, neither on a read nor on the content bus nor in a version diff. Unlike
     * `forbidden`, it does not keep the core from setting the value: a serial still generates it, a
     * password still hashes it.
     */
    sensitive?: boolean;
    options?: Options;
    defaultInputWidget?: IFieldWidget;
    defaultDisplayWidget?: IFieldWidget;
    unique?: boolean;
    /**
     * Ask the storage adapter for an index on this field — for keys that are
     * looked up by exact value (sync keys, codes, references). `unique` implies
     * an index of its own (a partial unique index: only documents carrying the
     * field take part, so optional unique fields do not collide on "missing").
     */
    index?: boolean;
    expressions?: IFieldExpressions;
}

// Plain value map, NOT IValues: field options are inline literals and must
// not require a _hid.
export interface IFieldOptions {
    [key: string]: unknown;
    prefix?: string;
    suffix?: string;
    disabled?: boolean;
}

export interface IFieldsInputWidgetProps<Value, Field extends IField = IField, Widget extends IValues = IValues, Overrides = any> extends IFormFieldState {
    classes?: any;
    id: HerpId;
    field: Field;
    multiple?: IFieldMultiple;
    value: Value | null;
    initialValue: Value | null;
    path: FieldPath;
    onChange: (value: Value | null | unknown, path?: FieldPath) => void;
    onBlur: (value: Value | null | unknown, path?: FieldPath) => void;
    onFocus: () => void;
    focusingUsers?: IFormFieldState["focus"];
    editedUsers?: IFormFieldState["edits"];
    widget: Widget;
    formConfiguration: IFormState["formConfiguration"];
    overrides?: Overrides;
    updating?: boolean;
}

export type DisplayLabelMode = "disable" | "above" | "aboveHide" | "inline" | "inlineHide";

/** Every field-design (framing) mode, in the order the designers list them. */
export const FIELD_DESIGN_MODES = ["none", "box", "boxWhenLabeled"] as const;

/** How a field's value is framed, independent of the widget. Framing only: where the
 *  label sits is a separate axis ({@link LabelPlacement}). `'box'` always wraps the
 *  value in a filled box, `'none'` never, `'boxWhenLabeled'` only when a label is
 *  shown. Key facts are no framing mode: a `strip` wrapper presents the fields inside it
 *  (Johannes, 2026-11-12). Set per view/display/form (`defaultFieldDesign`),
 *  overridable per layout slot and per placement (`fieldDesign`); unset resolves to
 *  `'boxWhenLabeled'`. */
export type FieldDesignMode = (typeof FIELD_DESIGN_MODES)[number];

/** Every label placement, in the order the designers list them. */
export const LABEL_PLACEMENTS = ["top", "left"] as const;

/** Where a field's label sits relative to its value: above it (`'top'`) or in a
 *  label column to its left (`'left'`). Independent of {@link FieldDesignMode}. */
export type LabelPlacement = (typeof LABEL_PLACEMENTS)[number];

/** A widget type's label-placement default: a concrete placement, or `'inherit'`
 *  to take the container's proposal. */
export type WidgetLabelPlacement = LabelPlacement | "inherit";

/** THE one system default for label placement (S4), used when neither the
 *  instance, the widget type nor any container proposes a placement. Defined here
 *  and nowhere else; the web and the api import it. */
export const DEFAULT_LABEL_PLACEMENT: LabelPlacement = "top";

export interface IFieldsDisplayDefaultConfiguration extends IValues {
    /** Cascading default for every widget in this display. A widget's own
     *  `configuration.displayLabel` (if set) overrides this. */
    displayLabel?: DisplayLabelMode;
    /** The per-placement field-design (box) override only. Container and host
     *  values (slot `fieldDesign`, view/display/form `defaultFieldDesign`) travel
     *  through the field presentation cascade (`useFieldPresentation().fieldDesign`,
     *  opened by the host `FieldPresentationBoundary`), not through this config.
     *  Unset resolves to the nearest presentation value, then `'boxWhenLabeled'`. */
    fieldDesign?: FieldDesignMode;
    hideItemLabels?: boolean;
}

export interface IFieldsDisplayWidgetProps<Value, Field extends IField = IField, Widget extends IValues = IValues, Display extends IFieldsDisplayDefaultConfiguration = IFieldsDisplayDefaultConfiguration> {
    widget?: Widget;
    display: Display;
    classes?: any;
    value: Value;
    field: Field;
}

export type FieldDisplayVariant = "default" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "body1" | "subtitle1" | "subtitle2" | "caption" | "overline";

export interface IFieldTypeInformation {
    fieldType: string;
    label: string;
    description: string;
    schema: ISchema;
}