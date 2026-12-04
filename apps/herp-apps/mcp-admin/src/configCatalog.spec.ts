import { describe, expect, it } from "@jest/globals";
import { CONFIG_TYPES } from "herp-types";
import { CONFIG_CATALOG, catalogEntryOf, isHidOfEntry } from "./configCatalog.js";

/**
 * @file Specs of the config catalog: which types the admin tools know, the paths they call, what
 * may be written or deleted per type, and which hids belong to a type.
 */

const row = (type: string) => {
    const entry = catalogEntryOf(type);
    if (!entry) throw new Error(`no catalog row for ${type}`);
    return entry;
};

describe("CONFIG_CATALOG", () => {
    it("holds exactly the allowed types", () => {
        expect(CONFIG_CATALOG.map((entry) => entry.type).sort()).toEqual([
            "assetType", "bundle", "dashboard", "display", "entity", "field", "fieldWidget", "fieldWidgetType",
            "form", "layout", "layoutEmbedded", "menu", "persona", "timeline", "view", "workflow",
        ]);
    });

    it.each(["app", "appInstance", "appSettings", "list", "counter", "translation"])("leaves out %s", (type) => {
        expect(catalogEntryOf(type)).toBeUndefined();
    });

    it("gives every row the path and the hid prefix of the core's type table", () => {
        for (const entry of CONFIG_CATALOG) {
            const core = CONFIG_TYPES.find((info) => info.type === entry.type);
            expect(core).toBeDefined();
            expect(entry.path).toMatch(/^\/[A-Za-z/-]+$/);
            expect(entry.path).toBe(core && "restPath" in core ? core.restPath : undefined);
            expect(entry.prefix).toBe(core?.prefix);
        }
    });

    it("knows the path of some types by heart", () => {
        expect(row("assetType").path).toBe("/asset-types");
        expect(row("fieldWidgetType").path).toBe("/fieldWidgets/types");
        expect(row("layoutEmbedded").path).toBe("/layouts/embedded");
    });

    it.each(["bundle", "menu", "persona", "assetType", "timeline", "workflow"])("%s has a schema and may be written and deleted", (type) => {
        expect(row(type)).toMatchObject({ schemaPath: `${row(type).path}/schema`, write: true, remove: true });
    });

    it.each(["entity", "form", "view", "display", "dashboard", "layout"])("%s has a schema and may be written, not deleted", (type) => {
        expect(row(type)).toMatchObject({ schemaPath: `${row(type).path}/schema`, write: true, remove: false });
    });

    it("field has no schema path and may be written, not deleted", () => {
        expect(row("field")).toMatchObject({ write: true, remove: false });
        expect(row("field").schemaPath).toBeUndefined();
    });

    it("fieldWidget has no schema path and may be written and deleted", () => {
        expect(row("fieldWidget")).toMatchObject({ write: true, remove: true });
        expect(row("fieldWidget").schemaPath).toBeUndefined();
    });

    it.each(["fieldWidgetType", "layoutEmbedded"])("%s is read only and has no schema path", (type) => {
        expect(row(type)).toMatchObject({ write: false, remove: false });
        expect(row(type).schemaPath).toBeUndefined();
    });
});

describe("catalogEntryOf", () => {
    it.each(["constructor", "__proto__", "toString", "hasOwnProperty", "", "Entity", 7, null, undefined, ["entity"]])("knows no type %p", (type) => {
        expect(catalogEntryOf(type)).toBeUndefined();
    });
});

describe("isHidOfEntry", () => {
    it("takes a hid of the type", () => {
        expect(isHidOfEntry(row("entity"), "Entity.6afc25f94376153374c325e2")).toBe(true);
        expect(isHidOfEntry(row("fieldWidgetType"), "FieldWidgetType.6af43532ca6cf70b30b86064")).toBe(true);
    });

    it("takes a field hid with its field type", () => {
        expect(isHidOfEntry(row("field"), "Field__string.6afc2120ab17a3c565b8dd24")).toBe(true);
        expect(isHidOfEntry(row("field"), "Field__referenceMultiple.6afc2120ab17a3c565b8dd24")).toBe(true);
    });

    it("refuses a hid of another type", () => {
        expect(isHidOfEntry(row("entity"), "Bundle.6afc25f94376153374c325e2")).toBe(false);
        expect(isHidOfEntry(row("fieldWidget"), "FieldWidgetType.6af43532ca6cf70b30b86064")).toBe(false);
        expect(isHidOfEntry(row("layout"), "LayoutEmbedded.6af43532ca6cf70b30b86064")).toBe(false);
        expect(isHidOfEntry(row("entity"), "Entity__x.6afc25f94376153374c325e2")).toBe(false);
        expect(isHidOfEntry(row("field"), "FieldWidget.6afc2120ab17a3c565b8dd24")).toBe(false);
        expect(isHidOfEntry(row("field"), "Field.6afc2120ab17a3c565b8dd24")).toBe(false);
    });

    it.each([
        "Entity.1/schema", "Entity.1?populateLevel=5", "Entity.1#x", "Entity.1.2", "Entity.", "Entity", "Entity. 1",
        "Entity.%2e%2e", "Field__a/b.1", "Field__string.1/../x", "../Entity.1",
    ])("refuses %p, it would change the path", (hid) => {
        expect(isHidOfEntry(row("entity"), hid)).toBe(false);
        expect(isHidOfEntry(row("field"), hid)).toBe(false);
    });

    it.each([undefined, null, 7, {}, ["Entity.1"]])("refuses %p, it is no text", (hid) => {
        expect(isHidOfEntry(row("entity"), hid)).toBe(false);
    });
});
