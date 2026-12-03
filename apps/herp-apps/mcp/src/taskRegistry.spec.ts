import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { runInTenant } from "herp-connect";
import type { IValues } from "herp-types";
import { createTaskRegistry, isWorkflowTask, isWriteTask, taskMode, type IAiTask, type IAiTaskKindBlock, type IAiTaskRecord, type IAiWorkflowTask, type ITaskSource } from "./taskRegistry.js";

/**
 * @file Specs of the task registry: the filter it reads with, the target names it reads once per
 * target pair and the tasks it leaves out when it cannot name a target, the 15 s entry per tenant
 * that a failed list or name read never fills, the bound on tenants a client can name, and the
 * merge of own and default tenant's tasks, the field types of the target entity it hands to each
 * task (read from the hids of the entity's fields); and of `taskMode`, which reads a task's kind out
 * of its block, and `isWriteTask`, which names the kinds that write. A workflow task is kept without
 * a target and without the populated read; its workflow hid and its input keys are checked.
 */

/** An aiTask record as stored: its targets are the hids of a Bundle and an Entity. */
function record(hid: string, name: string, targetBundle: unknown = "Bundle.crm", targetEntity: unknown = "Entity.customers"): IAiTaskRecord {
    return { _hid: `Content__mcp__aiTask.${hid}`, name, kind: { search: {} }, targetBundle, targetEntity };
}

/** The field types of the target entities, as the registry reads them from the hids of their fields. */
const FIELD_TYPES: Record<string, Record<string, string>> = {
    customers: { name: "string", owner: "reference", address: "document" },
    orders: {},
};

/** The tool definition the registry makes of a record: its targets named, with the target entity's field types. */
function task(hid: string, name: string, targetBundle = "crm", targetEntity = "customers"): IAiTask {
    return { _hid: `Content__mcp__aiTask.${hid}`, name, kind: { search: {} }, targetBundle, targetEntity, targetFields: FIELD_TYPES[targetEntity] };
}

/** The Bundle and Entity records a populated read returns for a target hid; a hid missing here stays a bare hid. */
const TARGETS: Record<string, unknown> = {
    "Bundle.crm": { _hid: "Bundle.crm", name: "crm", label: "CRM" },
    "Bundle.shop": { _hid: "Bundle.shop", name: "shop" },
    "Entity.customers": {
        _hid: "Entity.customers", name: "customers", bundle: "Bundle.crm",
        fields: { name: "Field__string.6aec2a1d0b9c8e7f6a5b4c01", owner: "Field__reference.6aec2a1d0b9c8e7f6a5b4c02", address: "Field__document.6aec2a1d0b9c8e7f6a5b4c03" },
    },
    "Entity.orders": { _hid: "Entity.orders", name: "orders", bundle: "Bundle.shop", fields: {} },
};

const POPULATED_TARGETS = { populate: ["targetBundle", "targetEntity"] };

/**
 * A source holding `records` per tenant. Its populated read answers each target from `targets`: a
 * record, a bare hid, or, for a key set to undefined, nothing, as the core drops a populated
 * reference the reader may not read.
 */
function setup(records: { own?: IAiTaskRecord[]; shared?: IAiTaskRecord[] } = {}, targets: Record<string, unknown> = TARGETS) {
    const reads: Array<{ bundle: string; entity: string; params: unknown; options: unknown }> = [];
    const gets: Array<{ id: string; params: unknown; options: unknown }> = [];
    const clock = { time: 1_000_000 };
    const populated = (hid: unknown) => (typeof hid === "string" && hid in targets ? targets[hid] : hid);
    const source: ITaskSource = {
        listRaw: async <T extends IValues>(bundle: string, entity: string, params?: unknown, options?: { tenant?: string | null }) => {
            reads.push({ bundle, entity, params, options });
            const data = (options?.tenant === null ? records.shared : records.own) ?? [];
            return { data: data as unknown as T[], length: data.length };
        },
        getRaw: async <T extends IValues>(id: string, params?: unknown, options?: { tenant?: string | null }) => {
            gets.push({ id, params, options });
            const stored = [...records.own ?? [], ...records.shared ?? []].find((candidate) => candidate._hid === id);
            const answer: Record<string, unknown> = { ...stored, targetBundle: populated(stored?.targetBundle), targetEntity: populated(stored?.targetEntity) };
            for (const key of ["targetBundle", "targetEntity"]) {
                if (answer[key] === undefined) delete answer[key];
            }
            return answer as unknown as T;
        },
    };
    return { reads, gets, clock, registry: createTaskRegistry(source, () => clock.time) };
}

describe("createTaskRegistry", () => {
    let warn: ReturnType<typeof jest.spyOn>;

    beforeEach(() => {
        warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    });

    afterEach(() => {
        warn.mockRestore();
    });

    it("reads the enabled, undeleted tasks of the mcp bundle and names their targets", async () => {
        const { reads, gets, registry } = setup({ own: [record("a", "findCustomer")] });

        await expect(registry.loadEnabled()).resolves.toEqual([task("a", "findCustomer")]);

        expect(reads).toEqual([{
            bundle: "mcp",
            entity: "aiTask",
            params: { filter: JSON.stringify({ _hid: "", fields: { enabled: { $eq: true }, deleted: { $ne: true } } }), limit: 200 },
            options: undefined,
        }]);
        expect(gets).toEqual([{ id: "Content__mcp__aiTask.a", params: POPULATED_TARGETS, options: undefined }]);
        expect(warn).not.toHaveBeenCalled();
    });

    it("hands each task the field types of its target entity, from a field's hid or its definition", async () => {
        const entity = {
            _hid: "Entity.customers", name: "customers", bundle: "Bundle.crm",
            fields: { tags: "Field__referenceMultiple.6aec2a1d0b9c8e7f6a5b4c04", map: { _hid: "Field__keyValue.6aec2a1d0b9c8e7f6a5b4c05", fieldType: "keyValue" }, odd: 42, plain: "no hid" },
        };
        const { registry } = setup({ own: [record("a", "find")] }, { ...TARGETS, "Entity.customers": entity });

        const [loaded] = await registry.loadEnabled();

        expect(loaded.targetFields).toEqual({ tags: "referenceMultiple", map: "keyValue" });
    });

    it("reads the names once per target pair", async () => {
        const { gets, registry } = setup({ own: [
            record("a", "findCustomer"),
            record("b", "listCustomers"),
            record("c", "findOrder", "Bundle.shop", "Entity.orders"),
        ] });

        await expect(registry.loadEnabled()).resolves.toEqual([
            task("a", "findCustomer"),
            task("b", "listCustomers"),
            task("c", "findOrder", "shop", "orders"),
        ]);

        expect(gets.map((get) => get.id)).toEqual(["Content__mcp__aiTask.a", "Content__mcp__aiTask.c"]);
    });

    it.each([
        ["no targets", { ...record("x", "broken"), targetBundle: undefined, targetEntity: undefined }, TARGETS, "it has no target bundle and entity"],
        ["a target the app may not read", record("x", "broken"), { ...TARGETS, "Bundle.crm": undefined }, "its target bundle or entity cannot be read (deleted, or the app lacks Bundle and Entity read)"],
        ["a target hid that names nothing", record("x", "broken", "Bundle.crm", "Entity.gone"), TARGETS, "its target bundle or entity cannot be read (deleted, or the app lacks Bundle and Entity read)"],
        ["a deleted entity", record("x", "broken"), { ...TARGETS, "Entity.customers": { _hid: "Entity.customers", name: "customers", bundle: "Bundle.crm", deleted: true } }, "its target bundle or entity cannot be read (deleted, or the app lacks Bundle and Entity read)"],
        ["a target of another type", record("x", "broken", "Bundle.crm", "Bundle.crm"), TARGETS, "its target bundle or entity cannot be read (deleted, or the app lacks Bundle and Entity read)"],
        ["a name no path takes", record("x", "broken"), { ...TARGETS, "Entity.customers": { _hid: "Entity.customers", name: "kündigungen", bundle: "Bundle.crm" } }, "its target bundle or entity cannot be read (deleted, or the app lacks Bundle and Entity read)"],
        ["an entity of another bundle", record("x", "broken", "Bundle.crm", "Entity.orders"), TARGETS, "its target entity orders is not in its target bundle crm"],
    ])("leaves out a task with %s and warns, keeping the others", async (_case, broken, targets, reason) => {
        const { registry } = setup({ own: [broken, record("a", "find", "Bundle.shop", "Entity.orders")] }, targets);

        await expect(registry.loadEnabled()).resolves.toEqual([task("a", "find", "shop", "orders")]);

        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn).toHaveBeenCalledWith(`aiTask "broken": ${reason} — skipped`);
    });

    describe("a workflow task", () => {
        const WORKFLOW = "Workflow.6afc2255e6b81e0732593deb";
        const workflowRecord = (name: string, workflow: Record<string, unknown>, targets: { targetBundle?: unknown; targetEntity?: unknown } = {}): IAiTaskRecord =>
            ({ _hid: `Content__mcp__aiTask.${name}`, name, kind: { _hid: "Field_block_a_workflow.1", workflow }, ...targets });

        it("is kept without a target and without the populated read", async () => {
            const stored = workflowRecord("startOrder", { _hid: "Field__document.1", workflow: WORKFLOW, trigger: " from mcp ", inputFields: ["orderNumber", "urgent", "orderNumber"] });
            const { gets, registry } = setup({ own: [stored] });

            const expected: IAiWorkflowTask = {
                _hid: stored._hid, name: "startOrder", kind: stored.kind,
                start: { workflow: WORKFLOW, trigger: "from mcp", inputFields: ["orderNumber", "urgent"] },
            };
            await expect(registry.loadEnabled()).resolves.toEqual([expected]);

            expect(gets).toEqual([]);
            expect(warn).not.toHaveBeenCalled();
        });

        it("needs no trigger and no input keys, and drops a target it was stored with", async () => {
            const stored = workflowRecord("start", { workflow: WORKFLOW, trigger: "  " }, { targetBundle: "Bundle.crm", targetEntity: "Entity.customers" });
            const { gets, registry } = setup({ own: [stored] });

            const [loaded] = await registry.loadEnabled();

            expect(loaded).toEqual({ _hid: stored._hid, name: "start", kind: stored.kind, start: { workflow: WORKFLOW, inputFields: [] } });
            expect(isWorkflowTask(loaded)).toBe(true);
            expect(gets).toEqual([]);
        });

        it.each([
            ["no workflow", {}, "its workflow is no Workflow hid"],
            ["a hid of another type", { workflow: "Entity.6afc2255e6b81e0732593deb" }, "its workflow is no Workflow hid"],
            ["a hid that leaves its path", { workflow: "Workflow.6afc2255e6b81e0732593deb/../x" }, "its workflow is no Workflow hid"],
            ["a hid with a query", { workflow: "Workflow.6afc2255?source=menu" }, "its workflow is no Workflow hid"],
            ["a hid without an id", { workflow: "Workflow." }, "its workflow is no Workflow hid"],
            ["a populated workflow", { workflow: { _hid: WORKFLOW } }, "its workflow is no Workflow hid"],
            ["a reserved input key", { workflow: WORKFLOW, inputFields: ["orderNumber", "__proto__"] }, 'its input key "__proto__" cannot be a tool parameter'],
            ["an inherited input key", { workflow: WORKFLOW, inputFields: ["toString"] }, 'its input key "toString" cannot be a tool parameter'],
            ["an input key with a dot", { workflow: WORKFLOW, inputFields: ["order.number"] }, 'its input key "order.number" cannot be a tool parameter'],
            ["an input key that starts with a digit", { workflow: WORKFLOW, inputFields: ["1st"] }, 'its input key "1st" cannot be a tool parameter'],
            ["an empty input key", { workflow: WORKFLOW, inputFields: [""] }, 'its input key "" cannot be a tool parameter'],
            ["input keys that are no list", { workflow: WORKFLOW, inputFields: "orderNumber" }, "its input keys are no list of texts"],
            ["an input key that is no text", { workflow: WORKFLOW, inputFields: [7] }, "its input keys are no list of texts"],
        ])("is left out with %s and warns, keeping the others", async (_case, workflow, reason) => {
            const { registry } = setup({ own: [workflowRecord("broken", workflow), record("a", "find", "Bundle.shop", "Entity.orders")] });

            await expect(registry.loadEnabled()).resolves.toEqual([task("a", "find", "shop", "orders")]);

            expect(warn).toHaveBeenCalledTimes(1);
            expect(warn).toHaveBeenCalledWith(`aiTask "broken": ${reason} — skipped`);
        });

        it("does not excuse a record with two kinds from its target", async () => {
            const stored: IAiTaskRecord = { _hid: "Content__mcp__aiTask.x", name: "broken", kind: { search: {}, workflow: { workflow: WORKFLOW } } };
            const { registry } = setup({ own: [stored] });

            await expect(registry.loadEnabled()).resolves.toEqual([]);

            expect(warn).toHaveBeenCalledWith('aiTask "broken": it has no target bundle and entity — skipped');
        });
    });

    it("reads once without a tenant, the default tenant being the current one", async () => {
        const { reads, registry } = setup({ own: [record("a", "find")], shared: [record("b", "other")] });

        await expect(registry.loadEnabled()).resolves.toEqual([task("a", "find")]);
        expect(reads).toHaveLength(1);
    });

    it("does not read again within 15 s, and does after", async () => {
        const { reads, clock, registry } = setup({ own: [record("a", "find")] });

        await registry.loadEnabled();
        clock.time += 14_999;
        await registry.loadEnabled();
        expect(reads).toHaveLength(1);

        clock.time += 1;
        await registry.loadEnabled();
        expect(reads).toHaveLength(2);
    });

    it("keeps an entry per tenant", async () => {
        const { reads, registry } = setup({ own: [record("a", "find")] });

        await runInTenant("tenant-a", () => registry.loadEnabled());
        expect(reads).toHaveLength(2);
        await runInTenant("tenant-a", () => registry.loadEnabled());
        expect(reads).toHaveLength(2);
        await runInTenant("tenant-b", () => registry.loadEnabled());
        expect(reads).toHaveLength(4);
        await registry.loadEnabled();
        expect(reads).toHaveLength(5);
    });

    it("merges a tenant's tasks with the default tenant's, its own first and both of one name kept", async () => {
        const { reads, gets, registry } = setup({ own: [record("own", "find")], shared: [record("shared", "find"), record("other", "other")] });

        await expect(runInTenant("tenant-a", () => registry.loadEnabled()))
            .resolves.toEqual([task("own", "find"), task("shared", "find"), task("other", "other")]);

        expect(reads.map((read) => read.options)).toEqual([undefined, { tenant: null }]);
        expect(gets.map((get) => [get.id, get.options])).toEqual([
            ["Content__mcp__aiTask.own", undefined],
            ["Content__mcp__aiTask.shared", { tenant: null }],
        ]);
    });

    it("drops expired entries before it counts", async () => {
        const { reads, clock, registry } = setup();
        for (let tenant = 0; tenant < 63; tenant++) {
            await runInTenant(`old-${tenant}`, () => registry.loadEnabled());
        }
        clock.time += 15_000;

        await runInTenant("kept", () => registry.loadEnabled());
        await runInTenant("next", () => registry.loadEnabled());
        const before = reads.length;
        await runInTenant("kept", () => registry.loadEnabled());

        // Expired entries still counted, the second write above would have cleared "kept".
        expect(reads).toHaveLength(before);
    });

    it("clears the cache when clients name more tenants than it holds", async () => {
        const { reads, registry } = setup();
        for (let tenant = 0; tenant < 64; tenant++) {
            await runInTenant(`tenant-${tenant}`, () => registry.loadEnabled());
        }
        const full = reads.length;
        await runInTenant("tenant-0", () => registry.loadEnabled());
        expect(reads).toHaveLength(full);

        await runInTenant("one-more", () => registry.loadEnabled());
        const cleared = reads.length;
        await runInTenant("one-more", () => registry.loadEnabled());
        expect(reads).toHaveLength(cleared);
        await runInTenant("tenant-0", () => registry.loadEnabled());
        expect(reads).toHaveLength(cleared + 2);
    });

    it("does not remember a failed read", async () => {
        let fail = true;
        const source: ITaskSource = {
            listRaw: async <T extends IValues>() => {
                if (fail) throw new Error("core away");
                return { data: [] as T[], length: 0 };
            },
            getRaw: async <T extends IValues>(): Promise<T> => {
                throw new Error("not read");
            },
        };
        const registry = createTaskRegistry(source);

        await expect(registry.loadEnabled()).rejects.toThrow("core away");
        fail = false;
        await expect(registry.loadEnabled()).resolves.toEqual([]);
    });

    it("fails the load on a failed name read, and does not remember it either", async () => {
        let fail = true;
        const source: ITaskSource = {
            listRaw: async <T extends IValues>() => ({ data: [record("a", "find")] as unknown as T[], length: 1 }),
            getRaw: async <T extends IValues>(): Promise<T> => {
                if (fail) throw new Error("core away");
                return { ...record("a", "find"), targetBundle: TARGETS["Bundle.crm"], targetEntity: TARGETS["Entity.customers"] } as unknown as T;
            },
        };
        const registry = createTaskRegistry(source);

        await expect(registry.loadEnabled()).rejects.toThrow("core away");
        fail = false;
        await expect(registry.loadEnabled()).resolves.toEqual([task("a", "find")]);
    });
});

describe("taskMode", () => {
    const withKind = (kind: IAiTask["kind"]): IAiTask => ({ ...task("a", "find"), kind });

    it("reads the block's one choice with its settings, past the stored hids", () => {
        const list = { _hid: "Field__document.1", filterFields: ["number"], sort: { field: "createdAt", direction: "desc" as const } };

        expect(taskMode(withKind({ _hid: "Field_block_a_list.1", list }))).toEqual({ kind: "list", list });
        expect(taskMode(withKind({ search: { resultLimit: 5 } }))).toEqual({ kind: "search", search: { resultLimit: 5 } });
        expect(taskMode(withKind({ get: "hid" }))).toEqual({ kind: "get" });
    });

    it("reads a create with its input fields", () => {
        const create = { _hid: "Field__document.2", inputFields: ["title", "amount"] };

        expect(taskMode(withKind({ _hid: "Field_block_a_create.1", create }))).toEqual({ kind: "create", create });
        expect(taskMode(withKind({ create: undefined }))).toEqual({ kind: "create", create: {} });
    });

    it("takes a choice stored without settings as empty settings", () => {
        expect(taskMode(withKind({ _hid: "Field_block_a_list.1", list: undefined }))).toEqual({ kind: "list", list: {} });
        expect(taskMode(withKind({ search: {} }))).toEqual({ kind: "search", search: {} });
    });

    it("reads a workflow from the checked start of a workflow task, not from the stored block", () => {
        const start = { workflow: "Workflow.6afc2255e6b81e0732593deb", inputFields: ["orderNumber"] };
        const workflowTask: IAiWorkflowTask = { _hid: "Content__mcp__aiTask.w", name: "start", kind: { workflow: { workflow: "Workflow.other" } }, start };

        expect(taskMode(workflowTask)).toEqual({ kind: "workflow", start });
        expect(isWorkflowTask(workflowTask)).toBe(true);
    });

    it("finds none for a workflow kind on a task with a target, which the registry never makes", () => {
        expect(taskMode(withKind({ workflow: { workflow: "Workflow.6afc2255e6b81e0732593deb" } }))).toBeUndefined();
        expect(isWorkflowTask(withKind({ search: {} }))).toBe(false);
    });

    const unknownChoice: Record<string, unknown> = { remove: {} };
    it.each([
        ["no kind", undefined],
        ["a block without a choice", { _hid: "Field_block_a_search.1" }],
        ["two choices", { search: {}, get: "hid" }],
        ["a choice that is no kind", unknownChoice as IAiTaskKindBlock],
    ])("finds none for %s", (_case, kind) => {
        expect(taskMode(withKind(kind))).toBeUndefined();
    });
});

describe("isWriteTask", () => {
    const withKind = (kind: IAiTask["kind"]): IAiTask => ({ ...task("a", "find"), kind });

    it("is true for a create and a workflow only", () => {
        const start = { workflow: "Workflow.6afc2255e6b81e0732593deb", inputFields: [] };
        expect(isWriteTask({ _hid: "Content__mcp__aiTask.w", name: "start", kind: { workflow: {} }, start })).toBe(true);
        expect(isWriteTask(withKind({ create: { inputFields: ["title"] } }))).toBe(true);
        expect(isWriteTask(withKind({ search: {} }))).toBe(false);
        expect(isWriteTask(withKind({ list: { filterFields: ["number"] } }))).toBe(false);
        expect(isWriteTask(withKind({ get: "hid" }))).toBe(false);
        expect(isWriteTask(withKind(undefined))).toBe(false);
    });
});
