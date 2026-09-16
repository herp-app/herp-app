import type { ComponentType } from "react";
import type {
    IField,
    IFieldWidget,
    IFieldsDisplayWidgetProps,
    IFieldsInputWidgetProps,
    IValues,
} from "herp-types";

export type {
    FieldPath,
    IField,
    IFieldWidget,
    IFieldWidgetTypeRecord,
    IFieldWidgetTypeResolvedSource,
    IFieldWidgetTypeSource,
    IFieldsDisplayDefaultConfiguration,
    IFieldsDisplayWidgetProps,
    IFieldsInputWidgetProps,
    IFormFieldState,
    IFormState,
    ISchema,
    IValues,
} from "herp-types";

/** The settings of a widget instance, as authored in the designer from the type's `configurationSchema`. */
export type WidgetConfiguration = object;

/** Props of an input widget: the value, the field, the widget instance with its configuration. */
export type InputWidgetProps<Value = unknown, Configuration extends WidgetConfiguration = Record<string, unknown>> =
    IFieldsInputWidgetProps<Value, IField, IFieldWidget<Configuration & IValues>>;

/** Props of a display widget. */
export type DisplayWidgetProps<Value = unknown, Configuration extends WidgetConfiguration = Record<string, unknown>> =
    IFieldsDisplayWidgetProps<Value, IField, IFieldWidget<Configuration & IValues>>;

export type InputWidgetComponent<Value = unknown, Configuration extends WidgetConfiguration = Record<string, unknown>> =
    ComponentType<InputWidgetProps<Value, Configuration>>;

export type DisplayWidgetComponent<Value = unknown, Configuration extends WidgetConfiguration = Record<string, unknown>> =
    ComponentType<DisplayWidgetProps<Value, Configuration>>;

/**
 * What a widget bundle exports. The host takes the component from the export the widget type
 * names (`default` unless configured otherwise) and reads the optional flags next to it.
 */
export interface WidgetModule<P = never> {
    default?: ComponentType<P>;
    /** The `HERP_WIDGET_API_VERSION` the bundle was built against. */
    widgetApiVersion?: string;
    [namedExport: string]: ComponentType<P> | string | boolean | undefined;
}
