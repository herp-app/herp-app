import { describe, expect, it } from "@jest/globals";
import type { IPdfTemplate } from "./types.js";
import { renderTemplate } from "./render.js";

/** Intl may use a narrow no-break space before the currency sign. */
const normalize = (value: string) => value.replace(/ | /g, " ");

/**
 * What a positions table needs beyond text: pictures with fallbacks, printed
 * words for position types, a row class per type, and a second source (the
 * totals node's positions) next to the record.
 */
describe("positions table", () => {

    const table: IPdfTemplate = {
        blocks: [{
            type: "table",
            repeat: "{{context(totals:/positions;)}}",
            rowClass: "{{context(item:/type;)}}",
            columns: [
                {
                    label: "Artikel",
                    cell: [
                        {
                            text: "{{context(item:/type;)}}",
                            labels: { alternate: "Alternativposition", optional: "Optional", primary: "" },
                            italic: true,
                        },
                        { text: "{{context(item:/title;)}}", fallback: ["{{context(item:/variant/title;)}}", "{{context(item:/product/title;)}}"], bold: true, slot: "title" },
                        {
                            image: "{{context(item:/positionImage;)}}",
                            fallback: ["{{context(item:/variant/previewImage;)}}", "{{context(item:/product/previewImage;)}}"],
                            width: 30,
                            preview: true,
                        },
                    ],
                },
                { label: "Gesamt", align: "right", cell: [{ text: "{{context(item:/display/totalPrice;)}}", format: "currency" }] },
            ],
        }],
    };

    const totals = {
        positions: [
            { _hid: "P.1", type: "primary", positionImage: "Content__system__assets.own", variant: { title: "Aufkleber 60x127", previewImage: "Content__system__assets.variant" }, display: { totalPrice: { amount: 127.66, unit: "EUR" } } },
            { _hid: "P.2", type: "alternate", variant: { previewImage: "Content__system__assets.variant2" }, product: { title: "Aufkleber" }, display: { totalPrice: { amount: 99, unit: "EUR" } } },
            { _hid: "P.3", type: "optional", product: { title: "Kleberücken", previewImage: "Content__system__assets.broken" }, display: { totalPrice: { amount: 5, unit: "EUR" } } },
        ],
    };

    const loadAsset = async (hid: string) =>
        hid.endsWith(".broken") ? undefined : `data:image/png;base64,${Buffer.from(hid).toString("base64")}`;
    const imageOf = (hid: string) => `data:image/png;base64,${Buffer.from(hid).toString("base64")}`;

    it("reads a second source handed in as a scope", async () => {
        const html = normalize(await renderTemplate(table, { scopes: { totals }, loadAsset }));

        expect(html).toContain("127,66 €");
        expect(html).toContain("99,00 €");
    });

    it("prints the position's own picture before the variant's", async () => {
        const html = await renderTemplate(table, { scopes: { totals }, loadAsset });
        const firstRow = /<tr class="row-primary">(.*?)<\/tr>/s.exec(html)?.[1] ?? "";

        expect(firstRow).toContain(imageOf("Content__system__assets.own"));
        expect(firstRow).not.toContain(imageOf("Content__system__assets.variant"));
    });

    it("falls back to the variant's picture, and skips one that cannot be read", async () => {
        const html = await renderTemplate(table, { scopes: { totals }, loadAsset });
        const second = /<tr class="row-alternate">(.*?)<\/tr>/s.exec(html)?.[1] ?? "";
        const third = /<tr class="row-optional">(.*?)<\/tr>/s.exec(html)?.[1] ?? "";

        expect(second).toContain(imageOf("Content__system__assets.variant2"));
        expect(third).not.toContain("<img");
    });

    it("takes the first title that is there — own, variant, product", async () => {
        const html = await renderTemplate(table, { scopes: { totals }, loadAsset });

        expect(html).toContain("Aufkleber 60x127");
        expect(html).toMatch(/row-alternate.*?>Aufkleber</s);
        expect(html).toContain("Kleberücken");
    });

    it("prints words for position types and hides the primary one", async () => {
        const html = await renderTemplate(table, { scopes: { totals }, loadAsset });

        expect(html).toContain("Alternativposition");
        expect(html).toContain("Optional");
        expect(html).not.toContain(">primary<");
    });

    it("keeps the title editable under the row's hid", async () => {
        const html = await renderTemplate(table, {
            scopes: { totals },
            loadAsset,
            editable: true,
            overrides: { "P.2.title": "Aufkleber matt" },
        });

        expect(html).toContain(`data-slot="P.1.title"`);
        expect(html).toContain("Aufkleber matt");
    });

    it("gives a cell part the template's css class", async () => {
        const html = await renderTemplate({
            blocks: [{ type: "table", repeat: "{{context(record:/rows;)}}", columns: [{ cell: [
                { text: "{{context(item:/mode;)}}", labels: { gross: "brutto", net: "netto" }, className: "price-mode" },
            ] }] }],
        }, { data: { rows: [{ mode: "gross" }] } });

        expect(html).toContain(`<div class="price-mode">brutto</div>`);
    });

    it("never lets a scope shadow the record", async () => {
        const html = await renderTemplate({
            blocks: [{ type: "text", value: "{{context(record:/number;)}}" }],
        }, { data: { number: "A-1" }, scopes: { record: { number: "forged" } } });

        expect(html).toContain("A-1");
        expect(html).not.toContain("forged");
    });

    it("turns a row class from data into a safe css token", async () => {
        const html = await renderTemplate({
            blocks: [{ type: "table", repeat: "{{context(record:/rows;)}}", rowClass: "{{context(item:/type;)}}", columns: [{ cell: [{ text: "x" }] }] }],
        }, { data: { rows: [{ type: `alt" onclick="x` }] } });

        expect(html).toContain(`<tr class="row-alt-onclick-x">`);
    });
});
