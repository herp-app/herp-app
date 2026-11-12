import { describe, expect, it, jest } from "@jest/globals";
import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import { currentTenant, runInTenant } from "herp-connect";
import { createEndpointRegistry, isEndpointPath, toEndpoint } from "./endpointRegistry.js";
import type { IEndpointRecord, IEndpointSource } from "./endpointRegistry.js";

/**
 * @file The endpoint registry: which `endpoint` records become routes, with their kind's settings,
 * their target names and who may call them; what is left out with a warning (a bad or taken path,
 * no single kind, a data endpoint without a readable target or operation, an action without a
 * workflow); and the short cache per tenant.
 */

const BUNDLE = { _hid: "Bundle.6af3210e12a5b8a0c3e1f001", name: "shop", deleted: false };
const ENTITY = {
    _hid: "Entity.6af3210e12a5b8a0c3e1f002",
    name: "order",
    bundle: BUNDLE._hid,
    fields: { number: "Field__string.6af3210e12a5b8a0c3e1f003", total: "Field__number.6af3210e12a5b8a0c3e1f004", customer: "Field__reference.6af3210e12a5b8a0c3e1f005" },
};
const ROLE = "Content__system__roles.6af3210e12a5b8a0c3e1f006";
const USER = "Content__system__users.6af3210e12a5b8a0c3e1f007";
const WORKFLOW = "Workflow.6af3210e12a5b8a0c3e1f008";

function dataRecord(overrides: Partial<IEndpointRecord> = {}): IEndpointRecord {
    return {
        _hid: "Content__gateway__endpoint.6af3210e12a5b8a0c3e1f010",
        path: "orders",
        label: "Orders",
        kind: { _hid: "x", data: { operations: ["list", "get"], outputFields: ["number", "total"], filterFields: ["number"], resultLimit: 20, sort: { field: "number", direction: "asc" } } },
        targetBundle: BUNDLE._hid,
        targetEntity: ENTITY._hid,
        allowedRoles: [ROLE],
        allowedUsers: [USER],
        enabled: true,
        ...overrides,
    };
}

function actionRecord(overrides: Partial<IEndpointRecord> = {}): IEndpointRecord {
    return {
        _hid: "Content__gateway__endpoint.6af3210e12a5b8a0c3e1f011",
        path: "checkout",
        label: "Checkout",
        kind: { _hid: "y", action: { workflow: WORKFLOW, trigger: "shop", inputFields: ["cart"] } },
        allowedUsers: [USER],
        enabled: true,
        ...overrides,
    };
}

/** A content source holding `records` per tenant ("" is the default one) and the populated targets, counting its reads. */
function sourceOf(records: Record<string, IEndpointRecord[]>) {
    const reads = { list: 0, get: 0 };
    const source: IEndpointSource = {
        listRaw: async <T extends IValues>(_bundle: string, _entity: string, _params?: RestApiQueryString, options?: { tenant?: string | null }): Promise<IListResponse<T>> => {
            reads.list++;
            const tenant = options?.tenant === null ? "" : currentTenant() ?? "";
            const data = (records[tenant] ?? []) as unknown as T[];
            return { data, length: data.length };
        },
        getRaw: async <T extends IValues>(hid: string): Promise<T> => {
            reads.get++;
            const record = Object.values(records).flat().find((candidate) => candidate._hid === hid);
            return { ...record, targetBundle: BUNDLE, targetEntity: ENTITY } as unknown as T;
        },
    };
    return { source, reads };
}

describe("isEndpointPath", () => {
    it("takes lowercase letters, digits and inner hyphens only", () => {
        for (const path of ["orders", "order-items", "v2"]) expect(isEndpointPath(path)).toBe(true);
        for (const path of ["", "Orders", "-orders", "orders-", "a/b", "openapi.json", "a b", "x".repeat(65)]) expect(isEndpointPath(path)).toBe(false);
    });

    it("refuses the gateway's own names", () => {
        expect(isEndpointPath("openapi")).toBe(false);
        expect(isEndpointPath("docs")).toBe(false);
    });
});

describe("toEndpoint", () => {
    const names = { bundle: "shop", entity: "order", fields: { number: "string", total: "number", customer: "reference" } };

    it("reads a data endpoint with its settings and target", () => {
        expect(toEndpoint(dataRecord(), names)).toEqual({
            _hid: "Content__gateway__endpoint.6af3210e12a5b8a0c3e1f010",
            path: "orders",
            label: "Orders",
            allowedRoles: [ROLE],
            allowedUsers: [USER],
            mode: {
                kind: "data",
                bundle: "shop",
                entity: "order",
                fieldTypes: names.fields,
                operations: ["list", "get"],
                outputFields: ["number", "total"],
                inputFields: [],
                filterFields: ["number"],
                resultLimit: 20,
                sort: { field: "number", direction: "asc" },
            },
        });
    });

    it("reads an action endpoint", () => {
        expect(toEndpoint(actionRecord(), undefined)).toMatchObject({
            path: "checkout",
            allowedRoles: [],
            allowedUsers: [USER],
            mode: { kind: "action", workflow: WORKFLOW, trigger: "shop", inputFields: ["cart"] },
        });
    });

    it("says why it leaves a record out", () => {
        expect(toEndpoint(dataRecord({ path: "Orders" }), names)).toEqual({ refused: expect.stringContaining("path") });
        expect(toEndpoint(dataRecord({ kind: { _hid: "x" } }), names)).toEqual({ refused: expect.stringContaining("kind") });
        expect(toEndpoint(dataRecord(), undefined)).toEqual({ refused: expect.stringContaining("target") });
        expect(toEndpoint(dataRecord({ kind: { _hid: "x", data: { operations: [] } } }), names)).toEqual({ refused: expect.stringContaining("operation") });
        expect(toEndpoint(actionRecord({ kind: { _hid: "y", action: { workflow: "Bundle.6af3210e12a5b8a0c3e1f001" } } }), undefined)).toEqual({ refused: expect.stringContaining("workflow") });
    });

    it("reads the fixed filter, and refuses one that is no filter", () => {
        const fixed = { category: { $eq: "Content__shop__category.6af3210e12a5b8a0c3e1f015" } };
        const withFilter = dataRecord({ kind: { _hid: "x", data: { operations: ["list"], filter: JSON.stringify({ _hid: "", fields: fixed }) } } });
        expect(toEndpoint(withFilter, names)).toMatchObject({ mode: { filter: fixed } });
        const empty = dataRecord({ kind: { _hid: "x", data: { operations: ["list"], filter: JSON.stringify({ _hid: "", fields: {} }) } } });
        expect(toEndpoint(empty, names)).not.toHaveProperty("mode.filter");
        expect(toEndpoint(dataRecord({ kind: { _hid: "x", data: { operations: ["list"], filter: null } } }), names)).not.toHaveProperty("mode.filter");
        expect(toEndpoint(dataRecord({ kind: { _hid: "x", data: { operations: ["list"], filter: "{broken" } } }), names)).toEqual({ refused: expect.stringContaining("filter") });
    });

    it("keeps only known operations and string field names", () => {
        const record = dataRecord({ kind: { _hid: "x", data: { operations: ["list", "drop"], outputFields: ["number", 7, ""], inputFields: ["number"] } } });
        const endpoint = toEndpoint(record, names);
        expect(endpoint).toMatchObject({ mode: { operations: ["list"], outputFields: ["number"], inputFields: ["number"], resultLimit: 50 } });
    });
});

describe("createEndpointRegistry", () => {
    it("loads the enabled endpoints with their target names, reading each target once", async () => {
        const second = dataRecord({ _hid: "Content__gateway__endpoint.6af3210e12a5b8a0c3e1f012", path: "order-list" });
        const { source, reads } = sourceOf({ "": [dataRecord(), second, actionRecord()] });
        const endpoints = await createEndpointRegistry(source).loadEnabled();
        expect(endpoints.map((endpoint) => endpoint.path)).toEqual(["orders", "order-list", "checkout"]);
        expect(reads.get).toBe(1);
    });

    it("leaves out a taken path and an unusable record with a warning", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
        const taken = dataRecord({ _hid: "Content__gateway__endpoint.6af3210e12a5b8a0c3e1f013" });
        const { source } = sourceOf({ "": [dataRecord(), taken, actionRecord({ path: "BAD" })] });
        const endpoints = await createEndpointRegistry(source).loadEnabled();
        expect(endpoints.map((endpoint) => endpoint._hid)).toEqual(["Content__gateway__endpoint.6af3210e12a5b8a0c3e1f010"]);
        expect(warn).toHaveBeenCalledTimes(2);
        warn.mockRestore();
    });

    it("puts the tenant's own endpoints before the default tenant's, and caches per tenant", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
        let now = 0;
        const own = dataRecord({ _hid: "Content__gateway__endpoint.6af3210e12a5b8a0c3e1f014", label: "Own orders" });
        const { source, reads } = sourceOf({ north: [own], "": [dataRecord(), actionRecord()] });
        const registry = createEndpointRegistry(source, () => now);
        const endpoints = await runInTenant("north", () => registry.loadEnabled());
        expect(endpoints.map((endpoint) => endpoint.label)).toEqual(["Own orders", "Checkout"]);
        await runInTenant("north", () => registry.loadEnabled());
        expect(reads.list).toBe(2);
        now = 60_000;
        await runInTenant("north", () => registry.loadEnabled());
        expect(reads.list).toBe(4);
        warn.mockRestore();
    });
});
