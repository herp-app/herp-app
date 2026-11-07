import type { ITextBlock } from "../types.js";
import type { IBlockTypeDef } from "../props.js";
import { blockBase, valueFormat } from "./base.js";

/**
 * @file Block type "text": one paragraph — literal, bound, or label and value
 * joined into one line.
 */

export const text = {
    _hid: "BlockDesignerType.6ad77caf2223ce83cdadcab1",
    label: "Text",
    icon: "notes",
    targets: ["pdf", "mail"],
    props: {
        ...blockBase,
        value: { kind: "inline", label: "Text", required: true },
        format: { ...valueFormat, description: "How a single-expression text reads; parts carry their own." },
        slot: { kind: "slot", label: "Editable slot", description: "Editable in the preview; the edit is stored under this key." },
    },
} as const satisfies IBlockTypeDef<ITextBlock>;
