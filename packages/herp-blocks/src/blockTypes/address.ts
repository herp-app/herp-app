import type { IAddressBlock } from "../types.js";
import type { IBlockTypeDef } from "../props.js";
import { blockBase } from "./base.js";

/**
 * @file Block type "address": the address window's lines; a line that comes
 * out empty is dropped.
 */

export const address = {
    _hid: "BlockDesignerType.6ad77cafd4c9a0fc9952492f",
    label: "Address",
    icon: "contact_mail",
    targets: ["pdf", "mail"],
    props: {
        ...blockBase,
        lines: { kind: "list", label: "Lines", itemLabel: "Line", required: true, of: { kind: "inline", label: "Line" } },
    },
} as const satisfies IBlockTypeDef<IAddressBlock>;
