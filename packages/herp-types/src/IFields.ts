import type { ISchema } from "./ISchema.js";
import type { ExpressionType } from "herp-expressions";
import type { IFieldMultiple } from "./fields/IFieldMultiple.js";
import type { IFormFieldState, IFormState } from "./IForm.js";
import type { FieldPath, HerpId, IValues } from "./general.js";

/**
 * @file Field contracts shared by the core and its clients: a field's definition and options, its
 * widgets and their props, and the field types that name another record.
 */

/**
 * The field types whose value names another record by its hid: the references and the asset slot.
 * Populate follows only these; a hid-shaped string in any other field is data.
 */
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

/** How a field's value is framed, independent of the widget. `'box'` always
 *  wraps it in a filled box, `'none'` never, `'boxWhenLabeled'` only when a
 *  label is shown. Set per view/display (`defaultFieldDesign`), overridable per
 *  layout slot (`fieldDesign`); unset resolves to `'boxWhenLabeled'`. */
export type FieldDesignMode = "none" | "box" | "boxWhenLabeled";

export interface IFieldsDisplayDefaultConfiguration extends IValues {
    /** Cascading default for every widget in this display. A widget's own
     *  `configuration.displayLabel` (if set) overrides this. */
    displayLabel?: DisplayLabelMode;
    /** Effective field-design (box) mode for the fields rendered with this
     *  config — carried from the view/display `defaultFieldDesign` and any
     *  per-slot `fieldDesign` override (resolved in the renderer). Unset
     *  resolves to `'boxWhenLabeled'`. */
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