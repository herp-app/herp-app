import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const InputDocumentDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6274fde3a131b5453395861c",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__document",
    name: "documentDefault",
    label: "Document Default Input",
    configurationSchema: {
        hideLabel: widgetPreset.hideLabel,
        disableCard: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "disableCard",
            label: "Disable Card Look?",
            optional: true,
        },
    }
};

export default InputDocumentDefault;