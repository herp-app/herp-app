import { compareSnapshots, applySnapshotPatch } from "./snapshotPatch.js";

describe("snapshotPatch", () => {

    it("produces an RFC-6902 patch between two snapshots", () => {
        const patch = compareSnapshots({ name: "old", amount: 1 }, { name: "new", amount: 1 });
        expect(patch).toEqual([{ op: "replace", path: "/name", value: "new" }]);
    });

    it("treats undefined sides as empty objects", () => {
        expect(compareSnapshots(undefined, { a: 1 })).toEqual([{ op: "add", path: "/a", value: 1 }]);
        expect(compareSnapshots({ a: 1 }, undefined)).toEqual([{ op: "remove", path: "/a" }]);
    });

    it("reconstructs the target snapshot by applying the patch (forward)", () => {
        const before = { name: "old", nested: { city: "Berlin" }, tags: ["a"] };
        const after = { name: "new", nested: { city: "Hamburg" }, tags: ["a", "b"] };
        const patch = compareSnapshots(before, after);
        expect(applySnapshotPatch(before, patch)).toEqual(after);
    });

    it("does not mutate the base snapshot", () => {
        const before = { name: "old" };
        const patch = compareSnapshots(before, { name: "new" });
        applySnapshotPatch(before, patch);
        expect(before).toEqual({ name: "old" });
    });

    it("round-trips an empty change to an unchanged document", () => {
        const doc = { a: 1, b: 2 };
        const patch = compareSnapshots(doc, doc);
        expect(patch).toEqual([]);
        expect(applySnapshotPatch(doc, patch)).toEqual(doc);
    });
});
