import { describe, expect, it } from "@jest/globals";
import { pageSizeCss } from "./pageSize.js";
import { renderTemplate } from "./render.js";

/**
 * @file Specs of the page size: a template names its paper ("A6"), and the print gets a size
 * Chromium understands. Chromium only knows a few paper names and prints everything else on its
 * default paper without a word.
 */
describe("page size of a template", () => {

    it("keeps the names Chromium knows and explicit sizes", () => {
        expect(pageSizeCss("A4")).toBe("A4");
        expect(pageSizeCss("A5 landscape")).toBe("A5 landscape");
        expect(pageSizeCss("Letter")).toBe("Letter");
        expect(pageSizeCss("210mm 297mm")).toBe("210mm 297mm");
        expect(pageSizeCss(undefined)).toBe("A4");
    });

    it("writes the other ISO papers as their size in mm", () => {
        expect(pageSizeCss("A6")).toBe("105mm 148mm");
        expect(pageSizeCss("a7")).toBe("74mm 105mm");
        expect(pageSizeCss("A0")).toBe("841mm 1189mm");
        expect(pageSizeCss("B6")).toBe("125mm 176mm");
        expect(pageSizeCss(" A6 ")).toBe("105mm 148mm");
    });

    it("turns such a paper on its side for landscape", () => {
        expect(pageSizeCss("A6 landscape")).toBe("148mm 105mm");
        expect(pageSizeCss("A6 portrait")).toBe("105mm 148mm");
    });

    it("leaves what it does not know to Chromium", () => {
        expect(pageSizeCss("A11")).toBe("A11");
        expect(pageSizeCss("poster")).toBe("poster");
    });

    it("reaches the @page rule of a rendered document", async () => {
        const html = await renderTemplate({ page: { size: "A6" }, blocks: [{ type: "text", value: "Ticket" }] }, { data: {} });
        expect(html).toContain("size: 105mm 148mm;");
    });
});
