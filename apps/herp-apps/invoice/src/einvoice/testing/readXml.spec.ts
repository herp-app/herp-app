import { describe, expect, it } from "@jest/globals";
import { childNames, findAll, readXml, textAt, textsAt } from "./readXml.js";

/**
 * @file Specs for the minimal XML reader the e-invoice specs use to read their own output back.
 */

describe("readXml", () => {
    it("reads elements, attributes, text and entities", () => {
        const root = readXml("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<a x=\"1 &amp; 2\">\n  <b>Holz &amp; Co &lt;3&gt; &#35;</b>\n  <c/>\n  <b>two</b>\n</a>\n");
        expect(root.name).toBe("a");
        expect(root.attributes).toEqual({ x: "1 & 2" });
        expect(childNames(root)).toEqual(["b", "c", "b"]);
        expect(textsAt(root, "b")).toEqual(["Holz & Co <3> #", "two"]);
        expect(textAt(root, "c")).toBe("");
        expect(textAt(root, "missing")).toBeUndefined();
    });

    it("follows paths and keeps line breaks inside text", () => {
        const root = readXml("<r><p><q n=\"1\">a\nb\n</q></p><p><q>c</q></p></r>");
        expect(findAll(root, "p/q").length).toBe(2);
        expect(findAll(root, "p/q")[0].attributes.n).toBe("1");
        expect(textAt(root, "p/q")).toBe("a\nb\n");
    });

    it("rejects XML that is not well-formed", () => {
        expect(() => readXml("<a><b></a></b>")).toThrow();
        expect(() => readXml("<a>x & y</a>")).toThrow();
        expect(() => readXml("<a>x < y</a>")).toThrow();
        expect(() => readXml("<a>")).toThrow();
        expect(() => readXml("<a></a><b></b>")).toThrow();
    });
});
