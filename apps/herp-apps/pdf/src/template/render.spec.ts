import { describe, expect, it } from "@jest/globals";
import type { IPdfTemplate } from "./types.js";
import { renderTemplate } from "./render.js";

/**
 * @file Specs of the PDF renderer — the one part that must never need a
 * container: html in, html out. Chromium only paginates what is decided here.
 */
describe("renderTemplate", () => {

    const inquiry = {
        _hid: "Content__ordermanagement__inquiry.1",
        inquiryNumber: "A-2635593",
        customer: { name: "Design3 GmbH", street: "Schaarsteinwegsbruecke 2", city: "20459 Hamburg" },
        positions: [
            { _hid: "Content__ordermanagement__inquiryPosition.1", position: "001", title: "Aufkleber hinterdruckt", notes: "Material: Folie\nGröße: 60x127mm", qty: 6, total: "107.28 €" },
            { _hid: "Content__ordermanagement__inquiryPosition.2", position: "002", title: "Kleberücken", notes: "", qty: 1, total: "10.00 €" },
        ],
    };

    const offer: IPdfTemplate = {
        page: { size: "A4", margin: [20, 20, 25, 20], firstPage: { marginTop: 90 }, footer: "Page {{page}} / {{pages}}" },
        blocks: [
            { type: "address", lines: ["{{context(record:/customer/name;)}}", "{{context(record:/customer/street;)}}", "{{context(record:/customer/zip;)}}", "{{context(record:/customer/city;)}}"] },
            { type: "text", value: "Unser Angebot Nr.: {{context(record:/inquiryNumber;)}}" },
            {
                type: "table",
                repeat: "{{context(record:/positions;)}}",
                columns: [
                    { label: "Position", width: 1, cell: [{ text: "{{context(item:/position;)}}" }] },
                    { label: "Artikel", width: 5, cell: [{ text: "{{context(item:/title;)}}", bold: true }, { text: "{{context(item:/notes;)}}", slot: "notes" }] },
                    { label: "Gesamt", width: 2, align: "right", cell: [{ text: "{{context(item:/total;)}}" }] },
                ],
            },
            { type: "totals", rows: [{ label: "Gesamt", value: "127.66 €", strong: true }] },
        ],
    };

    it("binds record scope and keeps the page setup in @page rules", async () => {
        const html = await renderTemplate(offer, { data: inquiry });

        expect(html).toContain("Unser Angebot Nr.: A-2635593");
        expect(html).toContain("size: A4");
        expect(html).toContain("margin: 20mm 20mm 25mm 20mm");
        expect(html).toContain("@page :first { margin-top: 90mm; }");
    });

    it("turns the footer's page counters into css counters", async () => {
        const html = await renderTemplate(offer, { data: inquiry });

        expect(html).toContain(`content: "Page " counter(page) " / " counter(pages) ""`);
    });

    it("places a multi-line footer in a page margin box, escaped as a css string", async () => {
        const html = await renderTemplate({
            page: { footer: [{ text: 'HIS "Print"\nIBAN DE78', align: "left", size: 7 }, { text: "{{page}}", align: "right" }] },
            blocks: [],
        });

        expect(html).toContain(`@bottom-left { content: "HIS \\"Print\\"\\A IBAN DE78"; white-space: pre-wrap; text-align: left;`);
        expect(html).toContain("font-size: 7pt");
        expect(html).toContain(`@bottom-right { content: "" counter(page) ""`);
    });

    it("drops empty address lines instead of leaving a gap in the window", async () => {
        const html = await renderTemplate(offer, { data: inquiry });
        const address = /<div class="address">(.*?)<\/div>/s.exec(html)?.[1] ?? "";

        expect(address).toBe("Design3 GmbH<br>Schaarsteinwegsbruecke 2<br>20459 Hamburg");
    });

    it("repeats rows with item scope and keeps the header repeating", async () => {
        const html = await renderTemplate(offer, { data: inquiry });

        expect(html).toContain("<thead>");
        expect(html).toContain("display: table-header-group");
        expect(html).toContain("break-inside: avoid");
        expect(html).toContain("Aufkleber hinterdruckt");
        expect(html).toContain("Kleberücken");
        const body = /<tbody>(.*?)<\/tbody>/s.exec(html)?.[1] ?? "";
        expect((body.match(/<tr>/g) ?? []).length).toBe(2);
    });

    it("keeps newlines of a description as line breaks", async () => {
        const html = await renderTemplate(offer, { data: inquiry });

        expect(html).toContain("Material: Folie<br>Größe: 60x127mm");
    });

    it("keys a row's slot by the row hid, so reordering cannot move an edited text", async () => {
        const html = await renderTemplate(offer, { data: inquiry });

        expect(html).toContain(`data-slot="Content__ordermanagement__inquiryPosition.1.notes"`);
    });

    it("lets an override win over the binding", async () => {
        const html = await renderTemplate(offer, {
            data: inquiry,
            overrides: { "Content__ordermanagement__inquiryPosition.1.notes": "Handgeschriebener Text" },
        });

        expect(html).toContain("Handgeschriebener Text");
        expect(html).not.toContain("Material: Folie");
    });

    it("marks slots editable only for the preview", async () => {
        const preview = await renderTemplate(offer, { data: inquiry, editable: true });
        const document = await renderTemplate(offer, { data: inquiry });

        expect(preview).toContain(`contenteditable="true"`);
        expect(document).not.toContain("contenteditable");
    });

    it("escapes data — a customer name is never markup", async () => {
        const html = await renderTemplate(offer, {
            data: { ...inquiry, customer: { name: "<script>alert(1)</script>" } },
        });

        expect(html).not.toContain("<script>alert(1)</script>");
        expect(html).toContain("&lt;script&gt;");
    });

    it("renders nothing for a repeat that resolved to no array", async () => {
        const html = await renderTemplate(offer, { data: { ...inquiry, positions: undefined } });

        expect(html).toContain("<tbody></tbody>");
    });

    it("draws a qr code of a bound value as inline svg in the given size", async () => {
        const template: IPdfTemplate = {
            blocks: [{ type: "qrCode", value: "{{context(record:/token;)}}", size: 40 }],
        };

        const html = await renderTemplate(template, { data: { token: "ticket-token-123" } });

        expect(html).toContain("<svg");
        expect(html).toContain("width:40mm;height:40mm");
        // The code is drawn, not printed as text.
        expect(html).not.toContain("ticket-token-123");
    });

    it("draws no qr code for an empty value", async () => {
        const template: IPdfTemplate = {
            blocks: [{ type: "qrCode", value: "{{context(record:/token;)}}" }],
        };

        const html = await renderTemplate(template, { data: {} });

        expect(html).not.toContain("<svg");
    });

    it("inlines an image as a data uri and survives a missing one", async () => {
        const template: IPdfTemplate = {
            blocks: [
                { type: "image", asset: "Content__system__assets.1", width: 30 },
                { type: "image", asset: "Content__system__assets.404", width: 30 },
            ],
        };

        const html = await renderTemplate(template, {
            loadAsset: async (hid) => hid.endsWith(".1") ? "data:image/png;base64,AAA" : undefined,
        });

        expect(html).toContain(`<img src="data:image/png;base64,AAA" style="width:30mm">`);
        expect((html.match(/<img/g) ?? []).length).toBe(1);
    });

    it("carries the template's own css and a block's class through", async () => {
        const html = await renderTemplate({
            css: ".totals td { padding: 3mm; }",
            blocks: [{ type: "text", value: "x", className: "intro" }],
        });

        expect(html).toContain(".totals td { padding: 3mm; }");
        expect(html).toContain(`class="block block-text intro"`);
    });

    it("gives a spacer its style and class like any other block, its height first", async () => {
        const html = await renderTemplate({
            styles: { wide: { spacing: 5 } },
            blocks: [{ type: "spacer", height: 4, style: "wide", className: "page-break" }, { type: "spacer", height: 8 }],
        });

        expect(html).toContain(`<div class="block block-spacer page-break" style="height:4mm;margin-bottom:5mm"></div>`);
        expect(html).toContain(`<div class="block block-spacer" style="height:8mm"></div>`);
    });

    it("fills a block with its style token's background", async () => {
        const html = await renderTemplate({ styles: { note: { background: "#eee" } }, blocks: [{ type: "text", style: "note", value: "x" }] });

        expect(html).toContain(`<div class="block block-text" style="background-color:#eee">x</div>`);
    });

    it("fails loudly on an unknown block type instead of dropping it", async () => {
        await expect(renderTemplate({ blocks: [{ type: "barcode" } as never] }))
            .rejects.toThrow(/Unknown block type "barcode"/);
    });

    it("refuses a block of another target, nested ones too", async () => {
        await expect(renderTemplate({ blocks: [{ type: "columns", columns: [{ blocks: [{ type: "markdown", body: "# Hallo" }] }] }] }))
            .rejects.toThrow(/"markdown" is not available for pdf/);
    });
});
