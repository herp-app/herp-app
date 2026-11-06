import { randomUUID } from "node:crypto";

/**
 * @file The images of one e-mail. Sent, they travel as CID attachments — never
 * as data URIs (Gmail does not show them) and never as hosted urls (a herp
 * instance is usually internal). In the preview they are inlined as data URIs
 * instead, because a browser resolves no `cid:`.
 */

/** An asset's bytes, as the app reads them from herp. */
export interface IMailAsset {
    data: Buffer;
    contentType: string;
}

/** One inline image of the mail, in the shape nodemailer takes as an attachment. */
export interface IMailAttachment {
    cid: string;
    filename: string;
    contentType: string;
    content: Buffer;
}

/** An image as the html references it, with its own size when the file tells it. */
export interface IMailImage {
    src: string;
    width?: number;
    height?: number;
}

/** The image types every mail client shows, with their file extension. SVG and WebP are not among them. */
const MAIL_IMAGE_TYPES = new Map([
    ["image/png", "png"],
    ["image/jpeg", "jpg"],
    ["image/gif", "gif"],
]);

/** The JPEG markers that carry the frame size: SOF0–SOF15, but not DHT (C4), JPG (C8) and DAC (CC). */
function isFrameMarker(marker: number): boolean {
    return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

/** An image's own size in px, read from its file header; undefined when the file does not say. */
export function intrinsicSize(data: Buffer, contentType: string): { width: number; height: number } | undefined {
    const size = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : undefined);
    if (contentType === "image/png" && data.length >= 24 && data.toString("ascii", 12, 16) === "IHDR") {
        return size(data.readUInt32BE(16), data.readUInt32BE(20));
    }
    if (contentType === "image/gif" && data.length >= 10 && data.toString("ascii", 0, 3) === "GIF") {
        return size(data.readUInt16LE(6), data.readUInt16LE(8));
    }
    if (contentType !== "image/jpeg") return undefined;
    // Walk the segments after SOI until the frame header.
    let at = 2;
    while (at + 9 <= data.length && data[at] === 0xff) {
        const marker = data[at + 1] ?? 0;
        if (marker === 0xff) {
            at += 1;
            continue;
        }
        if (isFrameMarker(marker)) return size(data.readUInt16BE(at + 7), data.readUInt16BE(at + 5));
        at += 2 + data.readUInt16BE(at + 2);
    }
    return undefined;
}

export class MailImages {

    /** The attachments in the order the mail first uses them. */
    public readonly attachments: IMailAttachment[] = [];

    /** One read per asset and variant: a logo used twice is attached once. */
    private readonly _images = new Map<string, Promise<IMailImage | undefined>>();

    /** Makes this mail's Content-IDs world-unique (RFC 2045): clients cache inline images by cid across messages. */
    private readonly _token = randomUUID();

    /**
     * @param _load must deliver png, jpeg or gif — anything else counts as no
     *   image. herp's own previews are WebP, so a loader reading them converts.
     */
    constructor(
        private readonly _load: ((hid: string, preview: boolean) => Promise<IMailAsset | undefined>) | undefined,
        private readonly _inline: boolean,
    ) {}

    /** An asset's image — undefined when it cannot be read or is no image a mail can show. */
    public image(hid: string, preview: boolean): Promise<IMailImage | undefined> {
        const key = `${preview ? "preview" : "original"}:${hid}`;
        const known = this._images.get(key);
        if (known) return known;
        const image = this._read(hid, preview);
        this._images.set(key, image);
        return image;
    }


    private async _read(hid: string, preview: boolean): Promise<IMailImage | undefined> {
        const asset = await this._load?.(hid, preview);
        if (!asset) return undefined;
        const contentType = asset.contentType.split(";")[0]?.trim().toLowerCase() ?? "";
        const extension = MAIL_IMAGE_TYPES.get(contentType);
        if (!extension) return undefined;
        const size = intrinsicSize(asset.data, contentType);
        if (this._inline) return { src: `data:${contentType};base64,${asset.data.toString("base64")}`, ...size };
        const number = this.attachments.length + 1;
        const cid = `image${number}.${this._token}@herp`;
        this.attachments.push({ cid, filename: `image${number}.${extension}`, contentType, content: asset.data });
        return { src: `cid:${cid}`, ...size };
    }
}
