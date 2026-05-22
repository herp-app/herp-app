import type { IViewKanban as IViewKanbanBase } from "herp-types";
import type { IFieldDocument } from "../../fields/fields/FieldDocument.js";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import ReferenceValue from "../../fields/fields/ReferenceValue.js";
import { viewBlockSettingsField } from "./viewBlockSettings.js";

export interface IViewKanban extends OverrideKeys<IViewKanbanBase, {
    columns: ReferenceValue<"Field">; // Enumeration field
    weight: ReferenceValue<"Field">; // Number field
    cardDisplay: ReferenceValue<"Display">; // Number field
}> {}


const kanbanSchema: IFieldDocument = {
    type: "field",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    fieldType: "document",
    name: "kanban",
    label: "Kanban",
    fields: {
        columns: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "field",
            label: "Field",
            description: "A Reference to the enumeration Field that provides the columns",
            reference: {
                type: "Field__enumeration",
            }
        },
        weight: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "field",
            label: "Field",
            description: "A Reference to a number Field that stores the order",
            reference: {
                type: "Field__number",
            }
        },
        cardDisplay: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "cardDisplay",
            label: "Display for Card",
            description: "The display layout to render inside the Cards content",
            reference: {
                type: "Display",
            },
        },
        itemActions: {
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
        editForm: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "form",
            label: "Form",
            description: "The form that should be used to edit the content of a card.",
            reference: {
                type: "Form",
            },
            optional: true,
        },
        settings: viewBlockSettingsField,
    },

};

export {kanbanSchema};