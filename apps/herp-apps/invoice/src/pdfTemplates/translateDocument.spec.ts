import { describe, expect, it } from "@jest/globals";
import { printedTexts, translateDocument } from "./translateDocument.js";

/**
 * @file Specs of translateDocument: it swaps the printed texts of a block document for the texts of
 * a table and leaves bindings, data keys and the block structure as they are.
 */

const TEXTS: Record<string, string> = {
    "Date: ": "Datum: ",
    "Art. no. ": "Art.-Nr. ",
    "Invoice": "Rechnung",
    "Credit note": "Gutschrift",
    "FRANCE": "FRANKREICH",
    "Page ": "Seite ",
    "cash discount if paid within ": "Skonto bei Zahlung innerhalb von ",
    " days": " Tagen",
};

const DOCUMENT = {
    locale: "en-GB",
    currency: "EUR",
    data: { record: { label: "Invoice with its positions" } },
    page: { footer: [{ text: "Page {{page}} / {{pages}}", align: "left" }] },
    css: ".meta { color: black; }",
    blocks: [
        { type: "text", className: "meta", value: [{ text: "Date: " }, { text: "{{context(record:/invoiceDate;)}}", format: "date" }] },
        {
            type: "table",
            repeat: "{{context(record:/document/lines;)}}",
            columns: [
                {
                    label: "Invoice",
                    cell: [
                        { text: "Art. no. {{context(item:/sku;)}}", labels: { "Art. no. ": "" }, className: "sub" },
                        { text: "{{context(record:/invoiceType;)}}", labels: { invoice: "Invoice", creditNote: "Credit note" }, fallback: "Invoice" },
                        { text: "{{context(record:/buyer/partyCountryCode;)}}", labels: { DE: "", FR: "FRANCE" } },
                        { text: "cash discount if paid within {{context(item:/discountDays;)}} days" },
                    ],
                },
            ],
        },
    ],
};

describe("translateDocument", () => {

    const translated = translateDocument(DOCUMENT, TEXTS, "de-DE");

    it("sets the locale and translates the printed texts, around the bindings", () => {
        expect(translated.locale).toBe("de-DE");
        expect(translated.blocks).toEqual([
            { type: "text", className: "meta", value: [{ text: "Datum: " }, { text: "{{context(record:/invoiceDate;)}}", format: "date" }] },
            {
                type: "table",
                repeat: "{{context(record:/document/lines;)}}",
                columns: [
                    {
                        label: "Rechnung",
                        cell: [
                            { text: "Art.-Nr. {{context(item:/sku;)}}", labels: { "Art.-Nr. ": "" }, className: "sub" },
                            { text: "{{context(record:/invoiceType;)}}", labels: { invoice: "Rechnung", creditNote: "Gutschrift" }, fallback: "Rechnung" },
                            { text: "{{context(record:/buyer/partyCountryCode;)}}", labels: { DE: "", FR: "FRANKREICH" } },
                            { text: "Skonto bei Zahlung innerhalb von {{context(item:/discountDays;)}} Tagen" },
                        ],
                    },
                ],
            },
        ]);
        expect(translated.page).toEqual({ footer: [{ text: "Seite {{page}} / {{pages}}", align: "left" }] });
    });

    it("leaves the sources, the stylesheet and the currency as they are, and does not change the document it reads", () => {
        expect(translated.data).toEqual(DOCUMENT.data);
        expect(translated.css).toBe(DOCUMENT.css);
        expect(translated.currency).toBe("EUR");
        expect(DOCUMENT.locale).toBe("en-GB");
        expect(DOCUMENT.blocks[0]).toEqual({ type: "text", className: "meta", value: [{ text: "Date: " }, { text: "{{context(record:/invoiceDate;)}}", format: "date" }] });
    });

    it("translates only printed places: a class or a type that equals a text stays", () => {
        const document = { blocks: [{ type: "Invoice", className: "Invoice", value: "Invoice" }] };
        expect(translateDocument(document, TEXTS, "de-DE").blocks).toEqual([{ type: "Invoice", className: "Invoice", value: "Rechnung" }]);
    });
});

describe("printedTexts", () => {

    it("lists the printed texts with letters, without the bindings, the data keys and the sources", () => {
        expect(printedTexts(DOCUMENT).sort()).toEqual([
            " days", "Art. no. ", "Credit note", "Date: ", "FRANCE", "Invoice", "Page ", "cash discount if paid within ",
        ].sort());
    });
});
