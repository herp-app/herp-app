import { compareSnapshots, applySnapshotPatch } from "./snapshotPatch.js";

/**
 * @file Specs for the RFC-6902 helpers over version snapshots: compare, apply and the date handling
 * (dates count as ISO strings, so a changed date is one replace op and not one op per character).
 */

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

    it("compares a changed date as one replace op with the ISO string", () => {
        const patch = compareSnapshots(
            { name: "a", deliveryAt: new Date("2026-01-01T00:00:00.000Z") },
            { name: "a", deliveryAt: new Date("2026-02-01T08:30:00.000Z") },
        );
        expect(patch).toEqual([{ op: "replace", path: "/deliveryAt", value: "2026-02-01T08:30:00.000Z" }]);
    });

    it("compares nested dates in objects and arrays as ISO strings", () => {
        const patch = compareSnapshots(
            { period: { start: new Date("2026-01-01T00:00:00.000Z") }, dates: [new Date("2026-01-01T00:00:00.000Z")] },
            { period: { start: new Date("2026-01-02T00:00:00.000Z") }, dates: [new Date("2026-01-03T00:00:00.000Z")] },
        );
        expect(patch).toEqual(expect.arrayContaining([
            { op: "replace", path: "/period/start", value: "2026-01-02T00:00:00.000Z" },
            { op: "replace", path: "/dates/0", value: "2026-01-03T00:00:00.000Z" },
        ]));
        expect(patch).toHaveLength(2);
    });

    it("sees no change between a date and the same moment as ISO string", () => {
        const patch = compareSnapshots(
            { deliveryAt: "2026-01-01T00:00:00.000Z" },
            { deliveryAt: new Date("2026-01-01T00:00:00.000Z") },
        );
        expect(patch).toEqual([]);
    });

    it("sees no change when the same date is on both sides", () => {
        const patch = compareSnapshots(
            { name: "a", deliveryAt: new Date("2026-01-01T00:00:00.000Z"), period: { start: new Date("2026-03-01T09:00:00.000Z") } },
            { name: "a", deliveryAt: new Date("2026-01-01T00:00:00.000Z"), period: { start: new Date("2026-03-01T09:00:00.000Z") } },
        );
        expect(patch).toEqual([]);
    });

    it("sees no change between a date before and the same moment as ISO string after", () => {
        const patch = compareSnapshots(
            { deliveryAt: new Date("2026-01-01T00:00:00.000Z") },
            { deliveryAt: "2026-01-01T00:00:00.000Z" },
        );
        expect(patch).toEqual([]);
    });

    it("adds a new date as its ISO string", () => {
        const patch = compareSnapshots({}, { deliveryAt: new Date("2026-01-01T00:00:00.000Z") });
        expect(patch).toEqual([{ op: "add", path: "/deliveryAt", value: "2026-01-01T00:00:00.000Z" }]);
    });

    it("does not change the snapshots it compares", () => {
        const date = new Date("2026-01-01T00:00:00.000Z");
        const before = { deliveryAt: date };
        compareSnapshots(before, { deliveryAt: new Date("2026-02-01T00:00:00.000Z") });
        expect(before.deliveryAt).toBe(date);
    });

    it("reconstructs a snapshot with dates as ISO strings", () => {
        const before = { deliveryAt: new Date("2026-01-01T00:00:00.000Z"), name: "old" };
        const after = { deliveryAt: new Date("2026-02-01T00:00:00.000Z"), name: "new" };
        const patch = compareSnapshots(before, after);
        expect(applySnapshotPatch(before, patch)).toEqual({ deliveryAt: "2026-02-01T00:00:00.000Z", name: "new" });
    });
});
