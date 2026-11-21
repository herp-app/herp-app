import type { ISchema } from "../../schemas/ISchema.js";
import type { IFieldEnumeration } from "../../fields/fields/FieldEnumeration.js";
import type { IFieldWidgetType } from "../FieldWidgetType.js";
import widgetPreset from "./widgetPresets.js";

/**
 * @file The options every app-provided widget type shares with the core widgets (label, frame,
 * label placement), merged into the type's configuration schema at read time.
 */

/** The frame override a widget instance may set; the type's `frame` (or the field type) is the default. */
const framePreset: IFieldEnumeration = {
    type: "field",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    fieldType: "enumeration",
    name: "frame",
    label: "Frame",
    description: "How the field is framed: a card with label and description, or a fieldset (the label above the widget, no visible frame). Unset: the widget type's default.",
    optional: true,
    items: { card: "Card", fieldset: "Fieldset" },
};

/**
 * The options every app-provided widget type shares with the core widgets: `hideLabel` and
 * `frame` for input widgets (the web draws the frame around the widget), `displayLabel` for
 * display widgets (the web labels the value), and `labelPlacement` for both. They are merged into the type's configuration
 * schema when it is read — for the designer and for validating an instance — never into the
 * stored document, so the yml an app ships stays as authored. A schema that names one of them
 * keeps its own definition. Fresh copies, so a schema build never stamps the shared presets.
 */
export function withSharedOptions(widgetType: IFieldWidgetType["widgetType"], schema: ISchema | undefined): ISchema {
    const shared: ISchema = widgetType === "display"
        ? { displayLabel: { ...widgetPreset.displayLabel }, labelPlacement: { ...widgetPreset.labelPlacement } }
        : { hideLabel: { ...widgetPreset.hideLabel }, frame: { ...framePreset }, labelPlacement: { ...widgetPreset.labelPlacement } };
    return { ...shared, ...(schema ?? {}) };
}
