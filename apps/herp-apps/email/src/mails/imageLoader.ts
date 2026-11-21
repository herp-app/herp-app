import type { IMailAsset } from "../template/images.js";
import sharp from "sharp";

/**
 * @file The renderer's image loader: asset bytes in the types every mail
 * client shows. herp's own previews are WebP (the core's thumbnail format),
 * and a template may name any picture — those are converted to PNG, so a
 * position image or an avatar does not silently drop out of the mail.
 */

const MAIL_TYPES = new Set(["image/png", "image/jpeg", "image/gif"]);

/** The loader `renderMail` takes, over a source that reads raw asset bytes. */
export function mailImageLoader(
    read: (hid: string, preview: boolean) => Promise<IMailAsset | undefined>,
): (hid: string, preview: boolean) => Promise<IMailAsset | undefined> {
    return async (hid, preview) => {
        const asset = await read(hid, preview);
        if (!asset) return undefined;
        const type = asset.contentType.split(";")[0]?.trim().toLowerCase() ?? "";
        if (MAIL_TYPES.has(type)) return { data: asset.data, contentType: type };
        if (!type.startsWith("image/")) return undefined;
        try {
            return { data: await sharp(asset.data).png().toBuffer(), contentType: "image/png" };
        } catch {
            // An image that cannot be converted counts as unreadable: the next fallback gets its turn.
            return undefined;
        }
    };
}
