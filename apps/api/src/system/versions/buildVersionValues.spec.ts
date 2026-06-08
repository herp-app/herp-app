import { buildVersionValues, changesForAction } from "./buildVersionValues.js";
import type { IContentChangeInput } from "./buildVersionValues.js";

const NOW = new Date("2026-05-30T12:00:00Z");

describe("changesForAction", () => {
    it("returns the field diff for an update", () => {
        const input: IContentChangeInput = {
            action: "update",
            parentHid: "Content.abc",
            before: { name: "old" },
            after: { name: "new" },
        };
        expect(changesForAction(input)).toEqual([{ path: "name", before: "old", after: "new" }]);
    });

    it("returns no changes for a create (milestone only)", () => {
        const input: IContentChangeInput = {
            action: "create",
            parentHid: "Content.abc",
            after: { name: "new", amount: 5 },
        };
        expect(changesForAction(input)).toEqual([]);
    });

    it("returns no changes for a delete (milestone only)", () => {
        const input: IContentChangeInput = {
            action: "delete",
            parentHid: "Content.abc",
            before: { name: "old" },
        };
        expect(changesForAction(input)).toEqual([]);
    });
});

describe("buildVersionValues", () => {
    it("builds an update version with serialized changes", () => {
        const input: IContentChangeInput = {
            action: "update",
            parentHid: "Content.abc",
            before: { name: "old", amount: 1 },
            after: { name: "new", amount: 2 },
            actor: "User.123",
        };
        const values = buildVersionValues(input, NOW);
        expect(values.parent).toBe("Content.abc");
        expect(values.action).toBe("update");
        expect(JSON.parse(values.changes)).toEqual([
            { path: "name", before: "old", after: "new" },
            { path: "amount", before: 1, after: 2 },
        ]);
        expect(values.createdBy).toBe("User.123");
        expect(values.updatedBy).toBe("User.123");
        expect(values.createdAt).toBe(NOW);
        expect(values.updatedAt).toBe(NOW);
    });

    it("builds a create version with empty changes", () => {
        const input: IContentChangeInput = {
            action: "create",
            parentHid: "Content.abc",
            after: { name: "new" },
            actor: "User.123",
        };
        const values = buildVersionValues(input, NOW);
        expect(values.action).toBe("create");
        expect(values.changes).toBe("[]");
    });

    it("builds a delete version with empty changes", () => {
        const input: IContentChangeInput = {
            action: "delete",
            parentHid: "Content.abc",
            before: { name: "old" },
            actor: "User.123",
        };
        const values = buildVersionValues(input, NOW);
        expect(values.action).toBe("delete");
        expect(values.changes).toBe("[]");
    });

    it("carries tenant when present", () => {
        const values = buildVersionValues({
            action: "update",
            parentHid: "Content.abc",
            before: { name: "a" },
            after: { name: "b" },
            tenant: "Tenant.T1",
        }, NOW);
        expect(values.tenant).toBe("Tenant.T1");
    });

    it("omits actor and tenant when absent", () => {
        const values = buildVersionValues({
            action: "update",
            parentHid: "Content.abc",
            before: { name: "a" },
            after: { name: "b" },
        }, NOW);
        expect(values).not.toHaveProperty("createdBy");
        expect(values).not.toHaveProperty("updatedBy");
        expect(values).not.toHaveProperty("tenant");
    });

    it("does not mutate the clock value", () => {
        const values = buildVersionValues({
            action: "create",
            parentHid: "Content.abc",
            after: {},
        }, NOW);
        expect(values.createdAt.getTime()).toBe(NOW.getTime());
    });
});
