import { beforeAll, describe, expect, it } from "@jest/globals";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_TEMPLATES, GERMAN_TEMPLATES } from "./defaultTemplates.js";

/**
 * @file Renders the default invoice template and its German version to html with the pdf app's own
 * renderer and sample data, the way the pdf app does it before Chromium prints the html. The renderer is read from the
 * pdf app's sources next to this app (apps/herp-apps/pdf). It is loaded at runtime, because it is
 * no dependency of this app; without the pdf app's sources the spec is skipped.
 */

/** The part of the pdf app's render.ts this spec calls. */
interface IRenderOptions {
    data?: unknown;
    scopes?: Record<string, unknown>;
    /** The texts typed into the slots of the preview, by slot. */
    overrides?: Record<string, string>;
    /** The preview: slots are marked editable. */
    editable?: boolean;
}
type RenderTemplate = (template: unknown, options: IRenderOptions) => Promise<string>;

const RENDERER = resolve(process.cwd(), "../pdf/src/template/render.ts");
const describeRender = existsSync(RENDERER) ? describe : describe.skip;

const template = DEFAULT_TEMPLATES.find((entry) => entry.key === "invoice")?.document;

const eur = (amount: number) => ({ amount, unit: "EUR" });
/** A day as the template prints it (locale en-GB, format date). */
const day = (value: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "numeric", year: "numeric" }).format(new Date(value));
const money = (amount: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR" }).format(amount);

const SELLER = {
    partyName: "Print & Paper GmbH",
    partyAddressLine1: "Werkstraße 5",
    partyPostalCode: "86381",
    partyCity: "Krumbach",
    partyCountryCode: "DE",
    partyVatId: "DE123456789",
    sellerTaxNumber: "151/815/08156",
    sellerRegistrationId: "HRB 12345, Amtsgericht Memmingen",
    sellerLegalInfo: "Managing director: Erika Muster",
    partyContactName: "Max Beispiel",
    partyPhone: "+49 8282 1234",
    partyEmail: "billing@print-paper.example",
    bankName: "Sparkasse Günzburg-Krumbach",
    bankIban: "DE02 7205 1840 0000 1234 56",
    bankBic: "BYLADEM1GZK",
    bankAccountHolder: "Print & Paper GmbH",
};

const GIROCODE = "BCD\n002\n1\nSCT\nBYLADEM1GZK\nPrint & Paper GmbH\nDE02720518400000123456\nEUR1269.60\n\n\nInvoice R-2026-0042";

function position(values: Record<string, unknown>): Record<string, unknown> {
    return { priceBase: 1, lineDiscounts: [], ...values };
}

/** The fields of the invoice record itself; every other value of a fixture belongs to its document. */
const RECORD_KEYS = new Set(["_hid", "invoiceNumber", "invoiceType", "invoiceDate"]);
/** The values of the document's totals. */
const TOTAL_KEYS = new Set(["lineTotal", "chargeTotal", "allowanceTotal", "netTotal", "taxTotal", "grossTotal", "prepaidAmount", "roundingAmount", "payableAmount"]);

/**
 * An invoice record as herp stores it, from a fixture written flat: number, type and date stay on the
 * record, the rest goes into its document with the seller, the totals grouped.
 */
function issued(flat: Record<string, unknown>): Record<string, unknown> {
    const record: Record<string, unknown> = {};
    const document: Record<string, unknown> = { seller: SELLER };
    const totals: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(flat)) {
        if (RECORD_KEYS.has(key)) record[key] = value;
        else if (TOTAL_KEYS.has(key)) totals[key] = value;
        else document[key] = value;
    }
    return { ...record, document: { ...document, totals } };
}

const INVOICE = issued({
    _hid: "Content__invoice__invoice.6b0000000000000000000042",
    invoiceNumber: "R-2026-0042",
    invoiceType: "invoice",
    invoiceDate: "2026-12-07",
    serviceDate: "2026-12-03",
    dueDate: "2026-12-21",
    currency: "EUR",
    priceMode: "net",
    buyer: {
        partyName: "Muster Druck AG",
        partyContactName: "Accounts payable",
        partyAddressLine1: "Hauptstraße 1",
        partyPostalCode: "10115",
        partyCity: "Berlin",
        partyCountryCode: "DE",
        partyCustomerNumber: "K-1001",
        partyBuyerReference: "04011000-12345-06",
    },
    customerOrderNumber: "PO-77",
    deliveryNoteNumbers: "LS-501, LS-502",
    introText: "We invoice our deliveries as follows.",
    lines: [
        position({ positionNumber: 1, sku: "4711", itemName: "Labels 60 x 127 mm", itemDescription: "Material: foil\nPrinted on the back", quantity: 1500, unit: "piece", priceBase: 1000, unitPrice: 600, lineDiscounts: [{ lineDiscountPercent: 0.1, lineDiscountAmount: eur(90) }], lineNet: eur(810), positionTax: { vatCategory: "S", vatRate: 0.19, taxKey: "19%" }, deliveryNoteNumber: "LS-501" }),
        position({ positionNumber: 2, itemName: "Proof copy", quantity: 2, unit: "piece", unitPrice: 95, lineNet: eur(190), positionTax: { vatCategory: "S", vatRate: 0.19 } }),
        position({ positionNumber: 3, sku: "B-12", itemName: "Booklet", quantity: 10, unit: "piece", unitPrice: 10, lineNet: eur(100), positionTax: { vatCategory: "S", vatRate: 0.07, taxKey: "7%" } }),
    ],
    charges: [
        { chargeKind: "charge", chargeReason: "Postage", chargeAmount: eur(20), vatCategory: "S", vatRate: 0.19 },
        { chargeKind: "allowance", chargeReason: "Loyalty discount", chargeAmount: eur(20), vatCategory: "S", vatRate: 0.19 },
    ],
    lineTotal: eur(1100),
    netTotal: eur(1100),
    taxBreakdown: [
        { vatCategory: "S", vatRate: 0.19, breakdownTaxable: eur(1000), breakdownTax: eur(190) },
        { vatCategory: "S", vatRate: 0.07, breakdownTaxable: eur(100), breakdownTax: eur(7) },
    ],
    taxTotal: eur(197),
    grossTotal: eur(1297),
    payableAmount: eur(1297),
    paymentTerms: {
        paymentMeans: "sepaCreditTransfer",
        paymentTermsText: "Payable within 14 days without deduction.",
        paymentDueDays: 14,
        paymentDiscounts: [{ discountDays: 7, discountPercent: 0.02 }],
    },
    invoiceNote: "Please state the invoice number with your payment.",
});

const CREDIT_NOTE = issued({
    _hid: "Content__invoice__invoice.6b0000000000000000000043",
    invoiceNumber: "G-2026-0003",
    invoiceType: "creditNote",
    invoiceDate: "2026-12-09",
    serviceDate: "2026-12-03",
    priceMode: "gross",
    buyer: {
        partyName: "Imprimerie Lumière SARL",
        partyAddressLine1: "12 rue de la Paix",
        partyPostalCode: "75002",
        partyCity: "Paris",
        partyCountryCode: "FR",
        partyVatId: "FR40303265045",
    },
    precedingInvoice: { precedingInvoiceNumber: "R-2026-0040", precedingInvoiceDate: "2026-11-30" },
    lines: [
        position({ positionNumber: 1, sku: "4711", itemName: "Labels 60 x 127 mm", quantity: 500, unit: "piece", unitPrice: 0.5, lineNet: eur(250), positionTax: { vatCategory: "K", vatRate: 0, taxKey: "EU0", exemptionReason: "Tax-free intra-community supply" } }),
    ],
    charges: [],
    lineTotal: eur(250),
    netTotal: eur(250),
    taxBreakdown: [
        { vatCategory: "K", vatRate: 0, breakdownTaxable: eur(250), breakdownTax: eur(0), exemptionReason: "Tax-free intra-community supply" },
    ],
    grossTotal: eur(250),
    payableAmount: eur(250),
});

/** The html of a block with this class, up to the end of its first table, list or address. */
function section(html: string, className: string): string {
    const start = html.indexOf(`${className}"`);
    if (start < 0) throw new Error(`no block with the class ${className}`);
    const rest = html.slice(start);
    const end = /<\/table>|<\/div><\/div>/.exec(rest);
    return rest.slice(0, end ? end.index : undefined);
}

/** The printed text of the document: tags, the stylesheet and the page rules left out. */
function printed(html: string): string {
    return html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, "\n");
}

describeRender("the invoice template rendered by the pdf app", () => {
    let render: RenderTemplate;

    beforeAll(async () => {
        const module = (await import(RENDERER)) as { renderTemplate: RenderTemplate };
        render = module.renderTemplate;
    });

    const html = (record: unknown, payment: string): Promise<string> =>
        render(template, { data: record, scopes: { payment: { text: payment, reason: "" } } });

    it("prints the title by type with the number, and the meta data with formatted dates", async () => {
        const output = await html(INVOICE, GIROCODE);

        expect(section(output, "document-title")).toContain("<div>Invoice</div><div>R-2026-0042</div>");
        expect(output).toContain(`Date: ${day("2026-12-07")}`);
        expect(output).toContain(`Delivery date: ${day("2026-12-03")}`);
        expect(output).toContain("Customer no.: K-1001");
        expect(output).toContain("Your order no.: PO-77");
        expect(output).toContain("Delivery notes: LS-501, LS-502");
        expect(output).toContain("Buyer reference: 04011000-12345-06");
        // What the invoice does not have leaves no label behind.
        expect(output).not.toContain("Service period:");
        expect(output).not.toContain("Preceding invoice");
        expect(output).not.toContain("Your VAT ID:");
        expect(output).not.toContain("Delivery address:");
    });

    it("puts the seller's line above the buyer in the window, without the country of a domestic buyer", async () => {
        const output = await html(INVOICE, GIROCODE);

        expect(output).toContain("Print &amp; Paper GmbH · Werkstraße 5 · 86381 Krumbach");
        const window = section(output, "window");
        expect(window).toContain("<div>Muster Druck AG</div><div>Accounts payable</div><div>Hauptstraße 1</div><div>10115 Berlin</div>");
        expect(window).not.toContain("DE");
    });

    it("prints the positions with article number, price base, discount, VAT key and net amount", async () => {
        const output = await html(INVOICE, GIROCODE);
        const items = section(output, "items");

        expect(items).toContain("Labels 60 x 127 mm");
        expect(items).toContain("Art. no. 4711");
        expect(items).toContain("Material: foil<br>Printed on the back");
        expect(items).toContain("Delivery note LS-501");
        expect(items).toContain("1,500");
        expect(items).toContain(">pc<");
        expect(items).toContain(money(600));
        expect(items).toContain("per 1000");
        expect(items).toContain("excl. VAT");
        expect(items).toContain("10%");
        expect(items).toContain(money(90));
        expect(items).toContain("19%");
        expect(items).toContain("7%");
        expect(items).toContain(money(810));
        // The second position has no article number and a price per 1: neither line is printed.
        expect(items.match(/Art\. no\./g)).toHaveLength(2);
        expect(items.match(/per \d/g)).toHaveLength(1);
        // Without a tax key the rate is printed.
        const proof = items.slice(items.indexOf("Proof copy"));
        expect(proof.slice(0, proof.indexOf("</tr>"))).toContain("19%");
    });

    it("prints the charges, the totals with the VAT per rate and the amount due", async () => {
        const output = await html(INVOICE, GIROCODE);
        const text = printed(output);

        expect(section(output, "subtotal")).toContain(`Total of positions</td><td style="text-align:right">${money(1100)}`);
        const charges = section(output, "charges");
        expect(charges).toContain("plus</div><div>Postage");
        expect(charges).toContain("less</div><div>Loyalty discount");
        expect(text).toContain(`VAT 19% on ${money(1000)}`);
        expect(text).toContain(`VAT 7% on ${money(100)}`);
        const summary = section(output, "summary");
        expect(summary).toContain(`Net total</td><td style="text-align:right">${money(1100)}`);
        expect(summary).toContain(`<tr class="strong"><td>Total</td><td style="text-align:right">${money(1297)}`);
        expect(summary).toContain(`<tr class="strong"><td>Amount due</td><td style="text-align:right">${money(1297)}`);
        // Nothing paid in advance: the row is there without a value, the stylesheet leaves it out.
        expect(summary).toContain("<td>Paid in advance</td><td style=\"text-align:right\"></td>");
    });

    it("prints the payment terms, the cash discount, the due date and the notes", async () => {
        const output = await html(INVOICE, GIROCODE);

        expect(output).toContain("Payable within 14 days without deduction.");
        expect(section(output, "discounts")).toContain("2%</div><div>cash discount if paid within 7 days");
        expect(output).toContain(`Due date: ${day("2026-12-21")}`);
        expect(output).not.toContain("mandate reference");
        expect(output).toContain("We invoice our deliveries as follows.");
        expect(output).toContain("Please state the invoice number with your payment.");
    });

    it("prints what is typed into the intro and the closing slot of the preview", async () => {
        const options = { data: INVOICE, scopes: { payment: { text: GIROCODE, reason: "" } } };

        const typed = await render(template, { ...options, overrides: { intro: "As agreed by phone.", closing: "Thank you for your order." } });
        expect(typed).toContain("As agreed by phone.");
        expect(typed).not.toContain("We invoice our deliveries as follows.");
        expect(typed).toContain("Thank you for your order.");

        // Nothing typed: the intro is the stored one, the closing text is an empty slot the preview offers.
        const preview = await render(template, { ...options, editable: true });
        expect(preview).toContain(`data-slot="intro" contenteditable="true">We invoice our deliveries as follows.</div>`);
        expect(preview).toContain(`data-slot="closing" contenteditable="true"></div>`);
    });

    it("prints the bank details with the GiroCode next to them after the payment terms", async () => {
        const output = await html(INVOICE, GIROCODE);
        const payment = output.slice(output.indexOf("payment\""), output.indexOf("seller-footer\""));

        expect(payment).toContain("Payable within 14 days without deduction.");
        for (const line of ["Bank details", "Sparkasse Günzburg-Krumbach", "IBAN: DE02 7205 1840 0000 1234 56", "BIC: BYLADEM1GZK", "Account holder: Print &amp; Paper GmbH"]) {
            expect(payment).toContain(line);
        }
        // Bank details, then the 26 mm code, then its caption.
        const code = payment.indexOf("width:26mm;height:26mm");
        expect(code).toBeGreaterThan(payment.indexOf("BIC: BYLADEM1GZK"));
        expect(payment.indexOf("<svg")).toBeGreaterThan(code);
        expect(payment.indexOf("Pay with your banking app")).toBeGreaterThan(payment.indexOf("</svg>"));
    });

    it("prints the seller's address, contact and legal data in the footer", async () => {
        const output = await html(INVOICE, GIROCODE);
        const footer = output.slice(output.indexOf("seller-footer\""));

        for (const line of [
            "Print &amp; Paper GmbH<br>Werkstraße 5<br>86381 Krumbach<br>DE", "Contact: Max Beispiel", "Phone: +49 8282 1234",
            "Email: billing@print-paper.example", "VAT ID: DE123456789", "Tax no.: 151/815/08156",
            "Register: HRB 12345, Amtsgericht Memmingen", "Managing director: Erika Muster",
        ]) {
            expect(footer).toContain(line);
        }
        // The running footer names the document on every page.
        expect(output).toContain("@bottom-left { content: \"No. R-2026-0042\"");
    });

    it("leaves no unresolved binding and no undefined value on the page", async () => {
        for (const record of [INVOICE, CREDIT_NOTE]) {
            const text = printed(await html(record, ""));
            expect(text).not.toMatch(/undefined|null|NaN|\{\{|\}\}/);
        }
    });

    it("prints a credit note with its preceding invoice, the foreign buyer and the exemption reason, without a GiroCode", async () => {
        const output = await html(CREDIT_NOTE, "");

        expect(section(output, "document-title")).toContain("<div>Credit note</div><div>G-2026-0003</div>");
        expect(output).toContain("Preceding invoice: R-2026-0040");
        expect(output).toContain(`Preceding invoice date: ${day("2026-11-30")}`);
        expect(output).toContain("Your VAT ID: FR40303265045");
        expect(section(output, "window")).toContain("<div>75002 Paris</div><div>FRANCE</div>");
        expect(section(output, "items")).toContain("EU0");
        expect(section(output, "items")).toContain("incl. VAT");
        expect(printed(output)).toContain(`VAT 0% on ${money(250)}`);
        expect(section(output, "tax-notes")).toContain("Tax-free intra-community supply");
        // An empty code text draws no code, and the stylesheet hides the caption without it.
        expect(output).not.toContain("<svg");
        expect(output).not.toContain("Due date:");
    });

    it("titles every type of invoice", async () => {
        const titles: Record<string, string> = {
            invoice: "Invoice",
            creditNote: "Credit note",
            correction: "Corrected invoice",
            prepayment: "Prepayment invoice",
            partial: "Partial invoice",
        };
        for (const [type, title] of Object.entries(titles)) {
            const output = await html({ ...INVOICE, invoiceType: type }, "");
            expect(section(output, "document-title")).toContain(`<div>${title}</div>`);
        }
    });
});

describeRender("the German invoice template rendered by the pdf app", () => {
    let render: RenderTemplate;

    beforeAll(async () => {
        const module = (await import(RENDERER)) as { renderTemplate: RenderTemplate };
        render = module.renderTemplate;
    });

    const german = GERMAN_TEMPLATES.find((entry) => entry.key === "invoice")?.document;
    const html = (record: unknown, payment: string): Promise<string> =>
        render(german, { data: record, scopes: { payment: { text: payment, reason: "" } } });
    /** A day, an amount and a rate as the German template prints them (locale de-DE). */
    const tag = (value: string) => new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", year: "numeric" }).format(new Date(value));
    const euro = (amount: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(amount);
    const rate = (value: number) => new Intl.NumberFormat("de-DE", { style: "percent", maximumFractionDigits: 2 }).format(value);

    it("prints the title, the meta data and the positions in German, with German dates and numbers", async () => {
        const output = await html(INVOICE, GIROCODE);

        expect(section(output, "document-title")).toContain("<div>Rechnung</div><div>R-2026-0042</div>");
        expect(output).toContain(`Datum: ${tag("2026-12-07")}`);
        expect(output).toContain(`Lieferdatum: ${tag("2026-12-03")}`);
        expect(output).toContain("Kundennr.: K-1001");
        expect(output).toContain("Ihre Bestellnr.: PO-77");
        expect(output).toContain("Lieferscheine: LS-501, LS-502");
        const items = section(output, "items");
        for (const text of ["Einzelpreis", "Menge", "Art.-Nr. 4711", "Lieferschein LS-501", "1.500", ">Stk.<", euro(600), "je 1000", "zzgl. USt.", rate(0.1), euro(810)]) {
            expect(items).toContain(text);
        }
        expect(items.match(/Art\.-Nr\./g)).toHaveLength(2);
        expect(items.match(/je \d/g)).toHaveLength(1);
    });

    it("prints the totals, the payment and the footer in German", async () => {
        const output = await html(INVOICE, GIROCODE);
        const text = printed(output);

        expect(section(output, "charges")).toContain("zzgl.</div><div>Postage");
        expect(section(output, "charges")).toContain("abzgl.</div><div>Loyalty discount");
        expect(text).toContain(`USt. ${rate(0.19)} auf ${euro(1000)}`);
        const summary = section(output, "summary");
        expect(summary).toContain(`Nettobetrag</td><td style="text-align:right">${euro(1100)}`);
        expect(summary).toContain(`<tr class="strong"><td>Gesamtbetrag</td><td style="text-align:right">${euro(1297)}`);
        expect(summary).toContain(`<tr class="strong"><td>Zahlbetrag</td><td style="text-align:right">${euro(1297)}`);
        expect(section(output, "discounts")).toContain(`${rate(0.02)}</div><div>Skonto bei Zahlung innerhalb von 7 Tagen`);
        expect(output).toContain(`Fällig am: ${tag("2026-12-21")}`);
        for (const line of ["Bankverbindung", "Kontoinhaber: Print &amp; Paper GmbH", "Mit der Banking-App bezahlen", "Ansprechpartner: Max Beispiel", "Telefon: +49 8282 1234", "E-Mail: billing@print-paper.example", "USt-IdNr.: DE123456789", "Steuernr.: 151/815/08156", "Registereintrag: HRB 12345, Amtsgericht Memmingen"]) {
            expect(output).toContain(line);
        }
        expect(output).toContain("@bottom-left { content: \"Nr. R-2026-0042\"");
    });

    it("prints a credit note with the preceding invoice, the foreign country and the gross price in German", async () => {
        const output = await html(CREDIT_NOTE, "");

        expect(section(output, "document-title")).toContain("<div>Gutschrift</div><div>G-2026-0003</div>");
        expect(output).toContain("Bezug auf Rechnung: R-2026-0040");
        expect(output).toContain(`Rechnung vom: ${tag("2026-11-30")}`);
        expect(output).toContain("Ihre USt-IdNr.: FR40303265045");
        expect(section(output, "window")).toContain("<div>75002 Paris</div><div>FRANKREICH</div>");
        expect(section(output, "items")).toContain("inkl. USt.");
    });

    it("leaves no English label and no unresolved binding on the page", async () => {
        for (const [record, payment] of [[INVOICE, GIROCODE], [CREDIT_NOTE, ""]] as const) {
            const text = printed(await html(record, payment));
            expect(text).not.toMatch(/undefined|null|NaN|\{\{|\}\}/);
            for (const english of ["Date:", "Customer no.", "Unit price", "Net total", "Amount due", "Due date", "Bank details", "Page ", "per 1000", "Art. no.", "excl. VAT", "incl. VAT", "Credit note", "FRANCE"]) {
                expect(text).not.toContain(english);
            }
        }
    });
});
