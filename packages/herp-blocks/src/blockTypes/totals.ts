import type { ITotalsBlock } from "../types.js";
import type { IBlockTypeDef } from "../props.js";
import { blockBase, valueFormat } from "./base.js";

/**
 * @file Block type "totals": label and value rows under a table; a repeated
 * row prints once per entry (the tax lines, one per rate).
 */

export const totals = {
    _hid: "BlockDesignerType.6ad77cb02f2ebd3a18a55df1",
    label: "Totals",
    icon: "functions",
    targets: ["pdf", "mail"],
    props: {
        ...blockBase,
        rows: {
            kind: "list",
            label: "Rows",
            itemLabel: "Row",
            required: true,
            props: {
                label: { kind: "inline", label: "Label", required: true, scope: "item" },
                value: { kind: "inline", label: "Value", required: true, scope: "item" },
                format: { ...valueFormat, description: "Format of a single-expression value." },
                strong: { kind: "boolean", label: "Emphasized" },
                repeat: { kind: "bound", repeat: true, label: "One row per entry", description: "Expression resolving to a list; label and value bind per entry." },
            },
        },
    },
} as const satisfies IBlockTypeDef<ITotalsBlock>;
