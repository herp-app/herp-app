import { describe, expect, it } from "@jest/globals";
import type { IAppFileReference } from "herp-types";
import { registerEInvoiceNode } from "./eInvoiceNode.js";
import type { IEInvoiceHost, IEInvoiceInputs, IEInvoiceOutputs } from "./eInvoiceNode.js";

/**
 * @file Specs of the workflow node "eInvoice": what it hands the workflow for a valid and a blocked
 * invoice, and that it parks the XML as a file. It reads the invoice alone: the seller is part of the
 * invoice's document.
 */

type Execute = (request: { inputs: IEInvoiceInputs; config?: { profile?: string } }) => Promise<{ outputs: IEInvoiceOutputs }>;

function host() {
    let execute: Execute | undefined;
    const files: Array<{ data: Buffer; filename: string; contentType?: string }> = [];
    const fake: IEInvoiceHost = {
        node: (() => ({ onExecute: (callback: Execute) => { execute = callback; } })) as unknown as IEInvoiceHost["node"],
        file: async (data, options) => {
            files.push({ data, ...options });
            return { id: "file-1", filename: options.filename } as unknown as IAppFileReference;
        },
    };
    registerEInvoiceNode(fake);
    return { files, run: (request: Parameters<Execute>[0]) => execute!(request) };
}

const eur = (amount: number) => ({ amount, unit: "EUR" });
const seller = {
    partyName: "Print & Paper GmbH", partyAddressLine1: "Werkstraße 5", partyPostalCode: "86381", partyCity: "Krumbach", partyCountryCode: "DE",
    partyVatId: "DE123456789", partyContactName: "Max Beispiel", partyPhone: "+49 8282 1234", partyEmail: "billing@print-paper.example",
    bankIban: "DE02720518400000123456",
};
const document = {
    serviceDate: "2026-12-07", dueDate: "2026-12-21", currency: "EUR", seller,
    buyer: { partyName: "Muster AG", partyAddressLine1: "Hauptstraße 1", partyPostalCode: "10115", partyCity: "Berlin", partyCountryCode: "DE", partyEmail: "ap@muster.example" },
    totals: { lineTotal: eur(100), netTotal: eur(100), taxTotal: eur(19), grossTotal: eur(119), payableAmount: eur(119) },
    taxBreakdown: [{ vatCategory: "S", vatRate: 0.19, breakdownTaxable: eur(100), breakdownTax: eur(19) }],
    lines: [{ positionNumber: 1, itemName: "Flyer", quantity: 100, unit: "piece", unitPrice: 1, lineNet: eur(100), positionTax: { vatCategory: "S", vatRate: 0.19 } }],
};
const invoice = { invoiceNumber: "R-1", invoiceType: "invoice", invoiceDate: "2026-12-07", document };

describe("node eInvoice", () => {
    it("hands on the XML as text and as a parked file, the XMP and the attachment", async () => {
        const { run, files } = host();
        const { outputs } = await run({ inputs: { invoice } });
        expect(outputs.valid).toBe(true);
        expect(outputs.profile).toBe("en16931");
        expect(outputs.filename).toBe("factur-x.xml");
        expect(outputs).not.toHaveProperty("seller");
        expect(outputs.attachments).toHaveLength(1);
        expect(files).toEqual([expect.objectContaining({ filename: "factur-x.xml", contentType: "application/xml" })]);
        expect(files[0].data.toString("utf8")).toBe(outputs.xml);
        expect(outputs.xmlFile).toEqual({ id: "file-1", filename: "factur-x.xml" });
    });

    it("parks no file for an invoice that is not valid and lists the errors", async () => {
        const { run, files } = host();
        const { outputs } = await run({ inputs: { invoice: { ...invoice, document: { ...document, totals: { ...document.totals, grossTotal: eur(500) } } } } });
        expect(outputs.valid).toBe(false);
        expect(outputs.xml).toBe("");
        expect(outputs.xmlFile).toBeNull();
        expect(files).toEqual([]);
        expect(outputs.checks.some((check) => check.checkSeverity === "error")).toBe(true);
    });

    it("takes the profile of the configuration", async () => {
        const { run } = host();
        const { outputs } = await run({ inputs: { invoice }, config: { profile: "xrechnung" } });
        expect(outputs.profile).toBe("xrechnung");
    });

    it("refuses an input that is not the invoice record", async () => {
        const { run } = host();
        await expect(run({ inputs: { invoice: "Content__invoice__invoice.1" } })).rejects.toThrow("invoice record");
    });
});
