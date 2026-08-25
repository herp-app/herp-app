import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * Shows a record-authored schema as the list of field labels it defines —
 * the record's OWN entries only. The effective schema (inherited + own) is a
 * per-record server resolution; a display cell deliberately stays with what
 * the record itself carries.
 */
const DisplayDynamicDocumentSchemaDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a8c5e1278c497f8d502b73f",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__dynamicDocumentSchema",
    name: "dynamicDocumentSchemaDefaultDisplay",
    label: "Field Definition Display",
    description: "Lists the labels of the fields the record defines",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayDynamicDocumentSchemaDefault;
