import { describe, expect, it } from "@jest/globals";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { IDocumentTypeEntry } from "herp-blocks";
import { blockTypes, validateBlocks } from "herp-blocks";
import type { IDefaultTemplate } from "./defaultTemplates.js";
import { DEFAULT_TEMPLATES, GERMAN_TEMPLATES } from "./defaultTemplates.js";
import { INVOICE_GERMAN } from "./invoiceGerman.js";
import { printedTexts } from "./translateDocument.js";

/**
 * @file Specs of the default invoice template (invoice.json) and its German version. The blocks are
 * checked with the block validation of herp-blocks against the blocks the pdf app renders. Every
 * binding is checked against the declared sources and against the fields of this app's config
 * (entities and fields under config/), so a typo in a path fails here instead of printing an empty
 * line. The German version has to translate every printed text and keep every binding.
 */

type Json = null | boolean | number | string | Array<Json> | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

/** The pdf app's document type (pdf src/template/documentType.ts): its blocks and what it can do. */
const { text, address, table, totals, image, qrCode, spacer, columns } = blockTypes;
const PDF_DOCUMENT: IDocumentTypeEntry = {
    _hid: "BlockDocumentType.6b10473ec661ab965b32baf9",
    name: "pdf.herp.app/document",
    label: "PDF document",
    capabilities: ["stylesheet"],
    blocks: { text, address, table, totals, image, qrCode, spacer, columns },
};

/** Sources every template has without declaring them (pdf src/documents/documentService.ts). */
const ALWAYS_HANDED = ["item", "currentUser", "tenant"];

const isObject = (value: Json | undefined): value is JsonObject =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const asObject = (value: unknown): JsonObject => {
    if (!isObject(value as Json)) throw new Error("not an object");
    return value as JsonObject;
};

const asList = (value: Json | undefined): Array<Json> => Array.isArray(value) ? value : [];

/** Every string anywhere in a value. */
function stringsOf(value: Json | undefined): Array<string> {
    if (typeof value === "string") return [value];
    if (Array.isArray(value)) return value.flatMap(stringsOf);
    if (isObject(value)) return Object.values(value).flatMap(stringsOf);
    return [];
}

/** Every object anywhere in a value. */
function objectsOf(value: Json | undefined): Array<JsonObject> {
    if (Array.isArray(value)) return value.flatMap(objectsOf);
    if (!isObject(value)) return [];
    return [value, ...Object.values(value).flatMap(objectsOf)];
}

// ---- The app's config, read from config/ (a small reader for the plain yml the app ships) ----

interface IYml {
    scalars: Record<string, string>;
    maps: Record<string, Record<string, string>>;
}

/**
 * Top-level `key: value` lines and the `  key: value` lines of top-level maps, of the first document
 * of the file: a field's file can hold its input widget as a second document after "---".
 */
function readYml(file: string): IYml {
    const yml: IYml = { scalars: {}, maps: {} };
    let map: Record<string, string> | undefined;
    const [first = ""] = readFileSync(file, "utf8").split(/^---\s*$/m);
    for (const line of first.split(/\r?\n/)) {
        const top = /^([A-Za-z_][\w]*):\s*(.*)$/.exec(line);
        if (top) {
            const [, key = "", value = ""] = top;
            if (value.trim() === "") {
                map = {};
                yml.maps[key] = map;
            } else {
                map = undefined;
                yml.scalars[key] = value.trim().replace(/^["']|["']$/g, "");
            }
            continue;
        }
        const entry = /^ {2}([A-Za-z_][\w]*):\s*(.*)$/.exec(line);
        if (entry && map) map[entry[1] ?? ""] = (entry[2] ?? "").trim();
    }
    return yml;
}

function ymlFiles(directory: string, suffix: string): Array<string> {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return ymlFiles(path, suffix);
        return entry.name.endsWith(suffix) ? [path] : [];
    });
}

const FIELDS = new Map(ymlFiles("config/fields", ".field.yml").map((file) => {
    const yml = readYml(file);
    return [yml.scalars._hid ?? "", yml] as const;
}));
const ENTITIES = new Map(ymlFiles("config/entities", ".entity.yml").map((file) => {
    const yml = readYml(file);
    return [yml.scalars.name ?? "", yml] as const;
}));

/** What a path may read below a value. */
type Shape =
    | { kind: "record"; fields: Record<string, string> }
    | { kind: "keys"; keys: Array<string> }
    | { kind: "list"; item: Shape }
    | { kind: "measure" }
    | { kind: "value" }
    // A field outside this app's config (the core's createdAt, a masterdata reference): not checked.
    | { kind: "unknown" };

function entityShape(name: string): Shape {
    const entity = ENTITIES.get(name);
    if (!entity) throw new Error(`no entity ${name} in config/entities`);
    return { kind: "record", fields: entity.maps.fields ?? {} };
}

function fieldShape(hid: string): Shape {
    const field = FIELDS.get(hid);
    if (!field) return { kind: "unknown" };
    switch (field.scalars.fieldType) {
        case "document":
            return { kind: "record", fields: field.maps.fields ?? {} };
        case "multiple":
            return { kind: "list", item: fieldShape(field.scalars.items ?? "") };
        case "reference":
        case "referenceBackwards": {
            // Populated with level 2: a record of this app is checked, any other is not.
            const type = field.maps.reference?.type ?? "";
            return type.startsWith("Content__invoice__") ? entityShape(type.slice("Content__invoice__".length)) : { kind: "unknown" };
        }
        case "measure":
            return { kind: "measure" };
        default:
            return { kind: "value" };
    }
}

/** The shape at `path` below `shape`, or why the path reads nothing. */
function shapeAt(shape: Shape, path: string): Shape | string {
    let current = shape;
    for (const segment of path.split("/").filter((part) => part.length > 0)) {
        switch (current.kind) {
            case "record": {
                const hid = current.fields[segment];
                if (hid === undefined) return `"${segment}" is no field there`;
                current = fieldShape(hid);
                break;
            }
            case "keys":
                if (!current.keys.includes(segment)) return `"${segment}" is none of ${current.keys.join(", ")}`;
                current = { kind: "value" };
                break;
            case "list":
                if (!/^\d+$/.test(segment)) return `"${segment}" is no index of a list`;
                current = current.item;
                break;
            case "measure":
                if (segment !== "amount" && segment !== "unit") return `"${segment}" is no part of a measure`;
                current = { kind: "value" };
                break;
            case "value":
                return `"${segment}" reads below a plain value`;
            case "unknown":
                return current;
        }
    }
    return current;
}

/** What the template's sources hold: the invoice with its document, and the output of the node paymentQr. */
const SOURCES: Record<string, Shape> = {
    record: entityShape("invoice"),
    payment: { kind: "keys", keys: ["text", "reason"] },
};

// ---- Bindings ----

const CONTEXT = /^\{\{context\(([A-Za-z]+):(\/[A-Za-z0-9_/]*);(defaultValue:[^;)]*)?(;hids)?\)\}\}$/;

interface IBinding {
    expression: string;
    /** What `item` is where the binding sits; undefined outside a repeat. */
    item?: Shape;
}

function expressionsOf(value: Json | undefined): Array<string> {
    return stringsOf(value).flatMap((entry) => entry.match(/\{\{.*?\}\}(?!\})/g) ?? []);
}

/** The item of a repeat: an entry of the list it reads. The `hids` transform yields hid strings. */
function itemOf(repeat: Json | undefined, item: Shape | undefined): Shape | undefined {
    const match = CONTEXT.exec(String(repeat));
    if (!match) return undefined;
    if (match[4]) return { kind: "value" };
    const source = match[1] === "item" ? item : SOURCES[match[1] ?? ""];
    const shape = source ? shapeAt(source, match[2] ?? "") : undefined;
    return typeof shape === "object" && shape.kind === "list" ? shape.item : undefined;
}

/** Every binding of the blocks, with what `item` is where it sits. */
function bindingsOf(blocks: Json | undefined, item?: Shape): Array<IBinding> {
    const add = (value: Json | undefined, scope: Shape | undefined): Array<IBinding> =>
        expressionsOf(value).map((expression) => ({ expression, item: scope }));
    return asList(blocks).filter(isObject).flatMap((block): Array<IBinding> => {
        if (block.type === "table") {
            const row = itemOf(block.repeat, item);
            return [
                ...add(block.repeat, item),
                ...asList(block.columns).filter(isObject).flatMap((column) => [...add(column.label, item), ...add(column.cell, row)]),
                ...add(block.rowClass, row),
            ];
        }
        if (block.type === "totals") {
            return asList(block.rows).filter(isObject).flatMap((entry) => {
                if (entry.repeat === undefined) return add(entry, item);
                const row = itemOf(entry.repeat, item);
                return [...add(entry.repeat, item), ...add(entry.label, row), ...add(entry.value, row)];
            });
        }
        if (block.type === "columns") {
            return asList(block.columns).filter(isObject).flatMap((column) => bindingsOf(column.blocks, item));
        }
        return add(block, item);
    });
}

/** What is wrong with a binding: an unknown form, an undeclared source, a path no field has. */
function bindingIssues(binding: IBinding, sources: Array<string>): Array<string> {
    const match = CONTEXT.exec(binding.expression);
    if (!match) return [`"${binding.expression}" is no binding the pdf app reads`];
    const source = match[1] ?? "";
    if (!sources.includes(source)) return [`"${binding.expression}" reads the source "${source}", which the template does not declare`];
    const shape = source === "item" ? binding.item : SOURCES[source];
    if (!shape) return [`"${binding.expression}" reads item outside a repeat over a list`];
    const found = shapeAt(shape, match[2] ?? "");
    return typeof found === "string" ? [`"${binding.expression}": ${found}`] : [];
}

/** `scope:/path` of every binding, without fallback and transform. */
function pathsOf(value: Json | undefined): Array<string> {
    return expressionsOf(value).flatMap((expression) => {
        const match = CONTEXT.exec(expression);
        return match ? [`${match[1]}:${match[2]}`] : [];
    });
}

function templateByKey(key: string): IDefaultTemplate {
    const template = DEFAULT_TEMPLATES.find((entry) => entry.key === key);
    if (!template) throw new Error(`no default template ${key}`);
    return template;
}

describe("default PDF templates", () => {

    it("are the invoice template", () => {
        expect(DEFAULT_TEMPLATES.map((template) => template.key)).toEqual(["invoice"]);
        const template = templateByKey("invoice");
        expect(template.name).toBe("Invoice");
        expect(template.description).toContain("paymentQr");
        expect(template.description).toContain("seller");
    });

    describe("invoice", () => {
        const template = templateByKey("invoice");
        const document = template.document as JsonObject;
        const blocks = document.blocks;
        const styles = isObject(document.styles) ? document.styles : {};
        const data = asObject(document.data);
        const page = asObject(document.page);

        it("is an A4 block document without stationery, with the window envelope on page 1", () => {
            expect(page.size).toBe("A4");
            expect(page.stationery).toBeUndefined();
            // DIN 5008 form B: the window starts 45 mm from the top.
            expect(asObject(page.firstPage).marginTop).toBe(45);
            expect(asList(blocks).length).toBeGreaterThan(0);
            expect(typeof document.css).toBe("string");
        });

        it("passes the block validation of the pdf app without an issue", () => {
            const issues = validateBlocks(blocks, { documentType: PDF_DOCUMENT, styles });
            expect(issues.map((issue) => `${issue.path} ${issue.message}`)).toEqual([]);
        });

        it("declares the invoice as required and the GiroCode of the node paymentQr, the seller being part of the invoice's document", () => {
            expect(Object.keys(data).sort()).toEqual(["payment", "record"]);
            expect(asObject(data.record).required).toBe(true);
            // Without the code the invoice still prints, so the source is not required.
            expect(asObject(data.payment)).toEqual(expect.objectContaining({ node: "invoice.herp.app/paymentQr" }));
            expect(asObject(data.payment).required).not.toBe(true);
        });

        it("binds only declared sources, and only fields the app's config has", () => {
            const sources = [...Object.keys(data), ...ALWAYS_HANDED];
            const bindings = bindingsOf(blocks);
            expect(bindings.length).toBeGreaterThan(50);
            expect(bindings.flatMap((binding) => bindingIssues(binding, sources))).toEqual([]);
        });

        it("binds only the record and the page counters in the running footer", () => {
            const footer = expressionsOf(page.footer).filter((expression) => !/^\{\{\s*pages?\s*\}\}$/.test(expression));
            expect(footer.length).toBeGreaterThan(0);
            expect(footer.flatMap((expression) => bindingIssues({ expression }, ["record"]))).toEqual([]);
        });

        it("prints what an invoice must state (§14 UStG, EN 16931)", () => {
            const paths = new Set(pathsOf(blocks));
            const missing = [
                // Seller and buyer with their addresses and tax ids.
                "record:/document/seller/partyName", "record:/document/seller/partyAddressLine1", "record:/document/seller/partyPostalCode",
                "record:/document/seller/partyCity", "record:/document/seller/partyVatId", "record:/document/seller/sellerTaxNumber",
                "record:/document/seller/sellerRegistrationId", "record:/document/seller/sellerLegalInfo", "record:/document/seller/partyContactName",
                "record:/document/seller/partyPhone", "record:/document/seller/partyEmail",
                "record:/document/seller/bankName", "record:/document/seller/bankIban", "record:/document/seller/bankBic",
                "record:/document/buyer/partyName", "record:/document/buyer/partyAddressLine1", "record:/document/buyer/partyAddressLine2",
                "record:/document/buyer/partyPostalCode", "record:/document/buyer/partyCity", "record:/document/buyer/partyCountryCode",
                "record:/document/buyer/partyVatId", "record:/document/buyer/partyCustomerNumber", "record:/document/buyer/partyBuyerReference",
                // Number, type, dates and references.
                "record:/invoiceNumber", "record:/invoiceType", "record:/invoiceDate", "record:/document/serviceDate",
                "record:/document/servicePeriodStart", "record:/document/servicePeriodEnd", "record:/document/customerOrderNumber",
                "record:/document/deliveryNoteNumbers", "record:/document/precedingInvoice/precedingInvoiceNumber",
                "record:/document/precedingInvoice/precedingInvoiceDate",
                // Lines, charges and totals.
                "record:/document/lines", "item:/positionNumber", "item:/sku", "item:/itemName", "item:/itemDescription",
                "item:/quantity", "item:/unit", "item:/unitPrice", "item:/priceBase", "item:/lineNet",
                "item:/positionTax/taxKey", "item:/positionTax/vatRate", "record:/document/priceMode",
                "record:/document/charges", "item:/chargeKind", "item:/chargeReason", "item:/chargeAmount",
                "record:/document/totals/lineTotal", "record:/document/totals/netTotal", "record:/document/taxBreakdown", "item:/vatRate",
                "item:/breakdownTaxable", "item:/breakdownTax", "item:/exemptionReason", "record:/document/totals/grossTotal",
                "record:/document/totals/prepaidAmount", "record:/document/totals/payableAmount",
                // Payment and texts.
                "record:/document/paymentTerms/paymentTermsText", "record:/document/paymentTerms/paymentDiscounts", "item:/discountPercent",
                "item:/discountDays", "record:/document/dueDate", "record:/document/paymentTerms/mandateReference", "payment:/text",
                "record:/document/introText", "record:/document/invoiceNote",
            ].filter((path) => !paths.has(path));
            expect(missing).toEqual([]);
        });

        it("titles the document by its type, with a word for every type of the field invoiceType", () => {
            const types = Object.keys(readYml("config/fields/invoice/invoiceType.field.yml").maps.items ?? {});
            expect(types).toEqual(["invoice", "creditNote", "correction", "prepayment", "partial"]);
            const title = objectsOf(blocks).find((part) => part.text === "{{context(record:/invoiceType;)}}");
            const labels = asObject(title?.labels);
            expect(Object.keys(labels).sort()).toEqual([...types].sort());
            expect(labels).toEqual(expect.objectContaining({
                invoice: "Invoice",
                creditNote: "Credit note",
                correction: "Corrected invoice",
                prepayment: "Prepayment invoice",
                partial: "Partial invoice",
            }));
        });

        it("labels the prices of a gross invoice incl. VAT", () => {
            const mode = objectsOf(blocks).find((part) => part.text === "{{context(record:/document/priceMode;)}}");
            expect(asObject(mode?.labels)).toEqual({ gross: "incl. VAT", net: "excl. VAT" });
        });

        it("draws the GiroCode at 25 to 30 mm in the column next to the bank details", () => {
            const holders = objectsOf(blocks).filter((block) => block.type === "columns"
                && asList(block.columns).some((column) => isObject(column) && asList(column.blocks).some((child) => isObject(child) && child.type === "qrCode")));
            expect(holders).toHaveLength(1);
            const columnList = asList(holders[0]?.columns).filter(isObject);
            const index = columnList.findIndex((column) => asList(column.blocks).some((child) => isObject(child) && child.type === "qrCode"));
            const code = asList(columnList[index]?.blocks).filter(isObject).find((child) => child.type === "qrCode");
            expect(code?.value).toBe("{{context(payment:/text;)}}");
            expect(Number(code?.size)).toBeGreaterThanOrEqual(25);
            expect(Number(code?.size)).toBeLessThanOrEqual(30);
            expect(pathsOf(columnList[index - 1]?.blocks)).toEqual(expect.arrayContaining(["record:/document/seller/bankIban", "record:/document/seller/bankBic"]));
            expect(stringsOf(columnList[index]?.blocks)).toContain("Pay with your banking app");
        });

        it("marks only the intro and the closing text as editable, texts the e-invoice does not carry", () => {
            const slots = objectsOf(blocks).filter((part) => "slot" in part);
            expect(slots.map((part) => part.slot)).toEqual(["intro", "closing"]);
            // The intro of an imported invoice is what the slot starts with. The closing text is only typed in the preview.
            expect(slots.map((part) => part.value)).toEqual(["{{context(record:/document/introText;)}}", ""]);
        });

        it("leaves an empty slot out of the PDF and keeps it in the preview, where it is typed", () => {
            expect(String(document.css)).toContain(".block-text[data-slot]:empty:not([contenteditable]) { display: none; }");
        });
    });
});

describe("German PDF templates", () => {
    const english = templateByKey("invoice");

    it("are the invoice template under the same key, so the workflow prints it without a change", () => {
        expect(GERMAN_TEMPLATES.map((template) => template.key)).toEqual(["invoice"]);
        const [template] = GERMAN_TEMPLATES;
        expect(template?.name).toBe("Invoice (German)");
        expect(template?.versionKeyBase).toBe("invoiceDe");
        expect(template?.description).toContain("German");
        expect(template?.description).toContain("paymentQr");
    });

    describe("invoice", () => {
        const template = GERMAN_TEMPLATES[0] as IDefaultTemplate;
        const document = template.document as JsonObject;
        const englishDocument = english.document as JsonObject;

        it("has a German text for every text the English template prints, and no text it does not print", () => {
            const printed = printedTexts(english.document);
            expect(printed.filter((text) => INVOICE_GERMAN[text] === undefined)).toEqual([]);
            expect(Object.keys(INVOICE_GERMAN).filter((text) => !printed.includes(text))).toEqual([]);
        });

        it("formats for Germany and keeps the page, the sources, the stylesheet and every binding of the English template", () => {
            expect(document.locale).toBe("de-DE");
            expect(document.currency).toBe(englishDocument.currency);
            expect(document.data).toEqual(englishDocument.data);
            expect(document.css).toBe(englishDocument.css);
            expect(document.styles).toEqual(englishDocument.styles);
            expect(expressionsOf(document.blocks)).toEqual(expressionsOf(englishDocument.blocks));
            expect(expressionsOf(document.page)).toEqual(expressionsOf(englishDocument.page));
        });

        it("passes the block validation of the pdf app without an issue", () => {
            const styles = isObject(document.styles) ? document.styles : {};
            const issues = validateBlocks(document.blocks, { documentType: PDF_DOCUMENT, styles });
            expect(issues.map((issue) => `${issue.path} ${issue.message}`)).toEqual([]);
        });

        it("titles the document by its type in German", () => {
            const title = objectsOf(document.blocks).find((part) => part.text === "{{context(record:/invoiceType;)}}");
            expect(title?.labels).toEqual({
                invoice: "Rechnung",
                creditNote: "Gutschrift",
                correction: "Rechnungskorrektur",
                prepayment: "Anzahlungsrechnung",
                partial: "Teilrechnung",
            });
            expect(title?.fallback).toBe("Rechnung");
        });

        it("labels the prices of a gross and a net invoice in German", () => {
            const mode = objectsOf(document.blocks).find((part) => part.text === "{{context(record:/document/priceMode;)}}");
            expect(asObject(mode?.labels)).toEqual({ gross: "inkl. USt.", net: "zzgl. USt." });
        });

        it("hides the empty article number with the German label it prints", () => {
            const sku = objectsOf(document.blocks).find((part) => part.text === "Art.-Nr. {{context(item:/sku;)}}");
            expect(sku?.labels).toEqual({ "Art.-Nr. ": "" });
        });
    });
});
