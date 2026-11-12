import { describe, expect, it } from "@jest/globals";
import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import { createRecord, getRecord, listRecords, updateRecord } from "./dataRunner.js";
import { GatewayError } from "./gatewayError.js";
import type { IDataSource } from "./dataRunner.js";
import type { IDataEndpointMode } from "./endpointRegistry.js";

/**
 * @file The data endpoints: a list with exact filters, a limit and an offset inside the endpoint's
 * bounds and in its order; one record of the endpoint's entity and no other; create and update
 * with the allowed input fields only; every answer flat, `_hid` plus the output fields.
 */

const ORDER = "Content__shop__order.6af3210e12a5b8a0c3e1f030";
const STORED: IValues = { _hid: ORDER, number: "A-1", total: 12, customer: "Content__crm__customer.6af3210e12a5b8a0c3e1f031", notes: "secret" };

const mode: IDataEndpointMode = {
    kind: "data",
    bundle: "shop",
    entity: "order",
    operations: ["list", "get", "create", "update"],
    outputFields: ["number", "total", "customer"],
    inputFields: ["number", "total"],
    filterFields: ["number", "customer"],
    resultLimit: 20,
    sort: { field: "number", direction: "asc" },
};

interface ICall {
    op: "list" | "hids" | "get" | "create" | "update";
    args: unknown[];
}

/** A content source answering with STORED (or `answer` for a get), recording every call. */
function source(answer: IValues = STORED, fixedMatches = true) {
    const calls: ICall[] = [];
    const content: IDataSource = {
        listRaw: async <T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString): Promise<IListResponse<T>> => {
            calls.push({ op: "list", args: [bundle, entity, params] });
            return { data: [STORED as T], length: 41 };
        },
        listHidsRaw: async (bundle: string, entity: string, params?: RestApiQueryString): Promise<IListResponse<string>> => {
            calls.push({ op: "hids", args: [bundle, entity, params] });
            return fixedMatches ? { data: [ORDER], length: 1 } : { data: [], length: 0 };
        },
        getRaw: async <T extends IValues>(hid: string): Promise<T> => {
            calls.push({ op: "get", args: [hid] });
            return answer as T;
        },
        createRaw: async <T extends IValues>(bundle: string, entity: string, input: Omit<T, "_hid">): Promise<T> => {
            calls.push({ op: "create", args: [bundle, entity, input] });
            return { ...STORED, ...input } as unknown as T;
        },
        updateRaw: async <T extends IValues>(hid: string, input: Partial<T>): Promise<T> => {
            calls.push({ op: "update", args: [hid, input] });
            return { ...STORED, ...input } as unknown as T;
        },
    };
    const argsOf = (op: ICall["op"]) => calls.filter((call) => call.op === op).map((call) => call.args);
    return { content, calls, argsOf };
}

const FLAT = { _hid: ORDER, number: "A-1", total: 12, customer: "Content__crm__customer.6af3210e12a5b8a0c3e1f031" };

describe("listRecords", () => {
    it("filters exactly, pages inside the limit, keeps the endpoint's order and answers flat", async () => {
        const { content, argsOf } = source();
        await expect(listRecords(content, mode, { number: "A-1", limit: "5", offset: "10" })).resolves.toEqual({ data: [FLAT], length: 41 });
        expect(argsOf("list")).toEqual([["shop", "order", {
            filter: JSON.stringify({ _hid: "", fields: { deleted: { $ne: true }, number: { $eq: "A-1" } } }),
            limit: 5,
            skip: 10,
            sort: JSON.stringify({ number: 1 }),
        }]]);
    });

    it("takes the endpoint's limit without one and never more", async () => {
        const { content, argsOf } = source();
        await listRecords(content, mode, {});
        await listRecords(content, mode, { limit: "999" });
        expect(argsOf("list").map((args) => (args[2] as RestApiQueryString).limit)).toEqual([20, 20]);
    });

    it.each([
        ["an unknown parameter", { status: "open" }],
        ["a repeated filter", { number: ["A-1", "A-2"] }],
        ["a bad limit", { limit: "0" }],
        ["a bad offset", { offset: "-1" }],
    ])("refuses %s with 400", async (_label, query) => {
        const { content, calls } = source();
        await expect(listRecords(content, mode, query)).rejects.toMatchObject({ status: 400 });
        expect(calls).toEqual([]);
    });
});

describe("getRecord", () => {
    it("reads one record of the endpoint's entity, flat", async () => {
        const { content, argsOf } = source();
        await expect(getRecord(content, mode, ORDER)).resolves.toEqual(FLAT);
        expect(argsOf("get")).toEqual([[ORDER]]);
    });

    it("answers 404 for a hid of another entity or one that could leave the path", async () => {
        const { content, calls } = source();
        for (const hid of ["Content__crm__customer.6af3210e12a5b8a0c3e1f031", `${ORDER}?populateLevel=5`, "Content__shop__order.x/schema/f"]) {
            await expect(getRecord(content, mode, hid)).rejects.toMatchObject({ status: 404 });
        }
        expect(calls).toEqual([]);
    });

    it("answers 404 for a deleted record", async () => {
        const { content } = source({ ...STORED, deleted: true });
        await expect(getRecord(content, mode, ORDER)).rejects.toMatchObject({ status: 404 });
    });

    it("returns every field when the endpoint names no output field", async () => {
        const { content } = source();
        await expect(getRecord(content, { ...mode, outputFields: [] }, ORDER)).resolves.toEqual(STORED);
    });
});

describe("createRecord and updateRecord", () => {
    it("write the allowed input fields and answer flat", async () => {
        const { content, argsOf } = source();
        await expect(createRecord(content, mode, { number: "A-2", total: 3 })).resolves.toEqual({ ...FLAT, number: "A-2", total: 3 });
        expect(argsOf("create")).toEqual([["shop", "order", { number: "A-2", total: 3 }]]);
        await expect(updateRecord(content, mode, ORDER, { total: 4 })).resolves.toEqual({ ...FLAT, total: 4 });
        expect(argsOf("update")).toEqual([[ORDER, { total: 4 }]]);
    });

    it.each([
        ["a field that is no input field", { notes: "x" }],
        ["an empty body", {}],
        ["no object", ["number"]],
    ])("refuse %s with 400", async (_label, body) => {
        const { content, calls } = source();
        await expect(createRecord(content, mode, body)).rejects.toBeInstanceOf(GatewayError);
        await expect(updateRecord(content, mode, ORDER, body)).rejects.toMatchObject({ status: 400 });
        expect(calls).toEqual([]);
    });

    it("refuses an update of another entity's record with 404", async () => {
        const { content } = source();
        await expect(updateRecord(content, mode, "Content__crm__customer.6af3210e12a5b8a0c3e1f031", { total: 1 })).rejects.toMatchObject({ status: 404 });
    });
});

describe("a fixed filter", () => {
    const CATEGORY = "Content__shop__category.6af3210e12a5b8a0c3e1f032";
    const fixed: IDataEndpointMode = { ...mode, filter: { category: { $eq: CATEGORY }, total: { $gt: 0 } } };

    it("is added to the caller's filters of a list", async () => {
        const { content, argsOf } = source();
        await listRecords(content, fixed, { number: "A-1" });
        const filter = JSON.parse(String((argsOf("list")[0][2] as RestApiQueryString).filter));
        expect(filter).toEqual({ _hid: "", fields: { deleted: { $ne: true }, number: { $eq: "A-1" }, $and: [fixed.filter] } });
    });

    it("lets a get and an update reach a matching record only", async () => {
        const matching = source();
        await expect(getRecord(matching.content, fixed, ORDER)).resolves.toEqual(FLAT);
        const probe = JSON.parse(String((matching.argsOf("hids")[0][2] as RestApiQueryString).filter));
        expect(probe).toEqual({ _hid: "", fields: { $and: [fixed.filter, { _hid: { $eq: ORDER } }] } });

        const outside = source(STORED, false);
        await expect(getRecord(outside.content, fixed, ORDER)).rejects.toMatchObject({ status: 404 });
        await expect(updateRecord(outside.content, fixed, ORDER, { total: 4 })).rejects.toMatchObject({ status: 404 });
        expect(outside.argsOf("get")).toEqual([]);
        expect(outside.argsOf("update")).toEqual([]);
    });

    it("sets its equals values on a create and an update, whatever the body says", async () => {
        const { content, argsOf } = source();
        await createRecord(content, fixed, { number: "A-3" });
        expect(argsOf("create")[0][2]).toEqual({ number: "A-3", category: CATEGORY });
        await updateRecord(content, fixed, ORDER, { total: 4 });
        expect(argsOf("update")[0][1]).toEqual({ total: 4, category: CATEGORY });
    });
});
