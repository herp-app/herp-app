import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const InputBlockDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6283aaf50e0a1e993854a6ce",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__block",
    name: "inputBlockDefault",
    label: "Blocks Selection",
    description: "Select a block with conditional fields",
    configurationSchema: {
        // Per-variant input-widget override (mirrors DisplayBlockContent).
        variants: widgetPreset.blockVariants,
    },
};

export default InputBlockDefault;