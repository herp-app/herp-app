import { CONFIG_TYPES, toHid } from "herp-types";
import { describe, expect, it } from "vitest";
import getRestPath from "./getRestPath";

/**
 * @file Unit tests of `getRestPath`. Every CONFIG_TYPES row answers its `restPath` for its prefix
 * and for a hid of it. A family member answers the row of its family. A content type answers its
 * content path. A type that no endpoint serves by hid answers undefined, not a guessed plural.
 */

const HEX = "6ae8ca730a6b740e214e0b88";

describe("getRestPath", () => {
    const rows = CONFIG_TYPES.map((row) => [row.prefix, "restPath" in row ? row.restPath : undefined] as const);

    it.each(rows)("%s reads the restPath of its row: %s", (prefix, restPath) => {
        expect(getRestPath(prefix)).toBe(restPath);
        expect(getRestPath(toHid(prefix, HEX))).toBe(restPath);
    });

    it.each([
        ["LayoutEmbedded", "/layouts/embedded"],
        ["FieldWidgetType", "/fieldWidgets/types"],
        ["FieldWidget", "/fieldWidgets"],
        ["AssetType", "/asset-types"],
    ])("%s is not a guessed plural: %s", (prefix, path) => {
        expect(getRestPath(prefix)).toBe(path);
    });

    it("answers a family member with its family's row", () => {
        expect(getRestPath("Field__string")).toBe("/fields");
        expect(getRestPath(toHid("Field__string", HEX))).toBe("/fields");
    });

    it("answers a content type with its content path", () => {
        expect(getRestPath("Content__crm__customers")).toBe("/content/crm/customers");
        expect(getRestPath(toHid("Content__crm__customers", HEX))).toBe("/content/crm/customers");
    });

    it.each(["Translation", "AppInstance", "AppSettings", "List", "Counter"])("%s has no restPath and no path", (prefix) => {
        expect(getRestPath(prefix)).toBeUndefined();
        expect(getRestPath(toHid(prefix, HEX))).toBeUndefined();
    });

    it.each(["User", "Content", "Content__crm", "EntityWithSuffix", "entity", ""])("%j names no endpoint", (type) => {
        expect(getRestPath(type)).toBeUndefined();
    });
});
