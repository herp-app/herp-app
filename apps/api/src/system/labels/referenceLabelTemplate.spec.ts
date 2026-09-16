import { deriveLabelPopulatePaths, isLabelTemplate, resolveLabelTemplate } from "./referenceLabelTemplate.js";

describe("referenceLabelTemplate", () => {
    const template = "{{context(referencedContent:/createdAt;defaultValue:-)}} · {{context(referencedContent:/resultCalculation.calculationNumber;defaultValue:-)}}";

    it("recognises only templates with expressions", () => {
        expect(isLabelTemplate(template)).toBe(true);
        expect(isLabelTemplate("plain text")).toBe(false);
        expect(isLabelTemplate("")).toBe(false);
        expect(isLabelTemplate(undefined)).toBe(false);
    });

    it("derives the reference paths the template walks", () => {
        expect(deriveLabelPopulatePaths(template)).toEqual(["resultCalculation"]);
        expect(deriveLabelPopulatePaths("{{context(field:./a/b/c)}}")).toEqual(["a", "a.b"]);
        expect(deriveLabelPopulatePaths("{{context(referencedContent:./number)}}")).toEqual([]);
    });

    it("reads nested paths from the populated document and direct fields from the values", () => {
        const values = { _hid: "Content__x__y.1", createdAt: "2026-09-01", resultCalculation: "Content__x__z.2" };
        const populated = { ...values, resultCalculation: { _hid: "Content__x__z.2", calculationNumber: "K-42" } };
        expect(resolveLabelTemplate(template, values, populated)).toBe("2026-09-01 · K-42");
    });

    it("falls back to the expression default when a path is missing", () => {
        const values = { _hid: "Content__x__y.1", createdAt: "2026-09-01" };
        expect(resolveLabelTemplate(template, values)).toBe("2026-09-01 · -");
    });

    it("collapses the whitespace of multi-line templates", () => {
        const values = { _hid: "Content__x__y.1", number: "A-1", name: "Alu" };
        expect(resolveLabelTemplate("{{context(referencedContent:./number)}}\n  {{context(referencedContent:./name)}}", values)).toBe("A-1 Alu");
    });
});
