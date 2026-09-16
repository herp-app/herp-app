import { describe, expect, it } from "vitest";
import { decodeNumericEntities, normalizeEditorMarkdown } from "./markdownText";

describe("markdownText", () => {
    it("decodes the whitespace references the editor writes", () => {
        expect(decodeNumericEntities("Größe&#x20;")).toBe("Größe ");
        expect(decodeNumericEntities("a&#32;b&#xE4;")).toBe("a bä");
    });

    it("keeps markup characters encoded", () => {
        expect(decodeNumericEntities("1 &#x3C; 2 &#38; 3 &#62; 0")).toBe("1 &#x3C; 2 &#38; 3 &#62; 0");
        expect(decodeNumericEntities("&#xZZ; &#99999999;")).toBe("&#xZZ; &#99999999;");
    });

    it("normalizes the editor output for storage", () => {
        expect(normalizeEditorMarkdown("bisher 2tlg./4tlg. bei der Größe&#x20;\n\nzweiter Absatz&#x20;  \nEnde")).toBe("bisher 2tlg./4tlg. bei der Größe\n\nzweiter Absatz\nEnde");
        expect(normalizeEditorMarkdown("hart\\\numbruch")).toBe("hart\\\numbruch");
    });
});
