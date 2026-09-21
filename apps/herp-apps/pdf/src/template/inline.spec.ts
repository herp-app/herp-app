import { describe, expect, it } from "@jest/globals";
import { renderTemplate } from "./render.js";

/** Intl may use a narrow no-break space before the currency sign. */
const normalize = (value: string) => value.replace(/ | /g, " ");

describe("inline parts, fallbacks and repeated totals rows", () => {

    it("joins a label with a formatted value", async () => {
        const html = await renderTemplate({
            blocks: [{ type: "text", value: [{ text: "Angebot vom: " }, { text: "{{context(record:/offerDate;)}}", format: "date" }] }],
        }, { data: { offerDate: "2026-08-24" } });

        expect(html).toContain("Angebot vom: 24.8.2026");
    });

    it("drops the whole line when its bound parts are empty", async () => {
        const html = await renderTemplate({
            blocks: [{ type: "address", lines: [
                "Design3 GmbH",
                [{ text: "Kundennummer: " }, { text: "{{context(record:/customerNumber;)}}" }],
            ] }],
        }, { data: {} });

        const address = /<div class="address">(.*?)<\/div>/s.exec(html)?.[1];
        expect(address).toBe("Design3 GmbH");
    });

    it("joins street and number, and drops the line when both are missing", async () => {
        const template = {
            blocks: [{ type: "address" as const, lines: [
                [{ text: "{{context(record:/street;)}}" }, { text: " " }, { text: "{{context(record:/streetNumber;)}}" }],
            ] }],
        };

        expect(await renderTemplate(template, { data: { street: "Zur Schönhalde", streetNumber: "1" } }))
            .toContain("Zur Schönhalde 1");
        expect(/<div class="address">(.*?)<\/div>/s.exec(await renderTemplate(template, { data: {} }))?.[1]).toBe("");
    });

    it("prints the fallback when the value is empty", async () => {
        const html = await renderTemplate({
            blocks: [{
                type: "table",
                repeat: "{{context(record:/positions;)}}",
                columns: [{ label: "Artikel", cell: [{
                    text: "{{context(item:/variant/title;)}}",
                    fallback: "{{context(item:/product/title;)}}",
                    bold: true,
                }] }],
            }],
        }, { data: { positions: [
            { variant: { title: "Aufkleber 60x127" }, product: { title: "Aufkleber" } },
            { product: { title: "Kleberücken" } },
        ] } });

        expect(html).toContain("Aufkleber 60x127");
        expect(html).not.toContain(">Aufkleber<");
        expect(html).toContain("Kleberücken");
    });

    it("repeats a totals row per entry, one per tax rate", async () => {
        const html = normalize(await renderTemplate({
            blocks: [{ type: "totals", rows: [
                { label: "Summe Artikel (netto)", value: "{{context(record:/netTotal;)}}", format: "currency" },
                {
                    repeat: "{{context(record:/taxTotals;)}}",
                    label: [{ text: "Mehrwertsteuer " }, { text: "{{context(item:/rate;)}}", format: "percent" }],
                    value: "{{context(item:/tax;)}}",
                    format: "currency",
                },
                { label: "Gesamt", value: "{{context(record:/grossTotal;)}}", format: "currency", strong: true },
            ] }],
        }, { data: {
            netTotal: { amount: 107.28, unit: "EUR" },
            taxTotals: [{ rate: 0.19, net: { amount: 107.28, unit: "EUR" }, tax: { amount: 20.38, unit: "EUR" } }],
            grossTotal: { amount: 127.66, unit: "EUR" },
        } }));

        expect(html).toContain("<td>Summe Artikel (netto)</td><td style=\"text-align:right\">107,28 €</td>");
        expect(html).toContain("<td>Mehrwertsteuer 19 %</td><td style=\"text-align:right\">20,38 €</td>");
        expect(html).toContain("<tr class=\"strong\"><td>Gesamt</td><td style=\"text-align:right\">127,66 €</td>");
    });

    it("prints no tax row when there are no tax totals", async () => {
        const html = await renderTemplate({
            blocks: [{ type: "totals", rows: [
                { repeat: "{{context(record:/taxTotals;)}}", label: "Mehrwertsteuer", value: "{{context(item:/tax;)}}" },
            ] }],
        }, { data: { taxTotals: [] } });

        expect(html).toContain(`<table class="totals"></table>`);
    });
});
