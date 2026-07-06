import type { IViewCardList as IViewCardListBase, Hid } from "herp-types";
import type { IFieldDocument } from "../../fields/fields/FieldDocument.js";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import { viewBlockSettingsField } from "./viewBlockSettings.js";

export interface IViewCardList extends OverrideKeys<IViewCardListBase, {
    display: Hid<"Display">;
}> {}


const cardListSchema: IFieldDocument = {
    type: "field",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    fieldType: "document",
    name: "cardList",
    label: "Card List",
    fields: {
        display: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "display",
            label: "Display for Card",
            description: "The display layout to render inside each card",
            reference: {
                type: "Display",
            },
        },
        columnsCount: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "number",
            name: "columnsCount",
            label: "Columns",
            description: "Number of columns in the card grid",
            defaultValue: 4,
        },
        itemActions: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "actions",
            label: "Actions",
            description: "Enables action for each card",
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
        settings: viewBlockSettingsField,
    },

};

export {cardListSchema};
