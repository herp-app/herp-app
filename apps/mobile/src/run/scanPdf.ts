import { PDFDocument, degrees } from "pdf-lib";

/**
 * @file The PDF of a Scan document task, built on the phone from the document scanner's page
 * JPEGs (pdf-lib, pure JS): one page per scanned page in the scan's own proportions — the scanner
 * delivers no physical size, so the long side is A4's long side (297 mm: the height of a portrait
 * page, the width of a landscape one) and a page within a few percent of A4's proportions becomes
 * exactly A4. The image fills its page without margin. A JPEG's EXIF orientation is honoured
 * (the PDF shows the page the way the phone shows the image). The page geometry and the EXIF read
 * are pure functions; {@link buildScanPdf} puts them together. Used by `DocumentScanOverlay`.
 */

/** The short edge of A4 in PDF points (1/72 inch). */
export const A4_SHORT_EDGE_PT = 595.28;
/** The long edge of A4 in PDF points. */
export const A4_LONG_EDGE_PT = 841.89;

/** How far (relative) a scan's proportions may be from A4's and still become exactly A4: the
 *  perspective correction leaves a scanned A4 sheet a little off. */
export const A4_PROPORTION_TOLERANCE = 0.03;

/** A scanned page on its PDF page, in points from the page's lower-left corner. */
export interface IScanPageGeometry {
    pageWidth: number;
    pageHeight: number;
    /** The image as it shows (upright): its lower-left corner and size. */
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * The page of an upright page image of `width` × `height` pixels. Landscape when the image is wider
 * than tall, else portrait. Within {@link A4_PROPORTION_TOLERANCE} of A4's proportions the page is
 * exactly A4 and the image is scaled to fit and centred; otherwise the page has the image's
 * proportions with its long side at A4's long side (a receipt stays a tall narrow page) and the
 * image fills it. Throws for an image without a size.
 */
export function scanPageGeometry(width: number, height: number): IScanPageGeometry {
    if (!(width > 0) || !(height > 0) || !Number.isFinite(width) || !Number.isFinite(height)) {
        throw new RangeError("A scanned page has no size");
    }
    const landscape = width > height;
    const long = Math.max(width, height);
    const short = Math.min(width, height);
    const a4Proportion = A4_LONG_EDGE_PT / A4_SHORT_EDGE_PT;
    const nearA4 = Math.abs(long / short - a4Proportion) / a4Proportion <= A4_PROPORTION_TOLERANCE;
    const pageShort = nearA4 ? A4_SHORT_EDGE_PT : A4_LONG_EDGE_PT * (short / long);
    const pageWidth = landscape ? A4_LONG_EDGE_PT : pageShort;
    const pageHeight = landscape ? pageShort : A4_LONG_EDGE_PT;
    const scale = Math.min(pageWidth / width, pageHeight / height);
    const drawnWidth = width * scale;
    const drawnHeight = height * scale;
    return {
        pageWidth,
        pageHeight,
        x: (pageWidth - drawnWidth) / 2,
        y: (pageHeight - drawnHeight) / 2,
        width: drawnWidth,
        height: drawnHeight,
    };
}

/** Clockwise quarter turns that show a stored image upright. */
export type QuarterTurns = 0 | 1 | 2 | 3;

/** EXIF orientation (1–8) → clockwise quarter turns; the mirrored ones (2, 4, 5, 7) are drawn unmirrored. */
const QUARTER_TURNS_BY_ORIENTATION: Readonly<Record<number, QuarterTurns>> = { 1: 0, 2: 0, 3: 2, 4: 2, 5: 3, 6: 1, 7: 1, 8: 3 };

/** The clockwise quarter turns of an EXIF orientation; 0 for anything that is not 1–8. */
export function exifQuarterTurns(orientation: number): QuarterTurns {
    return QUARTER_TURNS_BY_ORIENTATION[orientation] ?? 0;
}

const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"
const TIFF_LITTLE_ENDIAN = 0x4949; // "II"
const TIFF_BIG_ENDIAN = 0x4d4d; // "MM"
const TIFF_MAGIC = 42;
const ORIENTATION_TAG = 0x0112;
const SHORT_TYPE = 3;

/** The orientation in an APP1 segment's payload (`start`…`end`), when it is EXIF and names one. */
function app1Orientation(jpeg: Uint8Array, start: number, end: number): number | undefined {
    if (end > jpeg.length || end - start < EXIF_HEADER.length + 8) return undefined;
    if (EXIF_HEADER.some((byte, index) => jpeg[start + index] !== byte)) return undefined;
    const tiff = new DataView(jpeg.buffer, jpeg.byteOffset + start + EXIF_HEADER.length, end - start - EXIF_HEADER.length);
    const order = tiff.getUint16(0);
    if (order !== TIFF_LITTLE_ENDIAN && order !== TIFF_BIG_ENDIAN) return undefined;
    const little = order === TIFF_LITTLE_ENDIAN;
    if (tiff.getUint16(2, little) !== TIFF_MAGIC) return undefined;
    const ifd = tiff.getUint32(4, little);
    if (ifd + 2 > tiff.byteLength) return undefined;
    const count = tiff.getUint16(ifd, little);
    for (let index = 0; index < count; index += 1) {
        const entry = ifd + 2 + index * 12;
        if (entry + 12 > tiff.byteLength) return undefined;
        if (tiff.getUint16(entry, little) !== ORIENTATION_TAG) continue;
        if (tiff.getUint16(entry + 2, little) !== SHORT_TYPE) return undefined;
        const orientation = tiff.getUint16(entry + 8, little);
        return orientation >= 1 && orientation <= 8 ? orientation : undefined;
    }
    return undefined;
}

/**
 * The EXIF orientation (1–8) of a JPEG: its first APP1 EXIF segment's orientation tag, read up to
 * the image data. 1 (upright) without one, and for anything that is not a well-formed JPEG header.
 */
export function jpegExifOrientation(jpeg: Uint8Array): number {
    if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return 1;
    let offset = 2;
    while (offset + 4 <= jpeg.length) {
        if (jpeg[offset] !== 0xff) return 1;
        const marker = jpeg[offset + 1];
        // A fill byte before the marker.
        if (marker === 0xff) {
            offset += 1;
            continue;
        }
        // Start of scan or end of image: the header with any EXIF segment is behind.
        if (marker === 0xda || marker === 0xd9) return 1;
        const length = (jpeg[offset + 2] << 8) | jpeg[offset + 3];
        if (length < 2) return 1;
        if (marker === 0xe1) {
            const orientation = app1Orientation(jpeg, offset + 4, offset + 2 + length);
            if (orientation !== undefined) return orientation;
        }
        offset += 2 + length;
    }
    return 1;
}

/** pdf-lib `drawImage` options: the stored image, rotated `rotate` degrees counterclockwise around its lower-left corner (`x`, `y`). */
export interface IScanImageDraw {
    x: number;
    y: number;
    width: number;
    height: number;
    rotate: 0 | 90 | 180 | -90;
}

/**
 * How the stored image is drawn so that, turned `turns` quarter turns clockwise, it fills the
 * upright `box` of {@link scanPageGeometry}. pdf-lib rotates around the drawing's lower-left corner
 * (counterclockwise for positive degrees), so a turned image starts at another corner of the box,
 * and a sideways one is drawn with the box's sides swapped.
 */
export function scanImageDraw(box: Pick<IScanPageGeometry, "x" | "y" | "width" | "height">, turns: QuarterTurns): IScanImageDraw {
    switch (turns) {
        case 0:
            return { x: box.x, y: box.y, width: box.width, height: box.height, rotate: 0 };
        case 1:
            return { x: box.x, y: box.y + box.height, width: box.height, height: box.width, rotate: -90 };
        case 2:
            return { x: box.x + box.width, y: box.y + box.height, width: box.width, height: box.height, rotate: 180 };
        case 3:
            return { x: box.x + box.width, y: box.y, width: box.height, height: box.width, rotate: 90 };
    }
}

/**
 * One PDF of the scanned pages (JPEG bytes, in page order): a page each, sized by
 * {@link scanPageGeometry}. Throws for no pages and for bytes that are not a JPEG.
 */
export async function buildScanPdf(pages: ReadonlyArray<Uint8Array>): Promise<Uint8Array> {
    if (pages.length === 0) throw new RangeError("A scan has at least one page");
    const pdf = await PDFDocument.create();
    for (const jpeg of pages) {
        const image = await pdf.embedJpg(jpeg);
        const turns = exifQuarterTurns(jpegExifOrientation(jpeg));
        const sideways = turns % 2 === 1;
        const box = scanPageGeometry(sideways ? image.height : image.width, sideways ? image.width : image.height);
        const draw = scanImageDraw(box, turns);
        pdf.addPage([box.pageWidth, box.pageHeight]).drawImage(image, {
            x: draw.x,
            y: draw.y,
            width: draw.width,
            height: draw.height,
            rotate: degrees(draw.rotate),
        });
    }
    return pdf.save();
}
