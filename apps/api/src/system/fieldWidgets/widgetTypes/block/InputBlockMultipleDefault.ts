import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const InputBlockMultipleDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6322d968b9ecb3ed40275b04",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__block",
    name: "inputBlockMultipleDefault",
    label: "Blocks Selection",
    description: "Select a block with conditional fields",
    multiple: true,
    configurationSchema: {
        hideLabel: widgetPreset.hideLabel,
        columns: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "number",
            name: "columns",
            label: "Block Columns",
            optional: true,
            description: "Sets the number columns where the blocks will be set."
        },
        // Per-variant input-widget override (mirrors DisplayBlockContent).
        variants: widgetPreset.blockVariants,
    }
};

export default InputBlockMultipleDefault;