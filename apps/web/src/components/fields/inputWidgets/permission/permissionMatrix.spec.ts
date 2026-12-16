import type { IRegisteredPermission, IRolePermission } from "./permissionMatrix";
import { isOwnAction } from "herp-types/utils";
import {
    actionLabel,
    buildMatrix,
    cycleColumn,
    offersOwnActions,
    rowCycleActions,
    rowSummaryActions,
    unregisteredRows,
    rowStates,
    rowStatesCached,
    toggleAction,
    setRowActions,
    unmatchedPermissions,
    visibleGroups,
    allRows,
    cycleAction,
    cycleRow,
    cycleTarget,
    rowFilters,
    setRowFilter,
    removeRowFilter,
    canFilter,
    filterConditions,
} from "./permissionMatrix";

/**
 * @file Specs of the permission matrix model: rows and derived levels, cell states as the core
 * reads a role (grants by whole `__` segment, `Special` flags, own actions, filters), and toggles.
 */

const registered: Array<IRegisteredPermission> = [
    { label: "Permissions for all Contents", type: "allow", schema: "Content", actions: ["create", "read", "update", "delete", "bulkOperations", "all"] },
    { label: "Order", type: "allow", schema: "Content__his__order", actions: ["read", "create", "update", "delete", "all"] },
    { label: "Order title", type: "allow", schema: "Content__his__order", fields: ["title"], actions: ["read", "update"] },
    { label: "Order sum", type: "allow", schema: "Content__his__order", fields: ["sum"], actions: ["read", "update"] },
    { label: "Customer", type: "allow", schema: "Content__his__customer", actions: ["read", "all"] },
    { label: "Version history", type: "allow", schema: "Version__his__order", actions: ["read", "reconstruct"] },
    { label: "Created fields", type: "allow", schema: "Special", fields: ["content", "createdFields"], actions: ["create"] },
    { label: "Created fields (flat)", type: "allow", schema: "Special__content__createdFields", actions: ["create"] },
    // Same pair registered twice by two resolvers.
    { label: "Customer again", type: "allow", schema: "Content__his__customer", actions: ["update"] },
];

const matrix = buildMatrix(registered);
const find = (schema: string, fields: Array<string> = []) => {
    const row = allRows(matrix).find((r) => r.schema === schema && r.fields.join(".") === fields.join("."));
    if (!row) throw new Error(`row ${schema} ${fields.join(".")} missing`);
    return row;
};
const identity = (text: string) => text;

describe("buildMatrix", () => {
    it("groups by the first schema segment and nests field rows", () => {
        expect(matrix.groups.map((g) => g.key)).toEqual(["Content", "Special", "Version"]);
        const content = matrix.groups[0];
        expect(content.rows.map((r) => r.schema)).toEqual(["Content", "Content__his", "Content__his__customer", "Content__his__order"]);
        expect(find("Content__his__order").fieldRows.map((r) => r.fields.join("."))).toEqual(["sum", "title"]);
        // No schema-level "Special" row: the field-restricted registration stays top-level and
        // nothing above a special flag is derived.
        expect(matrix.groups[1].rows.map((r) => `${r.schema}|${r.fields.join(".")}`))
            .toEqual(["Special|content.createdFields", "Special__content__createdFields|"]);
    });

    it("derives the unregistered levels of a chain with the actions below them", () => {
        // Nobody registered `Content__his` or `Version__his`: both exist as a prefix.
        const bundle = find("Content__his");
        expect(bundle.covering).toBe(true);
        expect(bundle.actions).toEqual(["all", "create", "read", "update", "delete"]);
        expect(find("Version").actions).toEqual(["read", "reconstruct"]);
        expect(find("Version__his").segments).toEqual(["Version", "his"]);
        // A registered root keeps its own actions and learns nothing new here.
        expect(find("Content").covering).toBe(true);
        expect(find("Content").actions).toEqual(["all", "create", "read", "update", "delete", "bulkOperations"]);
        // Leaves cover nothing.
        expect(find("Content__his__order").covering).toBe(false);

        const permissions: Array<IRolePermission> = [{ label: "x", type: "allow", schema: "Content__his", actions: ["read"] }];
        expect(rowStates(permissions, bundle, matrix.columns).read.state).toBe("direct");
        expect(rowStates(permissions, find("Content__his__order"), matrix.columns).read.state).toBe("inherited");
        expect(unmatchedPermissions(permissions, matrix)).toEqual([]);
    });

    it("orders columns with the well-known actions first and merges duplicate registrations", () => {
        expect(matrix.columns).toEqual(["all", "create", "read", "update", "delete", "bulkOperations", "reconstruct"]);
        expect(find("Content__his__customer").actions).toEqual(["all", "read", "update"]);
        expect(find("Content__his__customer").label).toBe("Permissions for Content__his__customer");
    });
});

describe("rowStates", () => {
    it("tells direct, inherited and unsupported cells apart", () => {
        const permissions: Array<IRolePermission> = [
            { label: "Orders", type: "allow", schema: "Content__his__order", actions: ["read"] },
            { label: "All content", type: "allow", schema: "Content", actions: ["update"] },
        ];
        const states = rowStates(permissions, find("Content__his__order"), matrix.columns);
        expect(states.read.state).toBe("direct");
        expect(states.update.state).toBe("inherited");
        expect(states.update.sources).toEqual([{ schema: "Content", actions: ["update"] }]);
        expect(states.create.state).toBe("none");
        // `reconstruct` is not registered for this row.
        expect(states.reconstruct.state).toBe("none");
    });

    it("lets `all` and the admin grant cover every action, but not a field-restricted grant", () => {
        const all: Array<IRolePermission> = [{ label: "x", type: "allow", schema: "Content", actions: ["all"] }];
        expect(rowStates(all, find("Content__his__order"), matrix.columns).delete.state).toBe("inherited");

        const admin: Array<IRolePermission> = [{ label: "Admin", type: "allow", schema: "Special", fields: ["admin"], actions: ["all"] }];
        expect(rowStates(admin, find("Version__his__order"), matrix.columns).reconstruct.state).toBe("inherited");

        const fieldOnly: Array<IRolePermission> = [{ label: "x", type: "allow", schema: "Content__his__order", fields: ["title"], actions: ["read"] }];
        expect(rowStates(fieldOnly, find("Content__his__order"), matrix.columns).read.state).toBe("none");
        expect(rowStates(fieldOnly, find("Content__his__order", ["title"]), matrix.columns).read.state).toBe("direct");
    });

    it("never lets a grant cover a row that merely begins with its name, as the core reads it", () => {
        const siblings = buildMatrix([
            { label: "Order", type: "allow", schema: "Content__his__order", actions: ["read", "all"] },
            { label: "Order position", type: "allow", schema: "Content__his__orderPosition", actions: ["read", "all"] },
        ]);
        const row = (schema: string) => {
            const found = allRows(siblings).find((r) => r.schema === schema && r.fields.length === 0);
            if (!found) throw new Error(`row ${schema} missing`);
            return found;
        };
        const order: Array<IRolePermission> = [{ label: "x", type: "allow", schema: "Content__his__order", actions: ["read"] }];
        const wildcard: Array<IRolePermission> = [{ label: "x", type: "allow", schema: "Content__his__order.*", actions: ["read"] }];

        expect(rowStates(order, row("Content__his__order"), siblings.columns).read.state).toBe("direct");
        expect(rowStates(order, row("Content__his__orderPosition"), siblings.columns).read.state).toBe("none");
        expect(rowStates(wildcard, row("Content__his__orderPosition"), siblings.columns).read.state).toBe("inherited");
    });

    it("ignores filtered grants and broken regexes", () => {
        const permissions: Array<IRolePermission> = [
            { label: "x", type: "allow", schema: "Content", actions: ["all"], filter: "{\"a\":1}" },
            { label: "x", type: "allow", schema: "Content__(", actions: ["all"] },
        ];
        const states = rowStates(permissions, find("Content__his__order"), matrix.columns);
        expect(Object.values(states).every((cell) => cell.state === "none")).toBe(true);
    });

    it("lets a deny win over an allow, directly and inherited", () => {
        const permissions: Array<IRolePermission> = [
            { label: "x", type: "allow", schema: "Content", actions: ["all"] },
            { label: "x", type: "allow", schema: "Content__his__order", actions: ["read", "delete"] },
            { label: "x", type: "disallow", schema: "Content__his__order", actions: ["delete"] },
            { label: "x", type: "disallow", schema: "Content__his", actions: ["update"] },
        ];
        const states = rowStates(permissions, find("Content__his__order"), matrix.columns);
        expect(states.delete.state).toBe("denied");
        expect(states.update.state).toBe("inheritedDenied");
        expect(states.update.sources).toEqual([{ schema: "Content__his", actions: ["update"] }]);
        expect(states.read.state).toBe("direct");
        expect(states.create.state).toBe("inherited");
    });
});

describe("Special flags", () => {
    // The catalogue as the core registers it: the createdFields override in the Special
    // shape (create and update) and as the flat manifest literal, plus the administrator.
    const special = buildMatrix([
        { label: "Order", type: "allow", schema: "Content__his__order", actions: ["read", "create", "update", "delete", "all"] },
        { label: "Version history", type: "allow", schema: "Version__his__order", actions: ["read", "reconstruct"] },
        { label: "Created fields", type: "allow", schema: "Special", fields: ["content", "createdFields"], actions: ["create", "update"] },
        { label: "Created fields (flat)", type: "allow", schema: "Special__content__createdFields", actions: ["create"] },
        { label: "Administrator", type: "allow", schema: "Special", fields: ["admin"], actions: ["all"] },
    ]);
    const row = (schema: string, fields: Array<string> = []) => {
        const found = allRows(special).find((r) => r.schema === schema && r.fields.join(".") === fields.join("."));
        if (!found) throw new Error(`row ${schema} ${fields.join(".")} missing`);
        return found;
    };
    const createdFields = row("Special", ["content", "createdFields"]);
    const createdFieldsFlat = row("Special__content__createdFields");
    const admin = row("Special", ["admin"]);
    const order = row("Content__his__order");
    const states = (permissions: Array<IRolePermission>, target: typeof order) => rowStates(permissions, target, special.columns);

    it("offers create and update on the createdFields override", () => {
        expect(createdFields.actions).toEqual(["create", "update"]);
        expect(createdFieldsFlat.actions).toEqual(["create"]);
    });

    it("lets a flag cover only its own flag, never other schemas", () => {
        const flag: Array<IRolePermission> = [{ label: "x", type: "allow", schema: "Special", fields: ["content", "createdFields"], actions: ["create", "update"] }];
        expect(states(flag, createdFields).create.state).toBe("direct");
        expect(states(flag, createdFieldsFlat).create.state).toBe("inherited");
        expect(Object.values(states(flag, order)).every((cell) => cell.state === "none")).toBe(true);
        expect(Object.values(states(flag, row("Version__his__order"))).every((cell) => cell.state === "none")).toBe(true);
        expect(states(flag, admin).all.state).toBe("none");
    });

    it("reads the dotted and the flat form as the same flag", () => {
        const dotted: Array<IRolePermission> = [{ label: "x", type: "allow", schema: "Special", fields: ["content.createdFields"], actions: ["create"] }];
        expect(states(dotted, createdFields).create.state).toBe("direct");
        expect(states(dotted, createdFields).update.state).toBe("none");
        expect(states(dotted, createdFieldsFlat).create.state).toBe("inherited");
        expect(unmatchedPermissions(dotted, special)).toEqual([]);

        const flat: Array<IRolePermission> = [{ label: "x", type: "allow", schema: "Special__content__createdFields", actions: ["create"] }];
        expect(states(flat, createdFields).create.state).toBe("inherited");
        expect(states(flat, createdFields).update.state).toBe("none");
        expect(Object.values(states(flat, order)).every((cell) => cell.state === "none")).toBe(true);
    });

    it("does not let a partial Special entry reach a flag", () => {
        const partial: Array<IRolePermission> = [{ label: "x", type: "allow", schema: "Special", fields: ["content"], actions: ["all"] }];
        expect(states(partial, createdFields).create.state).toBe("none");
        expect(states(partial, createdFieldsFlat).create.state).toBe("none");
        expect(states(partial, order).read.state).toBe("none");
    });

    it("lets a denied flag deny only its own flag", () => {
        const denied: Array<IRolePermission> = [
            { label: "x", type: "allow", schema: "Content__his__order", actions: ["create"] },
            { label: "x", type: "disallow", schema: "Special", fields: ["content", "createdFields"], actions: ["create"] },
        ];
        expect(states(denied, createdFields).create.state).toBe("denied");
        expect(states(denied, createdFieldsFlat).create.state).toBe("inheritedDenied");
        expect(states(denied, order).create.state).toBe("direct");
    });

    it("makes only an allowed administrator grant cover everything", () => {
        const allowed: Array<IRolePermission> = [{ label: "x", type: "allow", schema: "Special", fields: ["admin"], actions: ["all"] }];
        expect(states(allowed, admin).all.state).toBe("direct");
        expect(states(allowed, createdFields).update.state).toBe("inherited");
        expect(states(allowed, order).delete.state).toBe("inherited");

        const denied: Array<IRolePermission> = [{ label: "x", type: "disallow", schema: "Special", fields: ["admin"], actions: ["all"] }];
        expect(states(denied, admin).all.state).toBe("denied");
        expect(Object.values(states(denied, order)).every((cell) => cell.state === "none")).toBe(true);
        expect(states(denied, createdFields).create.state).toBe("none");
    });

    it("ignores a filter on the administrator grant, as the core does", () => {
        const filtered: Array<IRolePermission> = [{ label: "x", type: "allow", schema: "Special", fields: ["admin"], actions: ["all"], filter: "{\"a\":1}" }];
        expect(states(filtered, order).delete.state).toBe("inherited");
        expect(states(filtered, createdFields).update.state).toBe("inherited");

        const deniedFiltered: Array<IRolePermission> = [{ ...filtered[0], type: "disallow" }];
        expect(Object.values(states(deniedFiltered, order)).every((cell) => cell.state === "none")).toBe(true);
    });

    it("never shows a pattern as the administrator grant", () => {
        const pattern: Array<IRolePermission> = [{ label: "x", type: "allow", schema: ".*", actions: ["all"] }];
        expect(states(pattern, admin).all.state).toBe("none");
        expect(states(pattern, order).read.state).toBe("inherited");
        expect(states(pattern, createdFields).create.state).toBe("inherited");
    });
});

describe("identity management", () => {
    // The catalogue as the core registers it: System read and update, and the delegable
    // permission to manage users, roles and tenants on its own schema.
    const catalogue = buildMatrix([
        { label: "Read the system", type: "allow", schema: "System", actions: ["read"] },
        { label: "Update the system", type: "allow", schema: "System", actions: ["update"] },
        { label: "Manage users, roles and tenants", type: "allow", schema: "System__identity", actions: ["manage"] },
    ]);
    const row = (schema: string) => {
        const found = allRows(catalogue).find((r) => r.schema === schema && r.fields.length === 0);
        if (!found) throw new Error(`row ${schema} missing`);
        return found;
    };
    const identityRow = row("System__identity");
    const manage = (permissions: Array<IRolePermission>) => rowStates(permissions, identityRow, catalogue.columns).manage.state;
    const exact: IRolePermission = { label: "x", type: "allow", schema: "System__identity", actions: ["manage"] };

    it("derives no level above it, so the System row keeps its own actions", () => {
        expect(row("System").actions).toEqual(["read", "update"]);
        expect(row("System").covering).toBe(false);
    });

    it("is granted only by an entry on exactly its schema", () => {
        expect(manage([exact])).toBe("direct");
        expect(manage([{ ...exact, schema: "System", actions: ["all"] }])).toBe("none");
        expect(manage([{ ...exact, schema: "System", actions: ["manage"] }])).toBe("none");
        expect(manage([{ ...exact, schema: ".*", actions: ["all"] }])).toBe("none");
        expect(manage([{ ...exact, actions: ["all"], filter: "{\"a\":1}" }])).toBe("inherited");
        expect(manage([{ label: "x", type: "allow", schema: "Special", fields: ["admin"], actions: ["all"] }])).toBe("inherited");
    });

    it("is denied only by an entry on exactly its schema, whatever its fields", () => {
        expect(manage([exact, { ...exact, type: "disallow", schema: "System", actions: ["all"] }])).toBe("direct");
        expect(manage([exact, { ...exact, type: "disallow", fields: ["roles"] }])).toBe("inheritedDenied");
        expect(manage([exact, { ...exact, type: "disallow" }])).toBe("denied");
    });
});

describe("toggleAction / setRowActions", () => {
    const row = find("Content__his__order");

    it("adds a new permission carrying the registered label", () => {
        const next = toggleAction([], row, "read");
        expect(next).toEqual([{ label: "Order", type: "allow", schema: "Content__his__order", actions: ["read"] }]);
        expect("fields" in next[0]).toBe(false);
    });

    it("keeps the field chain on a field row", () => {
        const next = toggleAction([], find("Content__his__order", ["title"]), "update");
        expect(next[0].fields).toEqual(["title"]);
    });

    it("rewrites the existing direct permission in place and drops it when empty", () => {
        const existing: Array<IRolePermission> = [
            { _hid: "keep", label: "Other", type: "allow", schema: "Version", actions: ["read"] },
            { _hid: "mine", label: "My label", type: "allow", schema: "Content__his__order", actions: ["read"] },
        ];
        const added = toggleAction(existing, row, "update");
        expect(added[1]).toEqual({ _hid: "mine", label: "My label", type: "allow", schema: "Content__his__order", actions: ["read", "update"] });
        expect(added[0]).toBe(existing[0]);

        const removed = toggleAction(toggleAction(added, row, "read"), row, "update");
        expect(removed).toEqual([existing[0]]);
    });

    it("writes a deny and takes the action away from the opposite type", () => {
        const denied = toggleAction([], row, "delete", "disallow");
        expect(denied).toEqual([{ label: "Order", type: "disallow", schema: "Content__his__order", actions: ["delete"] }]);

        const allowedAgain = toggleAction(denied, row, "delete", "allow");
        expect(allowedAgain).toEqual([{ label: "Order", type: "allow", schema: "Content__his__order", actions: ["delete"] }]);

        const mixed = toggleAction(toggleAction(allowedAgain, row, "read", "allow"), row, "delete", "disallow");
        expect(mixed).toEqual([
            { label: "Order", type: "allow", schema: "Content__his__order", actions: ["read"] },
            { label: "Order", type: "disallow", schema: "Content__his__order", actions: ["delete"] },
        ]);
    });

    it("only sets actions the row registered and collapses duplicate direct grants", () => {
        const twice: Array<IRolePermission> = [
            { label: "a", type: "allow", schema: "Content__his__order", actions: ["read"] },
            { label: "b", type: "allow", schema: "Content__his__order", actions: ["update"] },
        ];
        const next = setRowActions(twice, row, ["read", "reconstruct", "delete"]);
        expect(next).toEqual([{ label: "a", type: "allow", schema: "Content__his__order", actions: ["read", "delete"] }]);
    });
});

describe("click cycle", () => {
    const row = find("Content__his__order");

    it("cycles a cell none → allow → deny → none", () => {
        const allowed = cycleAction([], row, "read");
        expect(allowed).toEqual([{ label: "Order", type: "allow", schema: "Content__his__order", actions: ["read"] }]);
        const denied = cycleAction(allowed, row, "read");
        expect(denied).toEqual([{ label: "Order", type: "disallow", schema: "Content__his__order", actions: ["read"] }]);
        expect(cycleAction(denied, row, "read")).toEqual([]);
    });

    it("cycles a whole line: mixed → all allowed → all denied → clear", () => {
        const mixed: Array<IRolePermission> = [{ label: "x", type: "allow", schema: "Content__his__order", actions: ["read"] }];
        const allowed = cycleRow(mixed, row);
        expect(allowed).toEqual([{ label: "x", type: "allow", schema: "Content__his__order", actions: ["all", "create", "read", "update", "delete"] }]);
        const denied = cycleRow(allowed, row);
        expect(denied).toEqual([{ label: "Order", type: "disallow", schema: "Content__his__order", actions: ["all", "create", "read", "update", "delete"] }]);
        expect(cycleRow(denied, row)).toEqual([]);
    });

    it("targets deny only when every cell is allowed, and clears only when every cell is denied", () => {
        expect(cycleTarget(["allow", "allow"])).toBe("disallow");
        expect(cycleTarget(["allow", "none"])).toBe("allow");
        expect(cycleTarget(["disallow", "disallow"])).toBe("none");
        expect(cycleTarget(["disallow", "allow"])).toBe("allow");
        expect(cycleTarget([])).toBe("allow");
    });
});

describe("filter lines", () => {
    const row = find("Content__his__order");
    const own = JSON.stringify({ createdBy: { $eq: "{{currentUser}}" } });
    const open = JSON.stringify({ status: { $ne: "done" } });

    it("keeps filtered permissions as their own lines next to the unfiltered one", () => {
        let permissions = cycleAction([], row, "read");
        permissions = cycleAction(permissions, row, "update", own);
        permissions = cycleAction(permissions, row, "delete", open);
        expect(permissions).toEqual([
            { label: "Order", type: "allow", schema: "Content__his__order", actions: ["read"] },
            { label: "Order", type: "allow", schema: "Content__his__order", actions: ["update"], filter: own },
            { label: "Order", type: "allow", schema: "Content__his__order", actions: ["delete"], filter: open },
        ]);
        expect(rowFilters(permissions, row)).toEqual([own, open]);
        expect(rowStates(permissions, row, matrix.columns).update.state).toBe("none");
        expect(rowStates(permissions, row, matrix.columns, own).update.state).toBe("direct");
        // Filtered grants are conditional: they never spill over as inherited.
        expect(rowStates(permissions, row, matrix.columns, open).update.state).toBe("none");
        expect(unmatchedPermissions(permissions, matrix)).toEqual([]);
    });

    it("moves and removes a filter line with all its permissions", () => {
        let permissions = cycleAction(cycleAction([], row, "read", own), row, "update", own);
        permissions = cycleAction(permissions, row, "update", own);
        expect(permissions.map((p) => p.type)).toEqual(["allow", "disallow"]);
        const moved = setRowFilter(permissions, row, own, open);
        expect(moved.every((p) => p.filter === open)).toBe(true);
        expect(setRowFilter(permissions, row, own, "")).toBe(permissions);
        expect(removeRowFilter(moved, row, open)).toEqual([]);
    });

    it("offers filters on content entity rows only", () => {
        expect(canFilter(row)).toBe(true);
        expect(canFilter(find("Content"))).toBe(false);
        expect(canFilter(find("Content__his__order", ["title"]))).toBe(false);
        expect(canFilter(find("Version__his__order"))).toBe(false);
    });

    it("summarises a filter's leaf conditions", () => {
        expect(filterConditions(JSON.stringify({ status: { $in: ["a", "b"] }, $or: [{ sum: { $gt: 5 } }, { flag: true }] })))
            .toEqual(["status $in a, b", "sum $gt 5", "flag = true"]);
        expect(filterConditions("{broken")).toEqual(["{broken"]);
    });
});

describe("rowStatesCached", () => {
    it("answers per column set, so an early empty matrix does not shadow the loaded one", () => {
        const permissions: Array<IRolePermission> = [{ label: "x", type: "allow", schema: "Content__his__order", actions: ["read"] }];
        const row = find("Content__his__order");
        expect(Object.keys(rowStatesCached(permissions, row, []))).toEqual([]);
        expect(rowStatesCached(permissions, row, matrix.columns).read.state).toBe("direct");
        expect(rowStatesCached(permissions, row, matrix.columns)).toBe(rowStatesCached(permissions, row, matrix.columns));
    });
});

describe("unmatchedPermissions", () => {
    it("returns regex and unknown permissions, but keeps exact denies and filters in the matrix", () => {
        const permissions: Array<IRolePermission> = [
            { label: "exact", type: "allow", schema: "Content__his__order", actions: ["read"] },
            { label: "regex", type: "allow", schema: "Content__his.*", actions: ["read"] },
            { label: "filtered", type: "allow", schema: "Content__his__order", actions: ["read"], filter: "{}" },
            { label: "deny", type: "disallow", schema: "Content__his__order", actions: ["read"] },
            { label: "unknown", type: "allow", schema: "Nope", actions: ["read"] },
        ];
        expect(unmatchedPermissions(permissions, matrix).map((p) => p.label)).toEqual(["regex", "unknown"]);
    });

    it("shows unregistered permissions as rows of their group, editable like any line", () => {
        const permissions: Array<IRolePermission> = [
            { label: "regex", type: "allow", schema: "Content__his.*", actions: ["read"] },
            { label: "unknown", type: "disallow", schema: "Nope", actions: ["delete"] },
        ];
        const groups = visibleGroups(matrix, permissions, {}, "schema", identity);
        expect(groups.map((g) => g.key)).toEqual(["Content", "Nope", "Special", "Version"]);
        const content = groups[0].rows.map((r) => r.row.schema);
        expect(content).toEqual(["Content", "Content__his", "Content__his.*", "Content__his__customer", "Content__his__order"]);
        const wildcard = groups[0].rows[2].row;
        expect(wildcard.unregistered).toBe(true);
        expect(wildcard.actions).toEqual(matrix.columns);
        expect(rowStates(permissions, wildcard, matrix.columns).read.state).toBe("direct");
        expect(rowStates(permissions, groups[1].rows[0].row, matrix.columns).delete.state).toBe("denied");

        const cycled = cycleAction(permissions, wildcard, "read");
        expect(cycled.find((p) => p.schema === "Content__his.*")).toEqual({ label: "regex", type: "disallow", schema: "Content__his.*", actions: ["read"] });
        expect(visibleGroups(matrix, cycleAction(cycled, wildcard, "read"), {}, "schema", identity)[0].rows.map((r) => r.row.schema))
            .not.toContain("Content__his.*");
    });
});

describe("visibleGroups", () => {
    const permissions: Array<IRolePermission> = [
        { label: "x", type: "allow", schema: "Content__his__customer", actions: ["read"] },
    ];

    it("searches field chains and flags the parent for expansion", () => {
        const groups = visibleGroups(matrix, permissions, { search: "sum" }, "schema", identity);
        expect(groups).toHaveLength(1);
        expect(groups[0].rows).toHaveLength(1);
        expect(groups[0].rows[0].row.schema).toBe("Content__his__order");
        expect(groups[0].rows[0].fieldRows.map((r) => r.fields.join("."))).toEqual(["sum"]);
        expect(groups[0].rows[0].expandForSearch).toBe(true);
    });

    it("matches every term against segments and the translated label", () => {
        const translate = (text: string) => text === "his" ? "Example Print" : text;
        const groups = visibleGroups(matrix, permissions, { search: "example order" }, "schema", translate);
        expect(groups.map((g) => g.key)).toEqual(["Content", "Version"]);
        expect(groups[0].rows.map((r) => r.row.schema)).toEqual(["Content__his__order"]);
        expect(groups[0].rows[0].expandForSearch).toBe(false);
    });

    it("filters by group and by granted, and sorts granted rows first", () => {
        expect(visibleGroups(matrix, permissions, { group: "Version" }, "schema", identity).map((g) => g.key)).toEqual(["Version"]);

        const granted = visibleGroups(matrix, permissions, { onlyGranted: true }, "schema", identity);
        expect(granted.map((g) => g.key)).toEqual(["Content"]);
        expect(granted[0].rows.map((r) => r.row.schema)).toEqual(["Content__his__customer"]);

        const sorted = visibleGroups(matrix, permissions, {}, "granted", identity);
        expect(sorted[0].rows[0].row.schema).toBe("Content__his__customer");
    });
});

describe("own actions", () => {
    // The catalogue as the core registers it: the own actions on the Content root, a bundle and
    // an entity, never on a field row; a version schema and the administrator without them; and
    // two stray registrations naming an own action outside Content, which the matrix drops.
    const contentActions = ["all", "read", "update", "create", "delete", "bulkOperations", "readOwn", "updateOwn", "deleteOwn"];
    const catalogue = buildMatrix([
        { label: "Permissions for all Contents", type: "allow", schema: "Content", actions: contentActions },
        { label: "System bundle", type: "allow", schema: "Content__system", actions: contentActions },
        { label: "Users", type: "allow", schema: "Content__system__users", actions: contentActions },
        { label: "User name", type: "allow", schema: "Content__system__users", fields: ["realName"], actions: ["all", "read", "update", "create", "delete"] },
        { label: "User history", type: "allow", schema: "Version__system__users", actions: ["read", "reconstruct"] },
        { label: "Administrator", type: "allow", schema: "Special", fields: ["admin"], actions: ["all"] },
        { label: "Created fields", type: "allow", schema: "Special", fields: ["content", "createdFields"], actions: ["create", "updateOwn"] },
        { label: "Manage users, roles and tenants", type: "allow", schema: "System__identity", actions: ["manage", "readOwn"] },
    ]);
    const row = (schema: string, fields: Array<string> = []) => {
        const found = allRows(catalogue).find((r) => r.schema === schema && r.fields.join(".") === fields.join("."));
        if (!found) throw new Error(`row ${schema} ${fields.join(".")} missing`);
        return found;
    };
    const content = row("Content");
    const users = row("Content__system__users");
    const realName = row("Content__system__users", ["realName"]);
    const states = (permissions: Array<IRolePermission>, target: typeof users = users, filter: string = "") =>
        rowStates(permissions, target, catalogue.columns, filter);
    const grant = (schema: string, actions: Array<string>, filter?: string): IRolePermission =>
        ({ label: "x", type: "allow", schema, actions, ...(filter ? { filter } : {}) });
    const deny = (schema: string, actions: Array<string>): IRolePermission => ({ label: "x", type: "disallow", schema, actions });
    const ownCells = (permissions: Array<IRolePermission>, target: typeof users = users) => {
        const cells = states(permissions, target);
        return [cells.readOwn.state, cells.updateOwn.state, cells.deleteOwn.state];
    };

    it("places each own column right behind its base action", () => {
        expect(catalogue.columns).toEqual([
            "all", "create", "read", "readOwn", "update", "updateOwn", "delete", "deleteOwn", "bulkOperations", "manage", "reconstruct",
        ]);
        expect(users.actions).toEqual(["all", "create", "read", "readOwn", "update", "updateOwn", "delete", "deleteOwn", "bulkOperations"]);
    });

    it("offers them on Content levels only", () => {
        expect(row("Content__system").actions).toContain("deleteOwn");
        expect(content.actions).toContain("readOwn");
        expect(realName.actions).toEqual(["all", "create", "read", "update", "delete"]);
        expect(row("Version__system__users").actions).toEqual(["read", "reconstruct"]);
        expect(row("Special", ["content", "createdFields"]).actions).toEqual(["create"]);
        expect(row("System__identity").actions).toEqual(["manage"]);
        expect(ownCells([grant("Content", ["all"])], realName)).toEqual(["none", "none", "none"]);
        expect(offersOwnActions(users)).toBe(true);
        expect(offersOwnActions(realName)).toBe(false);
        expect(offersOwnActions(row("Special", ["admin"]))).toBe(false);
        // A registered row keeps out an own action it does not offer.
        expect(setRowActions([], realName, ["readOwn"])).toEqual([]);
    });

    it("never lets an own grant grant its base action", () => {
        const cells = states([grant("Content__system__users", ["updateOwn"])]);
        expect(cells.updateOwn.state).toBe("direct");
        expect(cells.update.state).toBe("none");
        expect(cells.readOwn.state).toBe("none");
    });

    it("reads the line's own grant of the base action or `all` as covering", () => {
        const update = states([grant("Content__system__users", ["update"])]);
        expect(update.updateOwn.state).toBe("inherited");
        expect(update.updateOwn.sources).toEqual([{ schema: "Content__system__users", actions: ["update"] }]);
        expect(update.readOwn.state).toBe("none");
        expect(ownCells([grant("Content__system__users", ["all"])])).toEqual(["inherited", "inherited", "inherited"]);
    });

    it("inherits own cells from broader grants of the base action, `all` or the own action", () => {
        const read = states([grant("Content", ["read"])]);
        expect(read.readOwn.state).toBe("inherited");
        expect(read.readOwn.sources).toEqual([{ schema: "Content", actions: ["read"] }]);
        expect(read.updateOwn.state).toBe("none");
        expect(ownCells([grant("Content", ["all"])])).toEqual(["inherited", "inherited", "inherited"]);

        const own = states([grant("Content", ["readOwn"])]);
        expect(own.readOwn.state).toBe("inherited");
        expect(own.read.state).toBe("none");

        const admin: IRolePermission = { label: "x", type: "allow", schema: "Special", fields: ["admin"], actions: ["all"] };
        expect(ownCells([admin])).toEqual(["inherited", "inherited", "inherited"]);
        expect(ownCells([{ ...admin, type: "disallow" }])).toEqual(["none", "none", "none"]);
        expect(ownCells([grant("Content", ["all"], "{\"a\":1}")])).toEqual(["none", "none", "none"]);
    });

    it("denies an own cell through a deny of its base action or `all` the core reads after the own grant", () => {
        const sameLine = states([grant("Content__system__users", ["updateOwn"]), deny("Content__system__users", ["update"])]);
        expect(sameLine.update.state).toBe("denied");
        expect(sameLine.updateOwn.state).toBe("inheritedDenied");
        expect(sameLine.updateOwn.sources).toEqual([{ schema: "Content__system__users", actions: ["update"] }]);
        expect(sameLine.readOwn.state).toBe("none");

        // One schema's entries are read in list order: a deny stored before the own grant gives way to it.
        const grantedAfter = states([deny("Content__system__users", ["update"]), grant("Content__system__users", ["updateOwn"])]);
        expect(grantedAfter.update.state).toBe("denied");
        expect(grantedAfter.updateOwn.state).toBe("direct");

        // An entry holding `all` is read before every other entry, on the line and broader alike.
        expect(ownCells([grant("Content__system__users", ["updateOwn"]), deny("Content__system__users", ["all"])])).toEqual(["inheritedDenied", "direct", "inheritedDenied"]);
        const broader = [grant("Content__system__users", ["readOwn"]), deny("Content", ["all"])];
        expect(ownCells(broader)).toEqual(["direct", "inheritedDenied", "inheritedDenied"]);
        expect(states(broader).updateOwn.sources).toEqual([{ schema: "Content", actions: ["all"] }]);

        // A broader deny without `all` is read after the narrower own grant.
        expect(ownCells([grant("Content__system__users", ["readOwn"]), deny("Content", ["read"])])).toEqual(["inheritedDenied", "none", "none"]);
    });

    it("lets a grant of the base action on a narrower line decide over a broader own grant, as the core does", () => {
        const narrower = [grant("Content__system", ["readOwn"]), grant("Content__system__users", ["all"])];
        expect(states(narrower).readOwn.state).toBe("inherited");
        expect(states(narrower).readOwn.sources).toEqual([{ schema: "Content__system__users", actions: ["all"] }]);
        expect(states(narrower).read.narrowedBy).toBeUndefined();

        // Read after the narrower line, a broader grant of the base action is no own grant to narrow it.
        const widened = states([grant("Content", ["read"]), grant("Content__system__users", ["readOwn"])]);
        expect(widened.readOwn.state).toBe("direct");
        expect(widened.read.state).toBe("inherited");
        expect(widened.read.narrowedBy).toBeUndefined();
    });

    it("ignores a deny naming an own action, as the core does", () => {
        expect(ownCells([deny("Content__system__users", ["readOwn", "updateOwn", "deleteOwn"])])).toEqual(["none", "none", "none"]);
        expect(states([deny("Content", ["readOwn"])]).read.state).toBe("none");
        expect(states([grant("Content", ["read"]), deny("Content__system__users", ["readOwn"])]).readOwn.state).toBe("inherited");
    });

    it("cycles an own cell none → allow → none and clears a stored deny on the way", () => {
        const allowed = cycleAction([], users, "readOwn");
        expect(allowed).toEqual([{ label: "Users", type: "allow", schema: "Content__system__users", actions: ["readOwn"] }]);
        expect(cycleAction(allowed, users, "readOwn")).toEqual([]);
        expect(cycleAction([deny("Content__system__users", ["readOwn"])], users, "readOwn"))
            .toEqual([{ label: "Users", type: "allow", schema: "Content__system__users", actions: ["readOwn"] }]);
    });

    it("targets only allow and clear when the cells are allow-only", () => {
        expect(cycleTarget(["allow", "allow"], true)).toBe("none");
        expect(cycleTarget(["allow", "none"], true)).toBe("allow");
        expect(cycleTarget(["disallow"], true)).toBe("allow");
        expect(cycleTarget([], true)).toBe("allow");
        expect(cycleTarget(["allow"])).toBe("disallow");
    });

    it("keeps own actions out of the line checkbox: its allow keeps a held own grant, its deny clears it", () => {
        expect(rowCycleActions(users)).toEqual(["all", "create", "read", "update", "delete", "bulkOperations"]);
        const held = [grant("Content__system__users", ["updateOwn"])];
        expect(rowSummaryActions(users, states(held))).toEqual(["all", "create", "read", "update", "updateOwn", "delete", "bulkOperations"]);

        const allowed = cycleRow(held, users);
        expect(allowed).toEqual([grant("Content__system__users", ["all", "create", "read", "update", "updateOwn", "delete", "bulkOperations"])]);
        // The own cells the line covers through its base actions stay out of the summary.
        expect(rowSummaryActions(users, states(allowed))).toEqual(["all", "create", "read", "update", "updateOwn", "delete", "bulkOperations"]);

        // A denied line holds nothing else: the core would read the own grant after the deny of `all`.
        const denied = cycleRow(allowed, users);
        expect(denied).toEqual([
            { label: "Users", type: "disallow", schema: "Content__system__users", actions: ["all", "create", "read", "update", "delete", "bulkOperations"] },
        ]);
        expect(denied.flatMap((p) => p.actions).some(isOwnAction)).toBe(false);
        expect(ownCells(denied)).toEqual(["inheritedDenied", "inheritedDenied", "inheritedDenied"]);
        expect(rowSummaryActions(users, states(denied))).toEqual(rowCycleActions(users));

        expect(cycleRow(denied, users)).toEqual([]);
    });

    it("cycles an own column allow-only over the rows that offer it", () => {
        const rows = [content, users, realName];
        const allowed = cycleColumn([], rows, "updateOwn", catalogue.columns);
        expect(allowed).toEqual([
            { label: "Permissions for all Contents", type: "allow", schema: "Content", actions: ["updateOwn"] },
            { label: "Users", type: "allow", schema: "Content__system__users", actions: ["updateOwn"] },
        ]);
        expect(cycleColumn(allowed, rows, "updateOwn", catalogue.columns)).toEqual([]);
        // Mixed rows are all allowed first.
        expect(cycleColumn([grant("Content__system__users", ["updateOwn"])], rows, "updateOwn", catalogue.columns)).toEqual([
            grant("Content__system__users", ["updateOwn"]),
            { label: "Permissions for all Contents", type: "allow", schema: "Content", actions: ["updateOwn"] },
        ]);

        // A base column keeps its three steps.
        const update = cycleColumn([], [users], "update", catalogue.columns);
        expect(update).toEqual([{ label: "Users", type: "allow", schema: "Content__system__users", actions: ["update"] }]);
        const deniedUpdate = cycleColumn(update, [users], "update", catalogue.columns);
        expect(deniedUpdate).toEqual([{ label: "Users", type: "disallow", schema: "Content__system__users", actions: ["update"] }]);
        expect(cycleColumn(deniedUpdate, [users], "update", catalogue.columns)).toEqual([]);
    });

    it("keeps own grants on a filter line to that line", () => {
        const unlocked = JSON.stringify({ status: { $ne: "locked" } });
        const own = cycleAction([], users, "updateOwn", unlocked);
        expect(own).toEqual([{ label: "Users", type: "allow", schema: "Content__system__users", actions: ["updateOwn"], filter: unlocked }]);
        expect(states(own, users, unlocked).updateOwn.state).toBe("direct");
        expect(states(own).updateOwn.state).toBe("none");

        const update = [grant("Content__system__users", ["update"], unlocked)];
        expect(states(update, users, unlocked).updateOwn.state).toBe("inherited");
        expect(states(update).updateOwn.state).toBe("none");
    });

    it("offers own columns on unregistered rows of the Content group only", () => {
        const extra = unregisteredRows([
            grant("Content__system.*", ["read"]),
            grant("Nope", ["read"]),
            grant("Special__x", ["read"]),
        ], catalogue);
        const actionsOf = (schema: string) => extra.find((candidate) => candidate.schema === schema)?.actions ?? [];
        expect(actionsOf("Content__system.*")).toEqual(catalogue.columns);
        expect(actionsOf("Nope").some(isOwnAction)).toBe(false);
        expect(actionsOf("Special__x").some(isOwnAction)).toBe(false);
        expect(actionsOf("Nope")).toContain("read");
    });

    it("keeps an own action a wildcard row holds when another action of the line is edited", () => {
        const held = [grant(".*", ["read", "readOwn"])];
        const wildcard = unregisteredRows(held, catalogue).find((candidate) => candidate.schema === ".*");
        if (!wildcard) throw new Error("wildcard row missing");
        expect(wildcard.actions).toContain("readOwn");
        expect(wildcard.actions).not.toContain("updateOwn");
        expect(cycleAction(held, wildcard, "create")).toEqual([grant(".*", ["create", "read", "readOwn"])]);
    });

    it("labels own actions and leaves every other action as its translation key", () => {
        expect(actionLabel("readOwn")).toBe("Read own");
        expect(actionLabel("updateOwn")).toBe("Update own");
        expect(actionLabel("deleteOwn")).toBe("Delete own");
        expect(actionLabel("read")).toBe("read");
        expect(actionLabel("bulkOperations")).toBe("bulkOperations");
    });

    it("reads a role holding `Content: all` and own rights on users", () => {
        const role: Array<IRolePermission> = [
            grant("Content", ["all"]),
            grant("Content__system__users", ["read", "updateOwn"]),
            deny("Content__system__users", ["create", "delete"]),
        ];
        const cells = states(role);
        expect(cells.read.state).toBe("direct");
        expect(cells.read.narrowedBy).toBeUndefined();
        expect(cells.readOwn.state).toBe("inherited");
        expect(cells.updateOwn.state).toBe("direct");
        // `Content: all` grants update, and the own grant read after it limits that to the own record.
        expect(cells.update.state).toBe("inherited");
        expect(cells.update.narrowedBy).toEqual([{ schema: "Content__system__users", actions: ["read", "updateOwn"] }]);
        expect(cells.create.state).toBe("denied");
        expect(cells.delete.state).toBe("denied");
        expect(cells.deleteOwn.state).toBe("inheritedDenied");
        // Other content keeps every own action through `Content: all`.
        expect(ownCells(role, row("Content__system"))).toEqual(["inherited", "inherited", "inherited"]);
    });
});
