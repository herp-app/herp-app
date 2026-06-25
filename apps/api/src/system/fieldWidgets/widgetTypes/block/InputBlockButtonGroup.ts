import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const InputBlockButtonGroup: IFieldWidgetType = {
    _hid: "FieldWidgetType.636a30a1c7dcb77992d86976",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__block",
    name: "inputBlockButtonGroup",
    label: "Blocks Selection with a Button Group",
    description: "Select a block with conditional fields",
    configurationSchema: {
        // Per-variant input-widget override (mirrors DisplayBlockContent).
        variants: widgetPreset.blockVariants,
    },
};

export default InputBlockButtonGroup;