import { describe, expect, it } from "@jest/globals";
import type { IDefaultTemplate } from "./defaultTemplates.js";
import { DEFAULT_TEMPLATES } from "./defaultTemplates.js";

/**
 * @file Specs of the default PDF templates (orderConfirmation.json, quote.json). The block
 * validator of the pdf app (herp-blocks) is no dependency of this app, so the spec checks the
 * shape the pdf app's document type reads: its block types with their required and known
 * properties, the value formats, the style names and every binding against the declared sources.
 */

type Json = null | boolean | number | string | Array<Json> | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

/** The blocks the pdf app's document type renders (pdf src/template/documentType.ts), with their properties. */
const BLOCKS: Readonly<Record<string, { required: Array<string>; known: Array<string> }>> = {
    text: { required: ["value"], known: ["value", "format", "slot"] },
    address: { required: ["lines"], known: ["lines"] },
    table: { required: ["repeat", "columns"], known: ["repeat", "columns", "headerRepeat", "rowClass"] },
    totals: { required: ["rows"], known: ["rows"] },
    image: { required: ["asset"], known: ["asset", "fallback", "width", "height", "preview"] },
    qrCode: { required: ["value"], known: ["value", "size"] },
    spacer: { required: ["height"], known: ["height"] },
    columns: { required: ["columns"], known: ["columns"] },
};
const BASE_KEYS = ["type", "style", "className"];
const COLUMN_KEYS = ["label", "width", "align", "cell"];
const TEXT_RUN_KEYS = ["text", "fallback", "labels", "format", "className", "bold", "italic", "slot"];
const CELL_IMAGE_KEYS = ["image", "fallback", "width", "height", "preview"];
const TOTALS_ROW_KEYS = ["label", "value", "format", "strong", "repeat"];
const FORMATS = ["currency", "number", "percent", "date", "dateLong"];

/** Sources every template has without declaring them (pdf src/documents/documentService.ts). */
const ALWAYS_HANDED = ["item", "currentUser", "tenant"];

const isObject = (value: Json | undefined): value is JsonObject =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const asObject = (value: unknown): JsonObject => {
    if (!isObject(value as Json)) throw new Error("not an object");
    return value as JsonObject;
};

/** What is wrong with the blocks, one sentence each. */
function blockIssues(blocks: Json | undefined, path: string, styles: JsonObject): Array<string> {
    if (!Array.isArray(blocks)) return [`${path} is not a list of blocks`];
    return blocks.flatMap((block, index) => blockIssue(block, `${path}[${index}]`, styles));
}

function unknownKeys(value: JsonObject, known: Array<string>, path: string): Array<string> {
    return Object.keys(value).filter((key) => !known.includes(key)).map((key) => `${path}.${key} is not read by the pdf app`);
}

function formatIssue(value: JsonObject, path: string): Array<string> {
    const format = value.format;
    return format === undefined || (typeof format === "string" && FORMATS.includes(format)) ? [] : [`${path}.format "${String(format)}" is unknown`];
}

function inlineIssues(value: Json | undefined, path: string): Array<string> {
    if (typeof value === "string") return [];
    if (!Array.isArray(value)) return [`${path} is neither a text nor a list of parts`];
    return value.flatMap((part, index) => {
        if (!isObject(part) || typeof part.text !== "string") return [`${path}[${index}] has no text`];
        return [...unknownKeys(part, ["text", "format"], `${path}[${index}]`), ...formatIssue(part, `${path}[${index}]`)];
    });
}

function blockIssue(block: Json, path: string, styles: JsonObject): Array<string> {
    if (!isObject(block)) return [`${path} is not a block`];
    const type = String(block.type);
    const definition = BLOCKS[type];
    if (!definition) return [`${path} has the block type "${type}", which the pdf app does not render`];
    const issues = [
        ...definition.required.filter((key) => block[key] === undefined).map((key) => `${path}.${key} is required`),
        ...unknownKeys(block, [...BASE_KEYS, ...definition.known], path),
        ...formatIssue(block, path),
    ];
    if (typeof block.style === "string" && !(block.style in styles)) issues.push(`${path}.style "${block.style}" is not in the styles`);
    if (type === "text") issues.push(...inlineIssues(block.value, `${path}.value`));
    if (type === "address" && Array.isArray(block.lines)) {
        block.lines.forEach((line, index) => issues.push(...inlineIssues(line, `${path}.lines[${index}]`)));
    }
    if (type === "table" && Array.isArray(block.columns)) {
        block.columns.forEach((column, index) => issues.push(...columnIssues(column, `${path}.columns[${index}]`)));
    }
    if (type === "totals" && Array.isArray(block.rows)) {
        block.rows.forEach((row, index) => {
            const rowPath = `${path}.rows[${index}]`;
            if (!isObject(row)) {
                issues.push(`${rowPath} is not a row`);
                return;
            }
            issues.push(...unknownKeys(row, TOTALS_ROW_KEYS, rowPath), ...formatIssue(row, rowPath));
            issues.push(...inlineIssues(row.label, `${rowPath}.label`), ...inlineIssues(row.value, `${rowPath}.value`));
        });
    }
    if (type === "columns" && Array.isArray(block.columns)) {
        block.columns.forEach((column, index) => {
            const columnPath = `${path}.columns[${index}]`;
            if (!isObject(column)) {
                issues.push(`${columnPath} is not a column`);
                return;
            }
            issues.push(...unknownKeys(column, ["width", "blocks"], columnPath), ...blockIssues(column.blocks, `${columnPath}.blocks`, styles));
        });
    }
    return issues;
}

function columnIssues(column: Json, path: string): Array<string> {
    if (!isObject(column)) return [`${path} is not a column`];
    if (!Array.isArray(column.cell)) return [`${path}.cell is required`];
    return [
        ...unknownKeys(column, COLUMN_KEYS, path),
        ...column.cell.flatMap((part, index) => {
            const partPath = `${path}.cell[${index}]`;
            if (!isObject(part)) return [`${partPath} is not a cell part`];
            if ("image" in part) return unknownKeys(part, CELL_IMAGE_KEYS, partPath);
            if (typeof part.text !== "string") return [`${partPath} has neither a text nor an image`];
            return [...unknownKeys(part, TEXT_RUN_KEYS, partPath), ...formatIssue(part, partPath)];
        }),
    ];
}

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

const CONTEXT = /^\{\{context\(([A-Za-z]+):\/[A-Za-z0-9_/]+;(defaultValue:[^)]*)?\)\}\}$/;
const DATE = /^\{\{date\(now([+-]\d+[smhdwMy])?\)\}\}$/;

/** The bindings of a text that do not read as the renderer reads them, or read an undeclared source. */
function bindingIssues(text: string, sources: Array<string>): Array<string> {
    return (text.match(/\{\{.*?\}\}(?!\})/g) ?? []).flatMap((expression) => {
        if (DATE.test(expression)) return [];
        const context = CONTEXT.exec(expression);
        if (!context) return [`"${expression}" is no binding the pdf app reads`];
        const scope = context[1] ?? "";
        return sources.includes(scope) ? [] : [`"${expression}" reads the source "${scope}", which the template does not declare`];
    });
}

function templateByKey(key: string): IDefaultTemplate {
    const template = DEFAULT_TEMPLATES.find((entry) => entry.key === key);
    if (!template) throw new Error(`no default template ${key}`);
    return template;
}

/** The image parts of the positions table (the table that repeats over the totals' positions). */
function positionImages(template: IDefaultTemplate): Array<JsonObject> {
    const table = objectsOf(template.document.blocks as Json).find((block) => block.type === "table" && block.repeat === "{{context(totals:/positions;)}}");
    if (!table) throw new Error(`${template.key} has no positions table`);
    return objectsOf(table.columns).filter((part) => "image" in part);
}

describe("default PDF templates", () => {

    it("are the order confirmation and the quote, the quote only with the feature Inquiries", () => {
        expect(DEFAULT_TEMPLATES.map((template) => template.key)).toEqual(["orderConfirmation", "quote"]);
        expect(templateByKey("orderConfirmation").needsInquiries).toBe(false);
        expect(templateByKey("quote").needsInquiries).toBe(true);
        for (const template of DEFAULT_TEMPLATES) {
            expect(template.name.length).toBeGreaterThan(0);
            expect(template.description.length).toBeGreaterThan(0);
        }
    });

    describe.each(DEFAULT_TEMPLATES.map((template) => [template.key, template] as const))("%s", (_key, template) => {
        const document = template.document as JsonObject;
        const styles = isObject(document.styles) ? document.styles : {};
        const data = asObject(document.data);

        it("is an A4 block document without stationery", () => {
            const page = asObject(document.page);
            expect(page.size).toBe("A4");
            expect(page.stationery).toBeUndefined();
            expect(Array.isArray(document.blocks) && document.blocks.length > 0).toBe(true);
        });

        it("uses only the blocks and properties the pdf app renders", () => {
            expect(blockIssues(document.blocks, "blocks", styles)).toEqual([]);
        });

        it("declares the record and the totals of the documentTotals node as required data", () => {
            expect(asObject(data.record).required).toBe(true);
            expect(asObject(data.totals)).toEqual(expect.objectContaining({ required: true, node: "ordermanagement.herp.app/documentTotals" }));
        });

        it("binds only declared sources with bindings the renderer reads", () => {
            const sources = [...Object.keys(data), ...ALWAYS_HANDED];
            const footer = asObject(document.page).footer;
            const blockTexts = stringsOf(document.blocks);
            expect(blockTexts.flatMap((text) => bindingIssues(text, sources))).toEqual([]);
            // The footer knows the page counters besides the record.
            expect(stringsOf(footer).flatMap((text) => bindingIssues(text.replace(/\{\{\s*pages?\s*\}\}/g, ""), ["record"]))).toEqual([]);
        });

        it("prints the positions with their images, prices, the totals and the taxes", () => {
            const images = positionImages(template);
            expect(images).toHaveLength(1);
            const fallbacks = stringsOf(images[0]?.fallback);
            expect([String(images[0]?.image), ...fallbacks]).toEqual(expect.arrayContaining([
                "{{context(item:/variant/previewImage;)}}",
                "{{context(item:/product/previewImage;)}}",
            ]));
            const texts = stringsOf(document.blocks);
            expect(texts).toEqual(expect.arrayContaining([
                "{{context(item:/display/unitPrice;)}}",
                "{{context(item:/display/totalPrice;)}}",
                "{{context(totals:/netTotal;)}}",
                "{{context(totals:/taxTotals;)}}",
                "{{context(totals:/grossTotal;)}}",
            ]));
        });
    });

    it("prints the order with its number, customer and both addresses", () => {
        const texts = stringsOf(templateByKey("orderConfirmation").document.blocks as Json);
        expect(texts).toEqual(expect.arrayContaining([
            "{{context(record:/orderNumber;)}}",
            "{{context(record:/customer/name;)}}",
            "{{context(record:/orderCustomerBillingAddress/street;)}}",
            "{{context(record:/orderCustomerDeliveryAddress/street;)}}",
        ]));
    });

    it("prints the inquiry with its number, its customer and the position image first", () => {
        const template = templateByKey("quote");
        const texts = stringsOf(template.document.blocks as Json);
        expect(texts).toEqual(expect.arrayContaining([
            "{{context(record:/inquiryNumber;)}}",
            "{{context(record:/customer/existingCustomer/name;)}}",
            "{{context(record:/customer/customerDetails/name;)}}",
        ]));
        expect(positionImages(template)[0]?.image).toBe("{{context(item:/positionImage;)}}");
    });
});
