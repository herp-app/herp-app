import type { ITableBlock } from "../types.js";
import type { IBlockTypeDef } from "../props.js";
import { align, blockBase, valueFormat } from "./base.js";

/**
 * @file Block type "table": one row per entry of a list, the columns made of
 * text runs and pictures that bind against the row (`item`).
 */

export const table = {
    _hid: "BlockDesignerType.6ad77caf701d129b70d60e82",
    label: "Table",
    icon: "table_rows",
    targets: ["pdf", "mail"],
    props: {
        ...blockBase,
        repeat: { kind: "bound", repeat: true, label: "Rows", required: true, description: "Expression resolving to the list of rows." },
        columns: {
            kind: "list",
            label: "Columns",
            itemLabel: "Column",
            required: true,
            props: {
                label: { kind: "bound", label: "Header" },
                width: { kind: "number", unit: "ratio", min: 0, label: "Width", description: "Relative to the other columns." },
                align,
                cell: {
                    kind: "list",
                    label: "Cell",
                    itemLabel: "Part",
                    scope: "item",
                    required: true,
                    variants: {
                        text: {
                            label: "Text",
                            props: {
                                text: { kind: "bound", label: "Text", required: true },
                                fallback: { kind: "fallback", label: "Else", description: "Printed when the text comes out empty; the first that is not empty wins." },
                                labels: { kind: "labels", label: "Words for values", description: "An empty word hides the run." },
                                format: valueFormat,
                                className: blockBase.className,
                                bold: { kind: "boolean", label: "Bold" },
                                italic: { kind: "boolean", label: "Italic" },
                                slot: { kind: "slot", label: "Editable slot", description: "Editable in the preview; the row's hid is part of the key." },
                            },
                        },
                        image: {
                            label: "Image",
                            props: {
                                image: { kind: "asset", label: "Image", required: true },
                                fallback: { kind: "fallback", label: "Else", description: "Where to look when the image is empty or unreadable." },
                                width: { kind: "number", unit: "mm", min: 0, label: "Width" },
                                height: { kind: "number", unit: "mm", min: 0, label: "Height" },
                                preview: { kind: "boolean", label: "Use the preview image" },
                            },
                        },
                    },
                },
            },
        },
        headerRepeat: { kind: "boolean", label: "Header row", default: true },
        rowClass: { kind: "bound", label: "Row class", scope: "item", targets: ["pdf", "web"], description: "A css class per row from the row's data (row-<value>)." },
    },
} as const satisfies IBlockTypeDef<ITableBlock>;
