import { CONFIG_TYPES } from "herp-types";
import { describe, expect, it } from "vitest";
import getFetchPathById from "./getFetchPathById";

/**
 * @file Unit tests of `getFetchPathById`: every CONFIG_TYPES row answers its `restPath` for its
 * prefix and for a hid of it, a family member answers its family's row, content types answer their
 * content path, and whatever no endpoint serves by hid answers undefined instead of a guessed plural.
 */

const HEX = "6ae8ca730a6b740e214e0b88";

describe("getFetchPathById", () => {
    const rows = CONFIG_TYPES.map((row) => [row.prefix, "restPath" in row ? row.restPath : undefined] as const);

    it.each(rows)("%s reads the restPath of its row: %s", (prefix, restPath) => {
        expect(getFetchPathById(prefix)).toBe(restPath);
        expect(getFetchPathById(`${prefix}.${HEX}`)).toBe(restPath);
    });

    it.each([
        ["LayoutEmbedded", "/layouts/embedded"],
        ["FieldWidgetType", "/fieldWidgets/types"],
        ["FieldWidget", "/fieldWidgets"],
        ["AssetType", "/asset-types"],
    ])("%s is not a guessed plural: %s", (prefix, path) => {
        expect(getFetchPathById(prefix)).toBe(path);
    });

    it("answers a family member with its family's row", () => {
        expect(getFetchPathById("Field__string")).toBe("/fields");
        expect(getFetchPathById(`Field__string.${HEX}`)).toBe("/fields");
    });

    it("answers a content type with its content path", () => {
        expect(getFetchPathById("Content__crm__customers")).toBe("/content/crm/customers");
        expect(getFetchPathById(`Content__crm__customers.${HEX}`)).toBe("/content/crm/customers");
    });

    it.each(["Translation", "AppInstance", "AppSettings", "List", "Counter"])("%s has no restPath and no path", (prefix) => {
        expect(getFetchPathById(prefix)).toBeUndefined();
        expect(getFetchPathById(`${prefix}.${HEX}`)).toBeUndefined();
    });

    it.each(["User", "Content", "Content__crm", "EntityWithSuffix", "entity", ""])("%j names no endpoint", (type) => {
        expect(getFetchPathById(type)).toBeUndefined();
    });
});
