import { describe, expect, it } from "@jest/globals";
import { PDFDocument, rgb } from "pdf-lib";
import { rasterizeFirstPage } from "./rasterize.js";

/** The real pdf.js + canvas stack, offline: a generated A4 page to a png. */
describe("rasterizeFirstPage", () => {

    async function a4(): Promise<Buffer> {
        const document = await PDFDocument.create();
        document.addPage([595.28, 841.89]).drawRectangle({ x: 40, y: 760, width: 120, height: 40, color: rgb(0, 0.4, 0.8) });
        return Buffer.from(await document.save());
    }

    function pngSize(png: Buffer): { width: number; height: number } {
        // IHDR: width and height sit at bytes 16–23 of every png.
        return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
    }

    it("renders page 1 at screen width, keeping the page's proportions", async () => {
        const png = await rasterizeFirstPage(await a4(), 620);

        expect(png.subarray(1, 4).toString()).toBe("PNG");
        const { width, height } = pngSize(png);
        expect(width).toBe(620);
        // A4's 1:√2, up to the pixel the canvas height is rounded up to.
        expect(Math.abs(height - width * 841.89 / 595.28)).toBeLessThanOrEqual(1);
    });

    it("answers the same letterhead from its cache", async () => {
        const pdf = await a4();

        const first = await rasterizeFirstPage(pdf, 300);
        const second = await rasterizeFirstPage(pdf, 300);

        expect(second).toBe(first);
    });
});
