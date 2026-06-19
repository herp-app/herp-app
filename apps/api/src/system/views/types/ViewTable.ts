import type { IViewTable as IViewTableBase, Hid } from "herp-types";
import type { IFieldDocument } from "../../fields/fields/FieldDocument.js";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import { viewTableSettingsField } from "./viewBlockSettings.js";

export interface IViewTable extends OverrideKeys<IViewTableBase, {
    columns: Array<{
        field: Hid<"Field">;
        sortable?: boolean;
        widget?: Hid<"FieldWidget">;
    }>;
}> {}


const tableSchema: IFieldDocument = {
    type: "field",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    fieldType: "document",
    name: "table",
    label: "Table",
    fields: {
        columns: {
            type: "field",
            fieldType: "multiple",
            name: "columns",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Columns",
            items: {
                type: "field",
                fieldType: "document",
                name: "column",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: "Column",
                fields: {
                    sortable: {
                        type: "field",
                        fieldType: "boolean",
                        name: "sortable",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        label: "Sortable",
                        defaultValue: true,
                    },
                    field: "Field__referenceMultiple.603fa96c6b1f762929c58e60", // ID of a system field that can reference any other field!
                    // Optional per-column display-widget override. Stored
                    // as a FieldWidget hid; the ViewResolver populates it
                    // to the widget object. Runtime falls back to the
                    // field's default display widget when unset.
                    widget: {
                        type: "field",
                        fieldType: "reference",
                        name: "widget",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        label: "Display Widget",
                        optional: true,
                        reference: {
                            type: "FieldWidget",
                        },
                    },
                }
            }
        },
        rowActions: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "actions",
            label: "Actions",
            description: "Enables action for each row of content",
            optional: true,
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "reference",
                name: "action",
                label: "Action",
                reference: {
                    type: "Menu",
                }
            }
        },
        settings: viewTableSettingsField,
    },

};

export {tableSchema};