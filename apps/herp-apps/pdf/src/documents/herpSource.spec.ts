import { describe, expect, it } from "@jest/globals";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { IValues } from "herp-types";
import { HerpDocumentSource } from "./herpSource.js";

/**
 * The source reads the template out of the record by FIELD NAME, and that
 * name lives in the app's shipped config. Pinning both together is the point:
 * a renamed field must fail here, not as "no readable template document" at
 * the first render.
 */
describe("HerpDocumentSource", () => {

    const fieldName = /^name:\s*(\S+)/m.exec(
        readFileSync(join(process.cwd(), "config/fields/templateDocument.field.yml"), "utf8"),
    )?.[1];

    function source(record: Record<string, unknown>) {
        return new HerpDocumentSource(
            {
                getRaw: async <T extends IValues>() => ({ _hid: "Content__pdf__pdfTemplate.1", ...record }) as unknown as T,
                listRaw: async <T extends IValues>() => ({ data: [{ _hid: "Content__pdf__pdfTemplate.1", ...record }] as unknown as T[], length: 1 }),
            },
            { getBinary: async () => ({ data: Buffer.from("x"), contentType: "image/png" }), get: unusedGet },
        );
    }

    async function unusedGet<T>(): Promise<{ data: T }> {
        throw new Error("not expected");
    }

    /** A source whose translations answer with `strings` (or fail). */
    function translated(strings: Record<string, string> | Error, paths: string[] = []) {
        return new HerpDocumentSource(
            {
                getRaw: async <T extends IValues>() => ({}) as unknown as T,
                listRaw: async <T extends IValues>() => ({ data: [] as unknown as T[], length: 0 }),
            },
            {
                getBinary: async () => ({ data: Buffer.from("x") }),
                get: async <T>(path: string) => {
                    paths.push(path);
                    if (strings instanceof Error) throw strings;
                    return { data: { language: "de", strings } as unknown as T };
                },
            },
        );
    }

    it("reads the date pattern from the translation's dateInputFormat", async () => {
        const paths: string[] = [];

        expect(await translated({ dateInputFormat: " dd.MM.yyyy " }, paths).datePattern("de")).toBe("dd.MM.yyyy");
        expect(paths).toEqual(["/translations/de"]);
    });

    it("has no date pattern when the translation leaves it out or cannot be read", async () => {
        expect(await translated({}).datePattern("de")).toBeUndefined();
        expect(await translated({ dateInputFormat: "" }).datePattern("de")).toBeUndefined();
        expect(await translated({ dateInputFormat: "dateInputFormat" }).datePattern("de")).toBeUndefined();
        expect(await translated(new Error("no translation for xx")).datePattern("xx")).toBeUndefined();
    });

    it("reads the template from the field the shipped entity declares", async () => {
        expect(fieldName).toBe("templateDocument");

        const template = await source({ [String(fieldName)]: '{"blocks":[{"type":"text","value":"Hallo"}]}' })
            .template({ hid: "Content__pdf__pdfTemplate.1" });

        expect(template.blocks).toHaveLength(1);
    });

    it("accepts an already parsed template object", async () => {
        const template = await source({ templateDocument: { blocks: [] } }).template({ hid: "T.1" });

        expect(template.blocks).toEqual([]);
    });

    it("names the record when the document is unreadable", async () => {
        await expect(source({ templateDocument: "{ not json" }).template({ hid: "Content__pdf__pdfTemplate.1" }))
            .rejects.toThrow(/Content__pdf__pdfTemplate.1 carries no readable template document/);
    });

    it("requires blocks", async () => {
        await expect(source({ templateDocument: "{}" }).template({ hid: "T.1" })).rejects.toThrow(/has no blocks/);
    });

    it("leaves the page setup alone when the record names no stationery", async () => {
        const template = await source({ templateDocument: '{"blocks":[],"page":{"size":"A4"}}' }).template({ hid: "T.1" });

        expect(template.page).toEqual({ size: "A4" });
    });

    it("takes the stationery key from the record", async () => {
        const template = await source({
            templateDocument: '{"blocks":[],"page":{"stationery":"old"}}',
            templateStationery: " default ",
        }).template({ hid: "T.1" });

        expect(template.page?.stationery).toBe("default");
    });

    it("leaves the document's stationery key alone when the record names none", async () => {
        const template = await source({ templateDocument: '{"blocks":[],"page":{"stationery":"neutral"}}' })
            .template({ hid: "T.1" });

        expect(template.page?.stationery).toBe("neutral");
    });

    it("strips the asset prefix for the blob route", async () => {
        const paths: string[] = [];
        const reader = new HerpDocumentSource(
            {
                getRaw: async <T extends IValues>() => ({}) as unknown as T,
                listRaw: async <T extends IValues>() => ({ data: [] as unknown as T[], length: 0 }),
            },
            { getBinary: async (path) => { paths.push(path); return { data: Buffer.from("x") }; }, get: unusedGet },
        );

        await reader.asset("Content__system__assets.abc", true);

        expect(paths).toEqual(["/assets/abc/preview"]);
    });
});
