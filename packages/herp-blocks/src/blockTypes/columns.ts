import type { IColumnsBlock } from "../types.js";
import type { IBlockTypeDef } from "../props.js";
import { blockBase } from "./base.js";

/**
 * @file Block type "columns": blocks side by side (delivery and payment terms,
 * the contact person).
 */

export const columns = {
    _hid: "BlockDesignerType.6ad77cb02018ad531f322c1e",
    label: "Columns",
    icon: "view_column",
    targets: ["pdf", "mail"],
    props: {
        ...blockBase,
        columns: {
            kind: "list",
            label: "Columns",
            itemLabel: "Column",
            required: true,
            props: {
                width: { kind: "number", unit: "ratio", min: 0, label: "Width", description: "Relative to the other columns." },
                blocks: { kind: "blocks", label: "Blocks", required: true },
            },
        },
    },
} as const satisfies IBlockTypeDef<IColumnsBlock>;
