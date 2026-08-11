import { stableHash, stableStringify } from "./stableHash.js";

describe("stableStringify", () => {
    it("sorts object keys recursively", () => {
        expect(stableStringify({ b: 1, a: 2 })).toBe(stableStringify({ a: 2, b: 1 }));
        expect(stableStringify({ a: { y: 1, x: 2 } })).toBe(
            stableStringify({ a: { x: 2, y: 1 } }),
        );
    });

    it("serialises dates as ISO strings", () => {
        const d = new Date("2025-01-01T00:00:00.000Z");
        expect(stableStringify({ d })).toContain("2025-01-01T00:00:00.000Z");
    });

    it("preserves array order", () => {
        expect(stableStringify([1, 2, 3])).not.toBe(stableStringify([3, 2, 1]));
    });
});

describe("stableHash", () => {
    it("returns identical digests for re-ordered keys", () => {
        const a = stableHash({ id: 1, name: "x", count: 4 });
        const b = stableHash({ count: 4, id: 1, name: "x" });
        expect(a).toBe(b);
    });

    it("changes when a value changes", () => {
        expect(stableHash({ a: 1 })).not.toBe(stableHash({ a: 2 }));
    });

    it("ignores keys passed in the ignore list", () => {
        const a = stableHash({ name: "x", updatedAt: "t1" }, ["updatedAt"]);
        const b = stableHash({ name: "x", updatedAt: "t2" }, ["updatedAt"]);
        expect(a).toBe(b);
    });
});
