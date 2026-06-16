import { parseContentType, referenceTargets } from "./ReferenceGraphService.js";

describe("ReferenceGraphService helpers", () => {
    describe("referenceTargets", () => {
        it("reads a single reference target", () => {
            expect(referenceTargets({ fieldType: "reference", reference: { type: "Content__crm__customer" } }))
                .toEqual(["Content__crm__customer"]);
        });
        it("reads multiple reference targets", () => {
            expect(referenceTargets({
                fieldType: "referenceMultiple",
                references: [{ type: "Content__crm__customer" }, { type: "Content__catalog__product" }],
            })).toEqual(["Content__crm__customer", "Content__catalog__product"]);
        });
        it("ignores non-reference and backwards fields", () => {
            expect(referenceTargets({ fieldType: "string" })).toEqual([]);
            expect(referenceTargets({ fieldType: "referenceBackwards", reference: { type: "Content__crm__customer" } })).toEqual([]);
            expect(referenceTargets({ fieldType: "reference" })).toEqual([]);
        });
    });

    describe("parseContentType", () => {
        it("parses a content reference target", () => {
            expect(parseContentType("Content__ordermanagement__inquiry"))
                .toEqual({ bundle: "ordermanagement", entity: "inquiry" });
        });
        it("returns undefined for non-content targets", () => {
            expect(parseContentType("Entity")).toBeUndefined();
            expect(parseContentType("Bundle")).toBeUndefined();
            expect(parseContentType("Content__only")).toBeUndefined();
        });
    });
});
