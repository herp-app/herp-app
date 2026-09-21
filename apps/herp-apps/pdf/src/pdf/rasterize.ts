import { createHash } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";

/**
 * Page 1 of a stationery pdf as an image, for the PREVIEW only — the pdf itself
 * gets the stationery as vector pages (see letterhead.ts). A browser cannot
 * lay a pdf under html, so the preview sheet takes a picture of it instead.
 *
 * Same stack as the core's thumbnails (pdf.js legacy build + @napi-rs/canvas),
 * but at screen resolution: the core's 360 px thumbnail is far too coarse to
 * judge whether the document clears the letterhead's logo and address window.
 */

/** Pixel width of the rendered page — an A4 sheet at 150 dpi. */
const RASTER_WIDTH = 1240;

/** Rendered stationery kept per content; the same letterhead serves every preview. */
const CACHE_SIZE = 16;

const cache = new Map<string, Buffer>();

/** The png of page 1, rendered `width` pixels wide on white. */
export async function rasterizeFirstPage(pdf: Buffer, width: number = RASTER_WIDTH): Promise<Buffer> {
    // Keyed by content, not asset id: a replaced letterhead (new version of the
    // same asset) must not keep showing the old picture.
    const key = `${width}:${createHash("sha1").update(pdf).digest("hex")}`;
    const hit = cache.get(key);
    if (hit) {
        // Refresh the entry's place — the map's order is the eviction order.
        cache.delete(key);
        cache.set(key, hit);
        return hit;
    }

    // Legacy build = the Node-compatible entry of pdf.js.
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(pdf),
        useSystemFonts: true,
        disableFontFace: true,
    });
    const document = await loadingTask.promise;
    try {
        const page = await document.getPage(1);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: width / base.width });

        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        const context = canvas.getContext("2d");
        // White page — pdfs are transparent by default, and the sheet is paper.
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({
            canvasContext: context,
            viewport,
        } as unknown as Parameters<typeof page.render>[0]).promise;

        const png = canvas.toBuffer("image/png");
        cache.set(key, png);
        if (cache.size > CACHE_SIZE) {
            const oldest = cache.keys().next().value;
            if (oldest !== undefined) cache.delete(oldest);
        }
        return png;
    } finally {
        // pdf.js ≥5 exposes cleanup on the loading task, not the document.
        await loadingTask.destroy().catch(() => undefined);
    }
}
