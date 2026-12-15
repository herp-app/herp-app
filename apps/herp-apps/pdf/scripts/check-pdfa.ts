import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import type { IAppFileReference, IAppNodeConfiguration, IAppNodeRequest } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { IDocumentSource } from "../src/documents/documentService.js";
import type { ICreatePdfHost } from "../src/nodes/createPdfNode.js";
import type { IPdfTemplate } from "../src/template/types.js";
import { DocumentService } from "../src/documents/documentService.js";
import { registerCreatePdfNode } from "../src/nodes/createPdfNode.js";
import { gotenbergRenderer } from "../src/pdf/gotenberg.js";

/**
 * @file Dev-only: renders sample documents through the real createPdf node and
 * a real Gotenberg, for scripts/check-pdfa.sh to validate with veraPDF and
 * Mustang. The node is driven the way a workflow drives it (configuration and
 * inputs), only templates, stationery and assets come from this file instead
 * of herp.
 *
 * Usage: tsx scripts/check-pdfa.ts --gotenberg http://127.0.0.1:3997 --xml factur-x.xml --out dir
 * Writes invoice-pdfa.pdf (PDF/A-3b with factur-x.xml, the Factur-X XMP and a
 * designed letterhead) and plain-pdfa.pdf (PDF/A-3b, nothing attached).
 */

/** The Factur-X descriptions an invoice app hands in: the fx schema and its PDF/A extension schema. */
const FACTUR_X_XMP = `<rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#">
  <fx:DocumentType>INVOICE</fx:DocumentType>
  <fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>
  <fx:Version>1.0</fx:Version>
  <fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>
</rdf:Description>
<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/"
    xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
  <pdfaExtension:schemas>
    <rdf:Bag>
      <rdf:li rdf:parseType="Resource">
        <pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>
        <pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI>
        <pdfaSchema:prefix>fx</pdfaSchema:prefix>
        <pdfaSchema:property>
          <rdf:Seq>
            <rdf:li rdf:parseType="Resource">
              <pdfaProperty:name>DocumentFileName</pdfaProperty:name>
              <pdfaProperty:valueType>Text</pdfaProperty:valueType>
              <pdfaProperty:category>external</pdfaProperty:category>
              <pdfaProperty:description>The name of the embedded XML document</pdfaProperty:description>
            </rdf:li>
            <rdf:li rdf:parseType="Resource">
              <pdfaProperty:name>DocumentType</pdfaProperty:name>
              <pdfaProperty:valueType>Text</pdfaProperty:valueType>
              <pdfaProperty:category>external</pdfaProperty:category>
              <pdfaProperty:description>The type of the hybrid document in capital letters, e.g. INVOICE or ORDER</pdfaProperty:description>
            </rdf:li>
            <rdf:li rdf:parseType="Resource">
              <pdfaProperty:name>Version</pdfaProperty:name>
              <pdfaProperty:valueType>Text</pdfaProperty:valueType>
              <pdfaProperty:category>external</pdfaProperty:category>
              <pdfaProperty:description>The actual version of the standard applying to the embedded XML document</pdfaProperty:description>
            </rdf:li>
            <rdf:li rdf:parseType="Resource">
              <pdfaProperty:name>ConformanceLevel</pdfaProperty:name>
              <pdfaProperty:valueType>Text</pdfaProperty:valueType>
              <pdfaProperty:category>external</pdfaProperty:category>
              <pdfaProperty:description>The conformance level of the embedded XML document</pdfaProperty:description>
            </rdf:li>
          </rdf:Seq>
        </pdfaSchema:property>
      </rdf:li>
    </rdf:Bag>
  </pdfaExtension:schemas>
</rdf:Description>`;

/** An invoice with what a real one draws: address, positions, totals, a payment QR code, a logo
 *  with transparency, semi-transparent backgrounds and a running footer. */
const INVOICE: IPdfTemplate = {
    page: { size: "A4", margin: [45, 20, 25, 20], stationery: "default", footer: "Page {{page}} of {{pages}}" },
    css: ".note { background: rgba(0, 120, 200, 0.15); padding: 3mm; border-radius: 2mm; }",
    blocks: [
        { type: "image", asset: "logo", width: 30 },
        { type: "address", lines: ["{{context(record:/customer/name;)}}", "{{context(record:/customer/street;)}}", "{{context(record:/customer/city;)}}"] },
        { type: "text", value: "Invoice {{context(record:/number;)}}" },
        {
            type: "table",
            repeat: "{{context(record:/positions;)}}",
            columns: [
                { label: "Pos.", width: 1, cell: [{ text: "{{context(item:/position;)}}" }] },
                { label: "Article", width: 5, cell: [{ text: "{{context(item:/title;)}}", bold: true }, { text: "{{context(item:/notes;)}}" }] },
                { label: "Total", width: 2, align: "right", cell: [{ text: "{{context(item:/total;)}}" }] },
            ],
        },
        { type: "totals", rows: [{ label: "Net", value: "216.66 €" }, { label: "VAT 19 %", value: "41.17 €" }, { label: "Total", value: "257.83 €", strong: true }] },
        { type: "text", value: "Müller & Söhne GmbH thanks you — „quotes“, ß, €.", className: "note" },
        { type: "qrCode", value: "BCD\n002\n1\nSCT\n\nMüller & Söhne GmbH\nDE02120300000000202051\nEUR257.83\n\n\nInvoice RE-2026-0001", size: 28 },
    ],
};

/** A designed letterhead, so the check also covers the stationery merge. */
const STATIONERY: IPdfTemplate = {
    page: { size: "A4", margin: [10, 20, 10, 20] },
    css: "body { color: #335; } .band { color: #fff; padding: 2mm; background: linear-gradient(90deg, rgba(0,90,160,1), rgba(0,90,160,0.1)); }",
    blocks: [
        { type: "text", value: "MÜLLER & SÖHNE", className: "band" },
        { type: "text", value: "Müller & Söhne GmbH · Hauptstraße 12 · 89073 Ulm" },
    ],
};

const RECORD = {
    number: "RE-2026-0001",
    customer: { name: "Kunde AG", street: "Musterweg 1", city: "10115 Berlin" },
    positions: [
        { position: 1, title: "Business cards", notes: "500 pieces, 4/4 colours", total: "127.66 €" },
        { position: 2, title: "Letter paper", notes: "1000 sheets", total: "89.00 €" },
    ],
};

/** A logo with an alpha channel: a half transparent circle. */
function logo(): Buffer {
    const canvas = createCanvas(120, 120);
    const context = canvas.getContext("2d");
    context.fillStyle = "rgba(200, 30, 60, 0.6)";
    context.beginPath();
    context.arc(60, 60, 55, 0, Math.PI * 2);
    context.fill();
    return canvas.toBuffer("image/png");
}

function argument(name: string): string {
    const index = process.argv.indexOf(`--${name}`);
    const value = index >= 0 ? process.argv[index + 1] : undefined;
    if (!value) throw new Error(`missing --${name}`);
    return value;
}

/** The createPdf node registered against a host that records the handler and keeps the parked file. */
function createPdfNode(documents: DocumentService) {
    let handler: ((request: IAppNodeRequest) => Promise<unknown>) | undefined;
    let parked: Buffer | undefined;
    const host: ICreatePdfHost = {
        node: <TInputs, TOutputs extends Record<string, unknown>, TConfig>(_configuration: IAppNodeConfiguration) => ({
            onExecute: (callback: (request: IAppNodeRequest) => Promise<unknown>) => { handler = callback; },
        }) as unknown as HerpAppNode<TInputs, TOutputs, TConfig>,
        file: async (data, options) => {
            parked = data;
            return { kind: "appFile", app: "pdf.herp.app", path: "/files/check", token: "check", filename: options.filename, size: data.length } as IAppFileReference;
        },
    };
    registerCreatePdfNode(host, documents);

    return async (config: Record<string, unknown>, inputs: Record<string, unknown>): Promise<Buffer> => {
        if (!handler) throw new Error("the node registered no handler");
        await handler({
            jobId: "check", nodeId: "createPdf", idempotencyKey: "check:createPdf", config, inputs,
            callback: { jobId: "check", token: "check" },
        } as IAppNodeRequest);
        if (!parked) throw new Error("the node parked no file");
        return parked;
    };
}

async function main(): Promise<void> {
    const out = argument("out");
    const xml = readFileSync(argument("xml"), "utf8");
    mkdirSync(out, { recursive: true });

    const source: IDocumentSource = {
        template: async (ref) => (ref.key === "plain" ? { ...INVOICE, page: { ...INVOICE.page, stationery: undefined } } : INVOICE),
        stationery: async () => ({ first: { document: STATIONERY }, following: { document: STATIONERY } }),
        asset: async () => ({ data: logo(), contentType: "image/png" }),
    };
    const execute = createPdfNode(new DocumentService(source, gotenbergRenderer({ url: argument("gotenberg"), timeoutMs: 120_000 })));

    const invoice = await execute({ templateKey: "invoice", pdfa: "PDF/A-3b" }, {
        data: RECORD,
        filename: "Invoice RE-2026-0001",
        xmp: FACTUR_X_XMP,
        attachments: [{
            filename: "factur-x.xml",
            content: xml,
            mimeType: "text/xml",
            description: "Factur-X invoice",
            relationship: "Alternative",
        }],
    });
    writeFileSync(join(out, "invoice-pdfa.pdf"), invoice);

    const plain = await execute({ templateKey: "plain", pdfa: "PDF/A-3b" }, { data: RECORD, filename: "Invoice plain" });
    writeFileSync(join(out, "plain-pdfa.pdf"), plain);

    console.info(`check-pdfa: wrote invoice-pdfa.pdf (${invoice.length} bytes) and plain-pdfa.pdf (${plain.length} bytes) to ${out}`);
}

main().catch((e: unknown) => {
    console.error(`check-pdfa: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
});
