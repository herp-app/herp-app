import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import { referenceLabelOverride } from "../referenceLabelOverride.js";

/**
 * @file The default input widget type of a referenceMultiple: a search field over the records of
 * the field's types. The label override (`labelTemplate`) names the offered and the picked records.
 */

const InputReferenceMultipleDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6283aff62eafe453b57be8a1",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__referenceMultiple",
    name: "referenceMultipleDefault",
    label: "Reference Multiple Types Default",
    configurationSchema: {
        labelTemplate: referenceLabelOverride("Field__string.6b095f0a53a9282aa4b1740d"),
    },
};

export default InputReferenceMultipleDefault;
