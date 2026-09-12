import { rewriteRegexOperators } from "./helper.js";

describe("rewriteRegexOperators", () => {
    it("folds $options into the RegExp and drops the sibling operator", () => {
        const query = rewriteRegexOperators({ title: { $regex: "foo", $options: "i" } });
        const title = query.title as { $regex: RegExp; $options?: string };
        expect(title.$regex).toBeInstanceOf(RegExp);
        expect(title.$regex.source).toBe("foo");
        expect(title.$regex.flags).toBe("i");
        expect("$options" in title).toBe(false);
    });

    it("keeps the case-insensitive default without $options and leaves other operators alone", () => {
        const query = rewriteRegexOperators({ $and: [{ sku: { $regex: "^a-57" } }, { amount: { $gt: 3 } }] });
        const [first, second] = query.$and as Array<Record<string, Record<string, unknown>>>;
        expect((first.sku.$regex as RegExp).flags).toBe("i");
        expect(second.amount).toEqual({ $gt: 3 });
    });

    it("passes an operand that is already a RegExp through unchanged", () => {
        const pattern = /bar/m;
        const query = rewriteRegexOperators({ title: { $regex: pattern, $options: "i" } });
        expect((query.title as { $regex: RegExp }).$regex).toBe(pattern);
    });
});
