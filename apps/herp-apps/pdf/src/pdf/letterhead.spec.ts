import { describe, expect, it } from "@jest/globals";
import { PDFDocument, rgb } from "pdf-lib";
import { applyLetterhead } from "./letterhead.js";

/** pdf-lib runs offline, so the merge is testable without a container. */
describe("applyLetterhead", () => {

    /** A pdf of `pages` pages, each carrying a mark so page order is checkable. */
    async function pdf(pages: number, size: [number, number] = [595, 842]): Promise<Buffer> {
        const document = await PDFDocument.create();
        for (let index = 0; index < pages; index += 1) {
            const page = document.addPage(size);
            page.drawRectangle({ x: 10, y: 10, width: 20, height: 20, color: rgb(0, 0, index / 10) });
        }
        return Buffer.from(await document.save());
    }

    async function pageSizes(bytes: Buffer): Promise<Array<{ width: number; height: number }>> {
        const document = await PDFDocument.load(bytes);
        return document.getPages().map((page) => page.getSize());
    }

    it("returns the document untouched when there is no stationery", async () => {
        const document = await pdf(2);

        const result = await applyLetterhead(document, {});

        expect(result).toBe(document);
    });

    it("keeps the page count and each page's own size", async () => {
        const document = await pdf(3, [595, 842]);
        const stationery = await pdf(1, [595, 842]);

        const result = await applyLetterhead(document, { first: stationery, following: stationery });

        const sizes = await pageSizes(result);
        expect(sizes).toHaveLength(3);
        for (const size of sizes) {
            expect(Math.round(size.width)).toBe(595);
            expect(Math.round(size.height)).toBe(842);
        }
    });

    it("scales a differently sized letterhead onto the rendered page", async () => {
        const document = await pdf(1, [595, 842]);
        const stationery = await pdf(1, [612, 792]);

        const result = await applyLetterhead(document, { first: stationery });

        const [size] = await pageSizes(result);
        expect(Math.round(size?.width ?? 0)).toBe(595);
        expect(Math.round(size?.height ?? 0)).toBe(842);
    });

    it("reuses the first stationery for the following pages when only one is given", async () => {
        const document = await pdf(2);
        const stationery = await pdf(1);

        const result = await applyLetterhead(document, { first: stationery });

        expect(await pageSizes(result)).toHaveLength(2);
    });

    it("works with stationery for the following pages only", async () => {
        const document = await pdf(2);
        const stationery = await pdf(1);

        const result = await applyLetterhead(document, { following: stationery });

        expect(await pageSizes(result)).toHaveLength(2);
    });

    it("names the letterhead as the cause when its first page is unusable", async () => {
        const document = await pdf(1);
        // A document saved with no page loads back as one page without
        // contents — pdf-lib refuses to embed that.
        const empty = Buffer.from(await (await PDFDocument.create()).save());

        await expect(applyLetterhead(document, { first: empty }))
            .rejects.toThrow(/letterhead pdf has no usable first page/);
    });
});
