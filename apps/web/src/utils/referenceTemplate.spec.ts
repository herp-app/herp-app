import { describe, expect, it } from "vitest";
import { derivePopulatePaths, templateContentPaths, usesHostContext } from "./referenceTemplate";

/**
 * @file Specs of the reference template helpers: the paths of the referenced record a label
 * template reads, the reference chains to populate for them, and whether the template also reads
 * keys of the host context.
 */

const ADDRESS = "{{context(referencedContent:/name;defaultValue:-)}}, {{context(referencedContent:/street;defaultValue:-)}}";

describe("templateContentPaths", () => {
    it("lists the paths of the referenced record a template reads, in their order and once", () => {
        expect(templateContentPaths(`${ADDRESS} {{context(referencedContent:/name)}}`)).toEqual(["name", "street"]);
    });

    it("writes nested paths with dots, also when the pill uses slashes", () => {
        expect(templateContentPaths("{{context(referencedContent:/product.title;defaultValue:-)}}")).toEqual(["product.title"]);
        expect(templateContentPaths("{{context(referencedContent:/product/title)}}")).toEqual(["product.title"]);
    });

    it("reads the legacy `field` key like referencedContent", () => {
        expect(templateContentPaths("{{context(field:./name;)}}")).toEqual(["name"]);
    });

    it("leaves out the keys of the host context and has nothing for plain text or no template", () => {
        expect(templateContentPaths("{{context(contentValues:/code)}} {{context(referencedContent:/title)}}")).toEqual(["title"]);
        expect(templateContentPaths("Select an article")).toEqual([]);
        expect(templateContentPaths(undefined)).toEqual([]);
    });
});

describe("derivePopulatePaths", () => {
    it("populates the reference chains of nested paths only", () => {
        expect(derivePopulatePaths(`${ADDRESS} {{context(referencedContent:/order.customer.name)}}`)).toEqual(["order", "order.customer"]);
    });
});

describe("usesHostContext", () => {
    it("is true when a pill reads a key of the host context", () => {
        expect(usesHostContext("{{context(referencedContent:/title)}} for {{context(currentUser:/name)}}")).toBe(true);
        expect(usesHostContext("{{context(contentValues:/code)}}")).toBe(true);
    });

    it("is false for pills of the referenced record only, plain text or no template", () => {
        expect(usesHostContext(ADDRESS)).toBe(false);
        expect(usesHostContext("{{context(field:./name;)}}")).toBe(false);
        expect(usesHostContext("plain")).toBe(false);
        expect(usesHostContext(undefined)).toBe(false);
    });
});
