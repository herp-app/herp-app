import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplaySerialDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.62790ecc1c7322aba64fa72c",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__serial",
    name: "serialDefaultDisplay",
    label: "Serial Default Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        variant: widgetPreset.displayVariant,
    }
};

export default DisplaySerialDefault;