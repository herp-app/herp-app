import { computeFieldChanges } from "./computeFieldChanges.js";

describe("computeFieldChanges", () => {

    it("returns no changes for equal values", () => {
        const before = { name: "SYDE", amount: 5 };
        const after = { name: "SYDE", amount: 5 };
        expect(computeFieldChanges(before, after)).toEqual([]);
    });

    it("records a scalar change with before and after", () => {
        const changes = computeFieldChanges({ name: "old" }, { name: "new" });
        expect(changes).toEqual([{ path: "name", before: "old", after: "new" }]);
    });

    it("omits before when a field is set from absent", () => {
        const changes = computeFieldChanges({}, { orderedAt: "2026-05-11" });
        expect(changes).toEqual([{ path: "orderedAt", after: "2026-05-11" }]);
    });

    it("omits before when a field is set from null", () => {
        const changes = computeFieldChanges({ note: null }, { note: "hi" });
        expect(changes).toEqual([{ path: "note", after: "hi" }]);
    });

    it("omits after when a field is cleared to undefined", () => {
        const changes = computeFieldChanges({ note: "hi" }, {});
        expect(changes).toEqual([{ path: "note", before: "hi" }]);
    });

    it("omits after when a field is cleared to null", () => {
        const changes = computeFieldChanges({ note: "hi" }, { note: null });
        expect(changes).toEqual([{ path: "note", before: "hi" }]);
    });

    it("emits multiple changes for one save", () => {
        const changes = computeFieldChanges(
            { name: "old", amount: 1, status: "open" },
            { name: "new", amount: 2, status: "open" },
        );
        expect(changes).toEqual([
            { path: "name", before: "old", after: "new" },
            { path: "amount", before: 1, after: 2 },
        ]);
    });

    it("ignores system/identity fields by default", () => {
        const before = {
            _hid: "Content.a", type: "content", bundle: "Bundle.x", entity: "order",
            tenant: "T1", deleted: false,
            createdAt: new Date("2020-01-01"), createdBy: "User.a",
            updatedAt: new Date("2020-01-01"), updatedBy: "User.a",
            name: "old",
        };
        const after = {
            _hid: "Content.a", type: "content", bundle: "Bundle.x", entity: "order",
            tenant: "T2", deleted: true,
            createdAt: new Date("2020-01-01"), createdBy: "User.a",
            updatedAt: new Date("2026-01-01"), updatedBy: "User.b",
            name: "new",
        };
        expect(computeFieldChanges(before, after)).toEqual([
            { path: "name", before: "old", after: "new" },
        ]);
    });

    it("respects a custom ignored-paths set", () => {
        const changes = computeFieldChanges(
            { a: 1, b: 1 },
            { a: 2, b: 2 },
            { ignoredPaths: new Set(["b"]) },
        );
        expect(changes).toEqual([{ path: "a", before: 1, after: 2 }]);
    });

    describe("embedded containers with instance hids", () => {
        it("recurses into block/document values instead of comparing their instance hid", () => {
            // Real shape of an inquiry's customer block: stable Field_… instance
            // hids on the container while a leaf inside changes.
            const before = {
                customer: {
                    _hid: "Field_block_61f7fce3db983375bd8a4a68_customerDetails.6a3ba0acf72531c8b7a5bc3e",
                    customerDetails: {
                        _hid: "Field_document_61f7fe04345449a4467773fb_fields.6a3ba0acf72531c8b7a5bc40",
                        name: "Seitz Thomas",
                        phone: "+49151198273",
                    },
                },
            };
            const after = {
                customer: {
                    _hid: "Field_block_61f7fce3db983375bd8a4a68_customerDetails.6a3ba0acf72531c8b7a5bc3e",
                    customerDetails: {
                        _hid: "Field_document_61f7fe04345449a4467773fb_fields.6a3ba0acf72531c8b7a5bc40",
                        name: "Seitz Thomas",
                        phone: "+49151198999",
                    },
                },
            };
            expect(computeFieldChanges(before, after)).toEqual([
                { path: "customer.customerDetails.phone", before: "+49151198273", after: "+49151198999" },
            ]);
        });
    });

    describe("references", () => {
        it("treats equal hid strings as unchanged", () => {
            const changes = computeFieldChanges(
                { owner: "User.123" },
                { owner: "User.123" },
            );
            expect(changes).toEqual([]);
        });

        it("records a changed hid string", () => {
            const changes = computeFieldChanges(
                { owner: "User.123" },
                { owner: "User.456" },
            );
            expect(changes).toEqual([{ path: "owner", before: "User.123", after: "User.456" }]);
        });

        it("diffs a populated reference object by its _hid", () => {
            const changes = computeFieldChanges(
                { owner: { _hid: "User.123", realName: "Anna" } },
                { owner: { _hid: "User.456", realName: "Bob" } },
            );
            expect(changes).toEqual([{ path: "owner", before: "User.123", after: "User.456" }]);
        });

        it("treats a populated reference equal to its own hid string as unchanged", () => {
            const changes = computeFieldChanges(
                { owner: { _hid: "User.123", realName: "Anna" } },
                { owner: "User.123" },
            );
            expect(changes).toEqual([]);
        });

        it("normalises a populated reference to its hid in the recorded change", () => {
            const changes = computeFieldChanges(
                { owner: "User.123" },
                { owner: { _hid: "User.456", realName: "Bob" } },
            );
            expect(changes).toEqual([{ path: "owner", before: "User.123", after: "User.456" }]);
        });
    });

    describe("nested objects", () => {
        it("recurses and reports the changed leaf path", () => {
            const changes = computeFieldChanges(
                { address: { city: "Berlin", zip: "10115" } },
                { address: { city: "Hamburg", zip: "10115" } },
            );
            expect(changes).toEqual([{ path: "address.city", before: "Berlin", after: "Hamburg" }]);
        });

        it("reports a leaf set inside a nested object", () => {
            const changes = computeFieldChanges(
                { address: { city: "Berlin" } },
                { address: { city: "Berlin", zip: "10115" } },
            );
            expect(changes).toEqual([{ path: "address.zip", after: "10115" }]);
        });

        it("treats object→scalar as a single leaf change", () => {
            const changes = computeFieldChanges(
                { address: { city: "Berlin" } },
                { address: "unknown" },
            );
            expect(changes).toEqual([{ path: "address", before: { city: "Berlin" }, after: "unknown" }]);
        });
    });

    describe("arrays", () => {
        it("treats arrays as a scalar leaf (whole array before/after)", () => {
            const changes = computeFieldChanges(
                { tags: ["a", "b"] },
                { tags: ["a", "b", "c"] },
            );
            expect(changes).toEqual([{ path: "tags", before: ["a", "b"], after: ["a", "b", "c"] }]);
        });

        it("reports no change for equal arrays", () => {
            const changes = computeFieldChanges(
                { tags: ["a", "b"] },
                { tags: ["a", "b"] },
            );
            expect(changes).toEqual([]);
        });
    });

    describe("dates", () => {
        it("reports a changed date", () => {
            const before = { due: new Date("2026-05-11T00:00:00Z") };
            const after = { due: new Date("2026-06-01T00:00:00Z") };
            const changes = computeFieldChanges(before, after);
            expect(changes).toHaveLength(1);
            expect(changes[0].path).toBe("due");
        });

        it("reports no change for equal dates", () => {
            const before = { due: new Date("2026-05-11T00:00:00Z") };
            const after = { due: new Date("2026-05-11T00:00:00Z") };
            expect(computeFieldChanges(before, after)).toEqual([]);
        });
    });

    it("handles undefined before (create-like) and after (delete-like)", () => {
        expect(computeFieldChanges(undefined, { name: "x" })).toEqual([
            { path: "name", after: "x" },
        ]);
        expect(computeFieldChanges({ name: "x" }, undefined)).toEqual([
            { path: "name", before: "x" },
        ]);
    });
});
