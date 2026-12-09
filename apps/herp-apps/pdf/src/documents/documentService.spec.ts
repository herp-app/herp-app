import { describe, expect, it } from "@jest/globals";
import { PDFArray, PDFDict, PDFDocument, PDFName, rgb } from "pdf-lib";
import type { IDocumentSource } from "./documentService.js";
import type { IPdfTemplate } from "../template/types.js";
import type { IPdfRenderer } from "../pdf/gotenberg.js";
import { DocumentService, templateIssues } from "./documentService.js";

/**
 * @file Specs of the document pipeline without a container: Gotenberg is
 * faked, everything around it (template lookup, registry check, inlined
 * images, letterhead) is the real thing.
 */
describe("DocumentService", () => {

    async function pdfBytes(pages = 1): Promise<Buffer> {
        const document = await PDFDocument.create();
        for (let index = 0; index < pages; index += 1) {
            document.addPage([595, 842]).drawRectangle({ x: 5, y: 5, width: 5, height: 5, color: rgb(0, 0, 0) });
        }
        return Buffer.from(await document.save());
    }

    function source(overrides: Partial<IDocumentSource> = {}): IDocumentSource {
        return {
            template: async () => ({ blocks: [{ type: "text", value: "Offer {{context(record:/number;)}}" }] }) as IPdfTemplate,
            stationery: async () => undefined,
            asset: async () => undefined,
            ...overrides,
        };
    }

    /** A render backend that hands back prepared bytes and records the html. */
    function renderer(pdf: Buffer): IPdfRenderer & { html?: string } {
        const backend: IPdfRenderer & { html?: string } = {
            render: async (html) => { backend.html = html; return pdf; },
        };
        return backend;
    }

    const unusedRenderer: IPdfRenderer = { render: async () => { throw new Error("not expected"); } };

    it("renders the html the pdf is printed from", async () => {
        const service = new DocumentService(source(), unusedRenderer);

        const html = await service.html({ template: { key: "offer" }, data: { number: "A-1" } });

        expect(html).toContain("Offer A-1");
        expect(html).not.toContain("contenteditable");
    });

    it("marks slots editable for the preview", async () => {
        const service = new DocumentService(source({
            template: async () => ({ blocks: [{ type: "text", value: "x", slot: "intro" }] }),
        }), unusedRenderer);

        const html = await service.html({ template: { key: "offer" } }, { editable: true });

        expect(html).toContain(`data-slot="intro" contenteditable="true"`);
    });

    it("inlines asset bytes as a data uri", async () => {
        const service = new DocumentService(source({
            template: async () => ({ blocks: [{ type: "image", asset: "Content__system__assets.9", preview: true }] }),
            asset: async (hid, preview) => preview
                ? { data: Buffer.from("PNGDATA"), contentType: "image/png" }
                : undefined,
        }), unusedRenderer);

        const html = await service.html({ template: { key: "offer" } });

        expect(html).toContain(`data:image/png;base64,${Buffer.from("PNGDATA").toString("base64")}`);
    });

    it("hands the rendered html to gotenberg and lays the stationery under it", async () => {
        const stationery = await pdfBytes(1);
        const backend = renderer(await pdfBytes(2));
        const service = new DocumentService(source({
            template: async () => ({
                page: { stationery: "default" },
                blocks: [{ type: "text", value: "Offer" }],
            }),
            stationery: async () => ({ first: { asset: "Content__system__assets.1" }, following: {} }),
            asset: async () => ({ data: stationery, contentType: "application/pdf" }),
        }), backend);

        const pdf = await service.pdf({ template: { key: "offer" } });

        expect(backend.html).toContain("Offer");
        const result = await PDFDocument.load(pdf);
        expect(result.getPageCount()).toBe(2);
    });

    it("makes the document PDF/A with its attachments after the stationery is laid under it", async () => {
        const stationery = await pdfBytes(1);
        const service = new DocumentService(source({
            template: async () => ({ page: { stationery: "default" }, blocks: [{ type: "text", value: "Invoice" }] }),
            stationery: async () => ({ first: { asset: "Content__system__assets.1" }, following: {} }),
            asset: async () => ({ data: stationery, contentType: "application/pdf" }),
        }), renderer(await pdfBytes(2)));

        const pdf = await service.pdf({ template: { key: "invoice" } }, {
            pdfa: "PDF/A-3b",
            title: "Invoice RE-1",
            attachments: [{ filename: "factur-x.xml", data: Buffer.from("<x/>"), mimeType: "text/xml", relationship: "Alternative" }],
        });

        const result = await PDFDocument.load(pdf, { updateMetadata: false });
        expect(result.getPageCount()).toBe(2);
        expect(result.catalog.lookup(PDFName.of("OutputIntents"), PDFArray).size()).toBe(1);
        expect(result.catalog.lookup(PDFName.of("AF"), PDFArray).lookup(0, PDFDict).get(PDFName.of("AFRelationship")))
            .toBe(PDFName.of("Alternative"));
        expect(result.getTitle()).toBe("Invoice RE-1");
    });

    it("returns gotenberg's bytes untouched with a title but nothing else to add", async () => {
        const rendered = await pdfBytes(1);
        const service = new DocumentService(source(), renderer(rendered));

        expect(await service.pdf({ template: { key: "offer" } }, { title: "Offer" })).toBe(rendered);
    });

    it("returns gotenberg's bytes untouched when the template has no letterhead", async () => {
        const rendered = await pdfBytes(1);
        const service = new DocumentService(source(), renderer(rendered));

        const pdf = await service.pdf({ template: { key: "offer" } });

        expect(pdf).toBe(rendered);
    });

    it("previews with page 1's stationery as a picture", async () => {
        const rasterized: Buffer[] = [];
        const service = new DocumentService(source({
            template: async () => ({ page: { stationery: "default" }, blocks: [{ type: "text", value: "x", slot: "intro" }] }),
            stationery: async () => ({ first: { asset: "Content__system__assets.1" }, following: {} }),
            asset: async () => ({ data: Buffer.from("%PDF stationery"), contentType: "application/pdf" }),
        }), unusedRenderer, async (pdf) => { rasterized.push(pdf); return Buffer.from("PNG"); });

        const preview = await service.preview({ template: { key: "offer" } });

        expect(preview.html).toContain(`contenteditable="true"`);
        expect(preview.letterhead).toBe(`data:image/png;base64,${Buffer.from("PNG").toString("base64")}`);
        expect(rasterized[0]?.toString()).toBe("%PDF stationery");
    });

    it("still previews the texts when the letterhead cannot be shown, and says why", async () => {
        const service = new DocumentService(source({
            template: async () => ({ page: { stationery: "default" }, blocks: [] }),
            stationery: async () => ({ first: { asset: "Content__system__assets.404" }, following: {} }),
            asset: async () => undefined,
        }), unusedRenderer, async () => Buffer.from("PNG"));

        const preview = await service.preview({ template: { key: "offer" } });

        expect(preview.letterhead).toBeUndefined();
        expect(preview.warning).toMatch(/Content__system__assets.404 could not be read/);
    });

    it("finds nothing in a template that renders as written", () => {
        expect(templateIssues({ styles: { meta: {} }, blocks: [{ type: "text", style: "meta", value: "x" }, { type: "spacer", height: 4 }] })).toEqual([]);
    });

    it("previews a template with issues anyway, and names them", async () => {
        const service = new DocumentService(source({
            template: async () => ({ blocks: [{ type: "text", value: "Offer", style: "headline" }, { type: "spacer" }] }) as IPdfTemplate,
        }), unusedRenderer);

        const preview = await service.preview({ template: { key: "offer" } });

        expect(preview.html).toContain("Offer");
        expect(preview.warning).toBeUndefined();
        expect(preview.issues).toEqual([
            `blocks[0].style names no style of the document ("headline")`,
            "blocks[1].height is required",
        ]);
    });

    it("fails when the letterhead cannot be read instead of printing on white paper", async () => {
        const service = new DocumentService(source({
            template: async () => ({ page: { stationery: "default" }, blocks: [] }),
            stationery: async () => ({ first: { asset: "Content__system__assets.404" }, following: {} }),
            asset: async () => undefined,
        }), renderer(await pdfBytes(1)));

        await expect(service.pdf({ template: { key: "offer" } }))
            .rejects.toThrow(/letterhead asset Content__system__assets.404 could not be read/);
    });

    describe("dates", () => {

        const dated = (locale: string): IPdfTemplate => ({
            locale,
            blocks: [{ type: "text", value: "{{context(record:/date;)}}", format: "date" }],
        });

        it("prints a date in the pattern the translation of the template's language sets", async () => {
            const asked: string[] = [];
            const service = new DocumentService(source({
                template: async () => dated("en-US"),
                datePattern: async (language) => { asked.push(language); return "MM/dd/yyyy"; },
            }), unusedRenderer);

            const html = await service.html({ template: { key: "offer" }, data: { date: "2026-12-03" } });

            expect(asked).toEqual(["en"]);
            expect(html).toContain("12/03/2026");
        });

        it("prints dd.MM.yyyy when the translation sets no pattern", async () => {
            const service = new DocumentService(source({
                template: async () => dated("de-DE"),
                datePattern: async () => undefined,
            }), unusedRenderer);

            const html = await service.html({ template: { key: "offer" }, data: { date: "2026-12-03" } });

            expect(html).toContain("03.12.2026");
        });

        it("prints dd.MM.yyyy when the translations cannot be read", async () => {
            const failing = new DocumentService(source({
                template: async () => dated("de-DE"),
                datePattern: async () => { throw new Error("herp is down"); },
            }), unusedRenderer);
            const without = new DocumentService(source({ template: async () => dated("de-DE") }), unusedRenderer);

            expect(await failing.html({ template: { key: "offer" }, data: { date: "2026-12-03" } })).toContain("03.12.2026");
            expect(await without.html({ template: { key: "offer" }, data: { date: "2026-12-03" } })).toContain("03.12.2026");
        });
    });
});
