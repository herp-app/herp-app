import { describe, expect, it } from "@jest/globals";
import { renderTemplate } from "../template/render.js";
import { parseOverrides, previewDocument, serializeOverrides } from "./previewDocument.js";

describe("previewDocument", () => {

    async function preview() {
        const html = await renderTemplate({
            page: { size: "A4", margin: [20, 15, 32, 18], firstPage: { marginTop: 42 }, footer: [{ text: "HIS\nIBAN", align: "left" }] },
            css: "body { font-family: Roboto; } .intro { color: red; }",
            blocks: [{ type: "text", value: "Hallo", slot: "intro", className: "intro" }],
        }, { editable: true });
        return previewDocument(html);
    }

    it("puts the body on a page-sized sheet with the printed margins", async () => {
        const { css, markup } = await preview();

        expect(markup.startsWith(`<div class="page">`)).toBe(true);
        expect(css).toContain("width: 210mm");
        expect(css).toContain("padding: 20mm 15mm 32mm 18mm");
    });

    it("starts the sheet at page 1's own top margin, as printed over the letterhead", async () => {
        const { css } = await preview();

        expect(css).toContain(".page { padding-top: 42mm; }");
    });

    it("points the document's html/body rules at the sheet", async () => {
        const { css } = await preview();

        expect(css).toContain(".page { margin: 0; padding: 0; }");
        expect(css).toContain(".page { font-family: Helvetica");
        expect(css).toContain(".page { font-family: Roboto; }");
        expect(css).not.toMatch(/(^|[\s,}])body\s*\{/);
    });

    it("drops the print-only @page rules, margin boxes included", async () => {
        const { css } = await preview();

        expect(css).not.toContain("@page");
        expect(css).not.toContain("@bottom-left");
        expect(css).toContain(".intro { color: red; }");
    });

    it("keeps the editable slots and removes any script", async () => {
        const { markup } = previewDocument(`<html><body><div data-slot="intro" contenteditable="true">x</div><script>alert(1)</script></body></html>`);

        expect(markup).toContain(`data-slot="intro" contenteditable="true"`);
        expect(markup).not.toContain("<script");
    });

    it("lays page 1's stationery under the sheet at full width", () => {
        const { css } = previewDocument("<body>x</body>", "data:image/png;base64,AAAA");

        expect(css).toContain(`.page { background: #fff url("data:image/png;base64,AAAA") top left / 100% auto no-repeat; }`);
    });

    it("refuses anything but an inline image as the stationery", () => {
        const { css } = previewDocument("<body>x</body>", `https://evil.example/x.png") ; } body { color: red`);

        expect(css).not.toContain("evil.example");
    });

    it("reads an explicit page width", () => {
        const { css } = previewDocument(`<style>@page { size: 62mm 29mm; margin: 2mm 2mm 2mm 2mm; }</style><body>x</body>`);

        expect(css).toContain("width: 62mm");
        expect(css).toContain("padding: 2mm 2mm 2mm 2mm");
    });
});

describe("overrides as the field stores them", () => {

    it("round-trips edited texts", () => {
        const stored = serializeOverrides({ intro: "Hallo", "P.1.notes": "Zeile 1\nZeile 2" });

        expect(parseOverrides(stored)).toEqual({ intro: "Hallo", "P.1.notes": "Zeile 1\nZeile 2" });
    });

    it("stores nothing when nothing was edited", () => {
        expect(serializeOverrides({})).toBeNull();
    });

    it("reads an empty or broken value as no edits", () => {
        expect(parseOverrides(null)).toEqual({});
        expect(parseOverrides("")).toEqual({});
        expect(parseOverrides("{ broken")).toEqual({});
        expect(parseOverrides('{"intro": 3}')).toEqual({});
    });
});
