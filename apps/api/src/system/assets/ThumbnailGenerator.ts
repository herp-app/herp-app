import sharp from "sharp";
import { createCanvas } from "@napi-rs/canvas";
import { consoleWarn } from "../utils/helper.js";

/** @file Core thumbnail generation: small webp thumbnails for images and the first page of PDFs. */

/**
 * Long edge of generated thumbnails. Covers the largest tile (xl = 180 CSS
 * px) on retina displays while staying a fraction of the original — remote
 * (VPN) clients must never pull original files for list/grid rendering.
 */
const THUMBNAIL_EDGE = 360;
const WEBP_QUALITY = 80;

/** Originals above this size are not thumbnailed in-process (apps can). */
const MAX_SOURCE_BYTES = 64 * 1024 * 1024;

export interface IGeneratedThumbnail {
    buffer: Buffer;
    mimeType: "image/webp";
}

/**
 * Core thumbnail generation for the COMMON file types — images (via sharp)
 * and PDF first pages (via pdf.js + node canvas). Everything else (EPS, GPX,
 * STL, …) is app territory: those AssetTypes bring their own
 * `previewService` and write back through `PUT /assets/:id/preview`.
 * Output is always a small webp so thumbnails stay cheap to serve.
 */
class ThumbnailGenerator {
    private static instance: ThumbnailGenerator;

    public static getInstance(): ThumbnailGenerator {
        if (!ThumbnailGenerator.instance) {
            ThumbnailGenerator.instance = new ThumbnailGenerator();
        }
        return ThumbnailGenerator.instance;
    }

    private constructor() {}

    /** Whether the core generator covers this mime type. */
    public canGenerate(mimeType: string | undefined, sourceBytes?: number): boolean {
        if (!mimeType) { return false; }
        if (sourceBytes !== undefined && sourceBytes > MAX_SOURCE_BYTES) { return false; }
        return mimeType.startsWith("image/") || mimeType === "application/pdf";
    }

    /**
     * Render a small webp thumbnail from original bytes. Returns undefined
     * when the type is unsupported or rendering fails (callers fall back to
     * the type icon) — a broken source file must never break the request.
     *
     * `context` (e.g. the asset hid) is only used to label the log line.
     */
    public async generate(data: Buffer, mimeType: string, context?: string): Promise<IGeneratedThumbnail | undefined> {
        try {
            if (mimeType === "application/pdf") {
                const page = await this._renderPdfFirstPage(data);
                if (!page) { return undefined; }
                return await this._toWebpThumbnail(page);
            }
            if (mimeType.startsWith("image/")) {
                return await this._toWebpThumbnail(data);
            }
            return undefined;
        } catch (error) {
            // Corrupt / truncated / mislabelled source files are expected in the
            // wild — non-fatal, the caller falls back to the type icon. Log a
            // concise warning (not an error with a stack) so genuine failures
            // stay visible and this doesn't read like a crash.
            const reason = error instanceof Error ? error.message : String(error);
            consoleWarn(`ThumbnailGenerator: no preview for ${context ?? "asset"} (${mimeType}) — ${reason}`);
            return undefined;
        }
    }

    private async _toWebpThumbnail(source: Buffer): Promise<IGeneratedThumbnail> {
        const buffer = await sharp(source)
            .rotate() // honour EXIF orientation
            .resize({
                width: THUMBNAIL_EDGE,
                height: THUMBNAIL_EDGE,
                fit: "inside",
                withoutEnlargement: true,
            })
            .webp({ quality: WEBP_QUALITY })
            .toBuffer();
        return { buffer, mimeType: "image/webp" };
    }

    /** First PDF page → PNG buffer, rendered at thumbnail scale. */
    private async _renderPdfFirstPage(data: Buffer): Promise<Buffer | undefined> {
        // Legacy build = the Node-compatible entry of pdf.js.
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");

        const loadingTask = pdfjs.getDocument({
            data: new Uint8Array(data),
            useSystemFonts: true,
            disableFontFace: true,
        });
        const document = await loadingTask.promise;

        try {
            const page = await document.getPage(1);
            const base = page.getViewport({ scale: 1 });
            const scale = THUMBNAIL_EDGE / Math.max(base.width, base.height);
            const viewport = page.getViewport({ scale });

            const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
            const context = canvas.getContext("2d");
            // White page background — PDFs are transparent by default.
            context.fillStyle = "#ffffff";
            context.fillRect(0, 0, canvas.width, canvas.height);

            await page.render({
                canvasContext: context,
                viewport,
            } as unknown as Parameters<typeof page.render>[0]).promise;

            return canvas.toBuffer("image/png");
        } finally {
            // pdf.js ≥5 exposes cleanup on the loading task, not the document.
            await loadingTask.destroy().catch(() => undefined);
        }
    }
}

export default ThumbnailGenerator;
