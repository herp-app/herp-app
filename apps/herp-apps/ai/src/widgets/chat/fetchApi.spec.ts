import { describe, expect, it } from "@jest/globals";
import type { IFetchAnswer, IFetchInit } from "./fetchApi.js";
import { createFetchApi } from "./fetchApi.js";

/**
 * @file Specs of the small api the panel's turn client talks through: the panel's `appFetch`
 * (bound to the app by the host) with the shape of an axios instance. JSON goes out and comes
 * back, query values become the query string, and a refused request throws with its status and
 * answer where the turn client looks for them.
 */

interface ICall {
    path: string;
    init?: IFetchInit;
}

function answer(status: number, body: unknown): IFetchAnswer {
    return { status, ok: status >= 200 && status < 300, json: async () => body };
}

function fetcher(reply: IFetchAnswer) {
    const calls: ICall[] = [];
    const fetch = async (path: string, init?: IFetchInit) => {
        calls.push({ path, init });
        return reply;
    };
    return { fetch, calls };
}

describe("createFetchApi", () => {

    it("posts JSON and gives the answer as data", async () => {
        const { fetch, calls } = fetcher(answer(202, { turnId: "t1" }));
        const signal = new AbortController().signal;

        const result = await createFetchApi(fetch).post<{ turnId: string }>("/turns", { question: "Hi" }, { headers: { "x-tenant": "a" }, signal });

        expect(result.data).toEqual({ turnId: "t1" });
        expect(calls).toEqual([{
            path: "/turns",
            init: { method: "POST", body: JSON.stringify({ question: "Hi" }), headers: { "Content-Type": "application/json", "x-tenant": "a" }, signal },
        }]);
    });

    it("gets with the query values in the path", async () => {
        const { fetch, calls } = fetcher(answer(200, { events: [], next: 0, done: false }));

        await createFetchApi(fetch).get("/turns/t1", { params: { after: 3, wait: 20 } });

        expect(calls[0].path).toBe("/turns/t1?after=3&wait=20");
        expect(calls[0].init?.method).toBe("GET");
    });

    it("throws a refusal with its status and answer", async () => {
        const { fetch } = fetcher(answer(429, { message: "Too many answers are running.", reason: "limit" }));

        await expect(createFetchApi(fetch).post("/turns", {})).rejects.toMatchObject({
            response: { status: 429, data: { message: "Too many answers are running.", reason: "limit" } },
        });
    });

    it("throws a refusal without a readable answer with its status only", async () => {
        const broken: IFetchAnswer = { status: 502, ok: false, json: async () => { throw new Error("no json"); } };

        await expect(createFetchApi(async () => broken).get("/turns/t1")).rejects.toMatchObject({ response: { status: 502, data: undefined } });
    });

    it("gives no data for an answer without a body", async () => {
        const empty: IFetchAnswer = { status: 200, ok: true, json: async () => { throw new Error("no body"); } };

        await expect(createFetchApi(async () => empty).post("/turns/t1/stop", {})).resolves.toEqual({ data: undefined });
    });
});
