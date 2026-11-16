/**
 * @file Byte checks shared by the icon and the markdown images.
 * Finds script inside an svg and checks the first bytes of a raster image.
 * Internal to this folder, not part of the barrel.
 */

/**
 * The shapes script rides in an svg. `[\s/]on…` also catches the whitespace-free `<svg/onload=…>`
 * form; `javascript:` covers href payloads and `<foreignObject>` embedded-HTML ones. The net is
 * deliberately wide — a benign image has none of these shapes, and a false refusal names itself.
 */
export function svgCarriesScript(text: string): boolean {
    return /<script[\s>]/i.test(text)
        || /[\s/]on[a-z]+\s*=/i.test(text)
        || /javascript\s*:/i.test(text)
        || /<foreignObject[\s>]/i.test(text);
}

/** The first bytes each raster format is required to open with. */
const MAGIC_BY_EXTENSION: Record<string, Array<number>> = {
    png: [0x89, 0x50, 0x4e, 0x47],
    jpg: [0xff, 0xd8],
    jpeg: [0xff, 0xd8],
    gif: [0x47, 0x49, 0x46, 0x38],
    webp: [0x52, 0x49, 0x46, 0x46],
};

export function matchesMagic(bytes: Buffer, extension: string): boolean {
    const magic = MAGIC_BY_EXTENSION[extension];
    if (magic && !magic.every((byte, index) => bytes[index] === byte)) {
        return false;
    }
    // RIFF is a container, not a format: a wav opens the same way. The fourcc names the content.
    if (extension === 'webp') {
        return bytes.length > 11 && bytes.toString('latin1', 8, 12) === 'WEBP';
    }
    return true;
}
