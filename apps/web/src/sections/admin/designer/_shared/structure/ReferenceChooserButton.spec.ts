import { describe, expect, it } from "vitest";
import { isBuilderRepresentableFilter } from "./ReferenceChooserButton";

/**
 * `reference.filter` stays a JSON string (values may hold `{{...}}`
 * expressions) — this gate decides whether the field editor may offer the
 * visual filter builder or must keep the raw JSON editor so nothing gets
 * silently rewritten or lost.
 */
describe("isBuilderRepresentableFilter", () => {
    it("treats an empty value as representable (fresh field, builder from scratch)", () => {
        expect(isBuilderRepresentableFilter("")).toBe(true);
    });

    it("accepts operator-map conditions incl. expression pill values (the stored yml contract)", () => {
        // The hand-authored variant.field.yml shape the builder must be able to author.
        const stored = JSON.stringify({
            fields: { product: { $eq: "{{context(formValues:/product;error:Please select a product first)}}" } },
        });
        expect(isBuilderRepresentableFilter(stored)).toBe(true);
    });

    it("accepts multi-operator conditions and $and/$or groups", () => {
        expect(isBuilderRepresentableFilter(JSON.stringify({
            _hid: "",
            fields: { amount: { $gt: 1, $lt: 10 } },
        }))).toBe(true);
        expect(isBuilderRepresentableFilter(JSON.stringify({
            fields: { $or: [{ status: { $eq: "open" } }, { amount: { $gt: 1 } }] },
        }))).toBe(true);
    });

    it("accepts an empty fields map", () => {
        expect(isBuilderRepresentableFilter(JSON.stringify({ fields: {} }))).toBe(true);
    });

    it("rejects unreadable or non-IFilter JSON (raw editor keeps the data)", () => {
        expect(isBuilderRepresentableFilter("{not json")).toBe(false);
        expect(isBuilderRepresentableFilter("\"a string\"")).toBe(false);
        expect(isBuilderRepresentableFilter(JSON.stringify([1, 2]))).toBe(false);
        expect(isBuilderRepresentableFilter(JSON.stringify({ noFields: true }))).toBe(false);
    });

    it("rejects shapes the builder would not round-trip losslessly", () => {
        // Short form (no operator object) — the builder would drop it.
        expect(isBuilderRepresentableFilter(JSON.stringify({ fields: { status: "open" } }))).toBe(false);
        // $nor is not representable as a builder group.
        expect(isBuilderRepresentableFilter(JSON.stringify({
            fields: { $nor: [{ status: { $eq: "open" } }] },
        }))).toBe(false);
    });
});
