import type { IFieldWidgetType } from "../../FieldWidgetType.js";

const InputMultipleOneLine: IFieldWidgetType = {
    _hid: "FieldWidgetType.6261197e2f798eafbac4d1d1",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__multiple",
    name: "oneLineInput",
    label: "One Line Input",
    configurationSchema: {
        sortable: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "sortable",
            label: "Items sortable",
        },
    }
};

export default InputMultipleOneLine;