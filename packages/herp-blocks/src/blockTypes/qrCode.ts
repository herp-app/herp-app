import type { IQrCodeBlock } from "../types.js";
import type { IBlockTypeDef } from "../props.js";
import { blockBase } from "./base.js";

/**
 * @file Block type "qrCode": a text drawn as a QR code, for example the token of a ticket or a
 * link. Only the pdf draws it so far.
 */

export const qrCode = {
    _hid: "BlockDesignerType.6aff8e7b0d2501c61b84cc5a",
    label: "QR code",
    icon: "qr_code_2",
    targets: ["pdf"],
    props: {
        ...blockBase,
        value: { kind: "bound", label: "Content", description: "The text the code holds. Nothing is drawn while it is empty.", required: true },
        size: { kind: "number", unit: "mm", min: 0, label: "Size" },
    },
} as const satisfies IBlockTypeDef<IQrCodeBlock>;
