import type { IButtonBlock } from "../types.js";
import type { IBlockTypeDef } from "../props.js";
import { blockBase } from "./base.js";

/**
 * @file Block type "button": a link drawn as a button — an e-mail's call to
 * action, painted by its style token.
 */

export const button = {
    _hid: "BlockDesignerType.6adb594da7eae1f45ae27a2a",
    label: "Button",
    icon: "smart_button",
    targets: ["mail"],
    props: {
        ...blockBase,
        label: { kind: "bound", label: "Label", required: true },
        href: { kind: "bound", label: "Link", required: true, description: "An http(s), mailto or tel link; anything else draws no button." },
    },
} as const satisfies IBlockTypeDef<IButtonBlock>;
