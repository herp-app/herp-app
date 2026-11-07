import type { IViewListDetail as IViewListDetailBase, Hid } from "herp-types";
import type { IFieldDocument } from "../../fields/fields/FieldDocument.js";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import { viewBlockSettingsField } from "./viewBlockSettings.js";

/**
 * @file The list + detail view type: a one-column list of records, each drawn by a display, next to
 * a pane with the selected record — opened by the view's detail action (a menu with a display or an
 * edit form), else by the entity's default display.
 */

export interface IViewListDetail extends OverrideKeys<IViewListDetailBase, {
    display: Hid<"Display">;
    detailAction?: Hid<"Menu">;
}> {}


const listDetailSchema: IFieldDocument = {
    type: "field",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    fieldType: "document",
    name: "listDetail",
    label: "List and Detail",
    fields: {
        display: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "display",
            label: "Display for list items",
            description: "The display layout every record of the list is drawn with",
            // Optional so a view saved before its display is picked still loads; the list says so.
            optional: true,
            reference: {
                type: "Display",
            },
        },
        detailAction: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "detailAction",
            label: "Detail action",
            description: "Menu whose display or edit form opens the selected record beside the list; without one, the entity's default display",
            optional: true,
            reference: {
                type: "Menu",
            },
        },
        itemActions: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "actions",
            label: "Actions",
            description: "Actions for each list item",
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

export {listDetailSchema};
