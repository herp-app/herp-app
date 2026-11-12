import type { IImageBlock } from "../types.js";
import type { IBlockTypeDef } from "../props.js";
import { blockBase } from "./base.js";

/**
 * @file Block type "image": one picture from an asset, with fallbacks for an
 * asset that is empty or unreadable. An e-mail can draw it round.
 */

export const image = {
    _hid: "BlockDesignerType.6ad77cb064481c97b4350093",
    label: "Image",
    icon: "image",
    targets: ["pdf", "mail"],
    props: {
        ...blockBase,
        asset: { kind: "asset", label: "Image", required: true },
        fallback: { kind: "fallback", label: "Else", description: "Where to look when the image is empty or unreadable." },
        width: { kind: "number", unit: "mm", min: 0, label: "Width" },
        height: { kind: "number", unit: "mm", min: 0, label: "Height" },
        preview: { kind: "boolean", label: "Use the preview image" },
        round: { kind: "boolean", label: "Round", description: "Drawn as a circle, like an avatar.", targets: ["mail"] },
    },
} as const satisfies IBlockTypeDef<IImageBlock>;
