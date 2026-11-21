import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument } from "pdf-lib";
import {
    A4_LONG_EDGE_PT,
    A4_SHORT_EDGE_PT,
    buildScanPdf,
    exifQuarterTurns,
    jpegExifOrientation,
    scanImageDraw,
    scanPageGeometry,
    type IScanImageDraw,
    type IScanPageGeometry,
    type QuarterTurns,
} from "./scanPdf";

/**
 * @file Tests for scanPdf: the page geometry of a scanned page (exactly A4 within the tolerance,
 * otherwise the scan's own proportions with A4's long side: a receipt, a business card, Letter, a
 * square; no size), the EXIF orientation read and its quarter turns, how a turned image is drawn
 * into its box (checked as rotation math), and real PDFs built from tiny valid JPEGs (page count
 * and page sizes, an EXIF-turned page).
 */

/** A valid 1×1 grayscale baseline JPEG (160 bytes). */
const JPEG_1X1 = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAB//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AQH//2Q==";
/** A valid 2×1 (wide) grayscale baseline JPEG (160 bytes). */
const JPEG_2X1 = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/wAALCAABAAIBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAB//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AQH//2Q==";

function jpeg(base64: string): Uint8Array {
    return new Uint8Array(Buffer.from(base64, "base64"));
}

/** An APP1 EXIF segment holding only the orientation tag, in either byte order. */
function exifSegment(orientation: number, little: boolean): Uint8Array {
    const tiff = new DataView(new ArrayBuffer(26));
    tiff.setUint16(0, little ? 0x4949 : 0x4d4d);
    tiff.setUint16(2, 42, little);
    tiff.setUint32(4, 8, little);
    tiff.setUint16(8, 1, little);
    tiff.setUint16(10, 0x0112, little);
    tiff.setUint16(12, 3, little);
    tiff.setUint32(14, 1, little);
    tiff.setUint16(18, orientation, little);
    const payload = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...new Uint8Array(tiff.buffer)];
    const length = payload.length + 2;
    return new Uint8Array([0xff, 0xe1, length >> 8, length & 0xff, ...payload]);
}

/** `base` with `segment` spliced in at `at` (2: right after SOI; 20: after the JFIF APP0). */
function withSegment(base: Uint8Array, segment: Uint8Array, at: number): Uint8Array {
    return new Uint8Array([...base.subarray(0, at), ...segment, ...base.subarray(at)]);
}

function assertNear(actual: number, expected: number, message?: string): void {
    assert.ok(Math.abs(actual - expected) < 1e-6, `${message ?? ""} ${actual} ≉ ${expected}`);
}

function assertGeometry(actual: IScanPageGeometry, expected: IScanPageGeometry): void {
    for (const key of Object.keys(expected) as Array<keyof IScanPageGeometry>) assertNear(actual[key], expected[key], key);
}

describe("scanPageGeometry", () => {
    const A4_PROPORTION = A4_LONG_EDGE_PT / A4_SHORT_EDGE_PT;

    it("makes a page in A4's proportions exactly A4, the image filling it", () => {
        assertGeometry(scanPageGeometry(1240, 1240 * A4_PROPORTION), {
            pageWidth: A4_SHORT_EDGE_PT, pageHeight: A4_LONG_EDGE_PT, x: 0, y: 0, width: A4_SHORT_EDGE_PT, height: A4_LONG_EDGE_PT,
        });
        assertGeometry(scanPageGeometry(1240 * A4_PROPORTION, 1240), {
            pageWidth: A4_LONG_EDGE_PT, pageHeight: A4_SHORT_EDGE_PT, x: 0, y: 0, width: A4_LONG_EDGE_PT, height: A4_SHORT_EDGE_PT,
        });
    });

    it("snaps a scan a little off A4 to A4, the image fitted and centred", () => {
        // 2.5 % taller than A4: within the tolerance.
        const height = 1000 * A4_PROPORTION * 1.025;
        const width = 1000 * (A4_LONG_EDGE_PT / height);
        assertGeometry(scanPageGeometry(1000, height), {
            pageWidth: A4_SHORT_EDGE_PT,
            pageHeight: A4_LONG_EDGE_PT,
            x: (A4_SHORT_EDGE_PT - width) / 2,
            y: 0,
            width,
            height: A4_LONG_EDGE_PT,
        });
    });

    it("keeps other proportions: portrait at A4 height, landscape at A4 width, the image filling the page", () => {
        // A receipt.
        assertGeometry(scanPageGeometry(600, 6000), {
            pageWidth: A4_LONG_EDGE_PT / 10, pageHeight: A4_LONG_EDGE_PT, x: 0, y: 0, width: A4_LONG_EDGE_PT / 10, height: A4_LONG_EDGE_PT,
        });
        // A business card.
        assertGeometry(scanPageGeometry(850, 550), {
            pageWidth: A4_LONG_EDGE_PT,
            pageHeight: A4_LONG_EDGE_PT * (550 / 850),
            x: 0,
            y: 0,
            width: A4_LONG_EDGE_PT,
            height: A4_LONG_EDGE_PT * (550 / 850),
        });
        // US Letter (1.29) is no A4: its own proportions.
        assertGeometry(scanPageGeometry(850, 1100), {
            pageWidth: A4_LONG_EDGE_PT * (850 / 1100), pageHeight: A4_LONG_EDGE_PT, x: 0, y: 0, width: A4_LONG_EDGE_PT * (850 / 1100), height: A4_LONG_EDGE_PT,
        });
    });

    it("makes a square page portrait, A4 high and as wide", () => {
        assertGeometry(scanPageGeometry(1000, 1000), {
            pageWidth: A4_LONG_EDGE_PT, pageHeight: A4_LONG_EDGE_PT, x: 0, y: 0, width: A4_LONG_EDGE_PT, height: A4_LONG_EDGE_PT,
        });
    });

    it("refuses an image without a size", () => {
        for (const [width, height] of [[0, 100], [100, 0], [-1, 100], [Number.NaN, 100], [Number.POSITIVE_INFINITY, 100]]) {
            assert.throws(() => scanPageGeometry(width, height), RangeError, `${width}×${height}`);
        }
    });
});

describe("jpegExifOrientation and exifQuarterTurns", () => {
    it("is upright without EXIF and for anything that is not a JPEG", () => {
        assert.equal(jpegExifOrientation(jpeg(JPEG_1X1)), 1);
        assert.equal(jpegExifOrientation(new Uint8Array([])), 1);
        assert.equal(jpegExifOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0])), 1);
        assert.equal(jpegExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x40])), 1);
    });

    it("reads the orientation tag in either byte order, also behind the JFIF segment", () => {
        for (const orientation of [1, 3, 6, 8]) {
            assert.equal(jpegExifOrientation(withSegment(jpeg(JPEG_1X1), exifSegment(orientation, true), 2)), orientation);
            assert.equal(jpegExifOrientation(withSegment(jpeg(JPEG_1X1), exifSegment(orientation, false), 20)), orientation);
        }
    });

    it("ignores an orientation outside 1–8 and EXIF inside a larger buffer's view", () => {
        assert.equal(jpegExifOrientation(withSegment(jpeg(JPEG_1X1), exifSegment(9, true), 2)), 1);
        const bytes = withSegment(jpeg(JPEG_1X1), exifSegment(6, false), 2);
        const padded = new Uint8Array(bytes.length + 7);
        padded.set(bytes, 7);
        assert.equal(jpegExifOrientation(padded.subarray(7)), 6);
    });

    it("turns each orientation upright, mirrored ones unmirrored", () => {
        assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(exifQuarterTurns), [0, 0, 2, 2, 3, 1, 1, 3]);
        assert.equal(exifQuarterTurns(0), 0);
        assert.equal(exifQuarterTurns(9), 0);
    });
});

/** The page point of a point (`u`, `v`) of the drawn image, as pdf-lib's translate + rotate place it. */
function pagePoint(draw: IScanImageDraw, u: number, v: number): [number, number] {
    const angle = (draw.rotate * Math.PI) / 180;
    const cos = Math.round(Math.cos(angle));
    const sin = Math.round(Math.sin(angle));
    return [draw.x + u * cos - v * sin, draw.y + u * sin + v * cos];
}

describe("scanImageDraw", () => {
    const box = { x: 10, y: 20, width: 100, height: 200 };
    /** Where the stored image's top-left pixel shows, per EXIF: upright top-left, 6 top-right, 3 bottom-right, 8 bottom-left. */
    const topLeftShowsAt: Record<QuarterTurns, [number, number]> = { 0: [10, 220], 1: [110, 220], 2: [110, 20], 3: [10, 20] };

    for (const turns of [0, 1, 2, 3] as const) {
        it(`fills the box exactly with ${turns} quarter turn(s), the stored top-left in its place`, () => {
            const draw = scanImageDraw(box, turns);
            const corners = [[0, 0], [draw.width, 0], [0, draw.height], [draw.width, draw.height]].map(([u, v]) => pagePoint(draw, u, v));
            const xs = corners.map(([x]) => x);
            const ys = corners.map(([, y]) => y);
            assert.deepEqual([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], [10, 20, 110, 220]);
            assert.deepEqual(pagePoint(draw, 0, draw.height), topLeftShowsAt[turns]);
        });
    }

    it("draws a sideways image with the box's sides swapped", () => {
        assert.deepEqual(scanImageDraw(box, 0), { x: 10, y: 20, width: 100, height: 200, rotate: 0 });
        assert.deepEqual(scanImageDraw(box, 1), { x: 10, y: 220, width: 200, height: 100, rotate: -90 });
        assert.deepEqual(scanImageDraw(box, 2), { x: 110, y: 220, width: 100, height: 200, rotate: 180 });
        assert.deepEqual(scanImageDraw(box, 3), { x: 110, y: 20, width: 200, height: 100, rotate: 90 });
    });
});

describe("buildScanPdf", () => {
    async function pageSizes(pdf: Uint8Array): Promise<Array<[number, number]>> {
        const loaded = await PDFDocument.load(pdf);
        return loaded.getPages().map((page) => {
            const { width, height } = page.getSize();
            return [width, height];
        });
    }

    it("builds one PDF with a page per scanned page, in order and in each scan's proportions", async () => {
        const pdf = await buildScanPdf([jpeg(JPEG_1X1), jpeg(JPEG_2X1), jpeg(JPEG_1X1)]);
        assert.equal(Buffer.from(pdf.subarray(0, 5)).toString("latin1"), "%PDF-");
        const sizes = await pageSizes(pdf);
        assert.equal(sizes.length, 3);
        const expected = [[A4_LONG_EDGE_PT, A4_LONG_EDGE_PT], [A4_LONG_EDGE_PT, A4_LONG_EDGE_PT / 2], [A4_LONG_EDGE_PT, A4_LONG_EDGE_PT]];
        sizes.forEach(([width, height], index) => {
            assertNear(width, expected[index][0], `page ${index + 1} width`);
            assertNear(height, expected[index][1], `page ${index + 1} height`);
        });
    });

    it("puts a wide image that EXIF turns upright on a portrait page", async () => {
        const turned = withSegment(jpeg(JPEG_2X1), exifSegment(6, false), 2);
        const [[width, height]] = await pageSizes(await buildScanPdf([turned]));
        assertNear(width, A4_LONG_EDGE_PT / 2);
        assertNear(height, A4_LONG_EDGE_PT);
    });

    it("refuses no pages and bytes that are not a JPEG", async () => {
        await assert.rejects(buildScanPdf([]), RangeError);
        await assert.rejects(buildScanPdf([new Uint8Array([1, 2, 3, 4])]));
    });
});
