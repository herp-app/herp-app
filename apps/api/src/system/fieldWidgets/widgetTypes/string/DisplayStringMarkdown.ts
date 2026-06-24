import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayStringMarkdown: IFieldWidgetType = {
    _hid: "FieldWidgetType.61e53e157c62f97ffb5b2401",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__string",
    name: "markdownRenderer",
    label: "Markdown",
   description: "Renders Markdown text in html elements.",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        variant: widgetPreset.displayVariant,
    },
};
export default DisplayStringMarkdown;