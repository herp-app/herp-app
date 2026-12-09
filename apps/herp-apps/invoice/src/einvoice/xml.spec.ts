import { describe, expect, it } from "@jest/globals";
import { el, escapeXmlAttribute, escapeXmlText, keep, leaf, serializeXml } from "./xml.js";

/**
 * @file Specs for the small XML writer of the CII builder.
 */

describe("escaping", () => {
    it("escapes the markup characters of text", () => {
        expect(escapeXmlText("Holzwurm GmbH & Co. KG <Werk> \"A\" 'B'")).toBe("Holzwurm GmbH &amp; Co. KG &lt;Werk&gt; \"A\" 'B'");
    });

    it("escapes quotes in attributes", () => {
        expect(escapeXmlAttribute("a\"b&c<d")).toBe("a&quot;b&amp;c&lt;d");
    });

    it("drops characters XML 1.0 cannot carry and keeps line breaks and tabs", () => {
        expect(escapeXmlText("A\u0000B\u0007C\tD\nE")).toBe("AB" + "C\tD\nE");
    });

    it("turns Windows line breaks into plain line feeds", () => {
        expect(escapeXmlText("line1\r\nline2\rline3")).toBe("line1\nline2\nline3");
    });
});

describe("elements", () => {
    it("leaves out a leaf without a value", () => {
        expect(leaf("ram:Name", undefined)).toBeNull();
        expect(leaf("ram:Name", "")).toBeNull();
        expect(leaf("ram:Name", "   ")).toBeNull();
    });

    it("leaves out a container whose children are all left out", () => {
        expect(el("ram:Contact", leaf("ram:PersonName", undefined), null, undefined)).toBeNull();
    });

    it("keeps a required container even when it is empty", () => {
        const kept = keep("ram:ApplicableHeaderTradeDelivery");
        expect(kept.name).toBe("ram:ApplicableHeaderTradeDelivery");
        expect(kept.children).toEqual([]);
    });

    it("leaves out attributes without a value", () => {
        const node = leaf("ram:ID", "DE123456789", { schemeID: "VA", other: undefined });
        expect(node?.attributes).toEqual([["schemeID", "VA"]]);
    });

    it("flattens nested child lists", () => {
        const node = el("a", [leaf("b", "1"), [leaf("c", "2"), null]]);
        expect(node?.children.map((child) => child.name)).toEqual(["b", "c"]);
    });
});

describe("serializeXml", () => {
    it("writes a declaration, indents children and keeps text as it is", () => {
        const root = keep("root", leaf("a", "x & y", { id: "1" }), keep("empty"), el("b", leaf("c", "line1\nline2\n")));
        expect(serializeXml(root)).toBe(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
            "<root>\n" +
            "  <a id=\"1\">x &amp; y</a>\n" +
            "  <empty/>\n" +
            "  <b>\n" +
            "    <c>line1\nline2\n</c>\n" +
            "  </b>\n" +
            "</root>\n",
        );
    });
});
