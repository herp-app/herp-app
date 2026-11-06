import type { ISpacerBlock } from "../types.js";
import type { IBlockTypeDef } from "../props.js";
import { blockBase } from "./base.js";

/**
 * @file Block type "spacer": vertical room of a fixed height.
 */

export const spacer = {
    _hid: "BlockDesignerType.6ad77cb0cb5a35dee72b5c89",
    label: "Spacer",
    icon: "height",
    targets: ["pdf", "mail"],
    props: {
        ...blockBase,
        height: { kind: "number", unit: "mm", min: 0, label: "Height", required: true },
    },
} as const satisfies IBlockTypeDef<ISpacerBlock>;
