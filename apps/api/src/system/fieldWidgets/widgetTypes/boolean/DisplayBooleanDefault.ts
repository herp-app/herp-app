import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * @file The default display of a boolean field: a text, an icon and a colour for true and for false.
 * The colours are checked as colours (`format: "color"`), so only a herp-ui colour, a semantic name
 * or `#rrggbb` is stored.
 */

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
// System FieldWidget instances backing the icon / color picker UIs (see
// SystemConfigurationService). Referenced so the true/false icon and
// color settings render with their proper pickers.
const ICON_INPUT_WIDGET = "FieldWidget.67ce1a01b3f4e7a1c0d5e020";
const COLOR_INPUT_WIDGET = "FieldWidget.67ce1a01b3f4e7a1c0d5e040";

/**
 * Boolean display widget. A boolean has no text content, so it carries no
 * wrapping typography variant. Instead each state (true / false) can be
 * given an optional text, an optional icon and an optional color. The
 * runtime (FieldBooleanDefault) renders icon + text inline when both are
 * set, just one when only one is set, and a generic fallback icon when
 * neither is set; the color tints the indicator only when present.
 */
const DisplayBooleanDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6283ac55c90b46975df3c679",
    type: "fieldWidgetType",
    bundle: SYSTEM_BUNDLE,
    widgetType: "display",
    forFieldsOf: "Field__boolean",
    name: "booleanDefaultDisplay",
    label: "Boolean Default Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        trueString: {
            type: "field",
            bundle: SYSTEM_BUNDLE,
            fieldType: "string",
            name: "trueString",
            label: "Text for true",
            optional: true,
        },
        trueIcon: {
            type: "field",
            bundle: SYSTEM_BUNDLE,
            fieldType: "string",
            name: "trueIcon",
            label: "Icon for true",
            optional: true,
            defaultInputWidget: ICON_INPUT_WIDGET,
        },
        trueColor: {
            type: "field",
            bundle: SYSTEM_BUNDLE,
            fieldType: "string",
            name: "trueColor",
            label: "Color for true",
            optional: true,
            options: { format: "color" },
            defaultInputWidget: COLOR_INPUT_WIDGET,
        },
        falseString: {
            type: "field",
            bundle: SYSTEM_BUNDLE,
            fieldType: "string",
            name: "falseString",
            label: "Text for false",
            optional: true,
        },
        falseIcon: {
            type: "field",
            bundle: SYSTEM_BUNDLE,
            fieldType: "string",
            name: "falseIcon",
            label: "Icon for false",
            optional: true,
            defaultInputWidget: ICON_INPUT_WIDGET,
        },
        falseColor: {
            type: "field",
            bundle: SYSTEM_BUNDLE,
            fieldType: "string",
            name: "falseColor",
            label: "Color for false",
            optional: true,
            options: { format: "color" },
            defaultInputWidget: COLOR_INPUT_WIDGET,
        },
    },
};

export default DisplayBooleanDefault;
