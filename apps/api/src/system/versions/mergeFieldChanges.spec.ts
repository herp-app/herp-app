import { mergeFieldChanges } from "./mergeFieldChanges.js";

describe("mergeFieldChanges", () => {
    it("keeps the first before and the last after of a path touched by both diffs", () => {
        expect(mergeFieldChanges(
            [{ path: "name", before: "a", after: "b" }],
            [{ path: "name", before: "b", after: "c" }],
        )).toEqual([{ path: "name", before: "a", after: "c" }]);
    });

    it("keeps paths only one side touched", () => {
        expect(mergeFieldChanges(
            [{ path: "name", before: "a", after: "b" }],
            [{ path: "amount", before: 1, after: 2 }],
        )).toEqual([
            { path: "name", before: "a", after: "b" },
            { path: "amount", before: 1, after: 2 },
        ]);
    });

    it("drops a path that was edited and reverted within the window", () => {
        expect(mergeFieldChanges(
            [{ path: "name", before: "a", after: "b" }],
            [{ path: "name", before: "b", after: "a" }],
        )).toEqual([]);
    });

    it("nets a set-then-cleared path out and keeps a cleared-then-set one", () => {
        expect(mergeFieldChanges(
            [{ path: "note", after: "x" }],
            [{ path: "note", before: "x" }],
        )).toEqual([]);
        expect(mergeFieldChanges(
            [{ path: "note", before: "x" }],
            [{ path: "note", after: "y" }],
        )).toEqual([{ path: "note", before: "x", after: "y" }]);
    });
});
