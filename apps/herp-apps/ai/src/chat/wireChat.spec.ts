import { afterEach, describe, expect, it } from "@jest/globals";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import type { IListResponse, IValues } from "herp-types";
import { MCP_APP_NAME } from "../mcp/mcpClient.js";
import { createTurnStore } from "./turnStore.js";
import type { IChatApp } from "./wireChat.js";
import { turnServices, wireChat } from "./wireChat.js";

/**
 * @file Specs of the chat's wiring to the app: the turn routes sit on the core-facing listener, a
 * turn reads no record, the assistant's provider is read with the app's own connector, the tools are
 * listed as the user with the turn's newest token and called through the MCP Server app, the
 * listing stops at the turn's signal, the turn's signal reaches every herp call of the setup, and
 * the user's label is left out when herp gives none.
 */

const ANNA = "Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa";
const PROVIDER: IValues = {
    _hid: "Content__ai__aiProvider.000000000000000000000001", providerName: "LM Studio", providerAdapter: "openai-compatible",
    providerBaseUrl: "http://localhost:1234/v1", providerDefaultModel: "qwen", providerActive: true, providerAssistant: true,
};

/** The signal of a turn that runs on. */
const SIGNAL = new AbortController().signal;

function token(expSeconds: number, mark = "a"): string {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    return `${part({ alg: "HS256" })}.${part({ id: ANNA, act: true, exp: expSeconds, mark })}.signature`;
}

function fakeApp(options: { label?: string | Error; provider?: IValues } = {}) {
    const calls: string[] = [];
    /** The signal each call to herp got, in the order of `calls`. */
    const signals: Array<AbortSignal | undefined> = [];
    const registered: Array<(instance: FastifyInstance) => void> = [];
    const who = (userToken: string | undefined) => (userToken === undefined ? "app" : `user ${userToken.slice(-20, -10)}`);
    const content = (userToken?: string) => ({
        listRaw: async <T extends IValues>(bundle: string, entity: string, _params?: unknown, callOptions?: { signal?: AbortSignal }) => {
            calls.push(`${who(userToken)}: list ${bundle}/${entity}`);
            signals.push(callOptions?.signal);
            return { data: bundle === "ai" ? [options.provider ?? PROVIDER] : [], length: 0 } as IListResponse<IValues> as IListResponse<T>;
        },
        revealSecret: async (hid: string, path: string[], callOptions?: { signal?: AbortSignal }) => {
            calls.push(`${who(userToken)}: reveal ${hid} ${path.join("/")}`);
            signals.push(callOptions?.signal);
            return "sk-secret";
        },
        getLabel: async (hid: string, callOptions?: { signal?: AbortSignal }) => {
            calls.push(`${who(userToken)}: label ${hid}`);
            signals.push(callOptions?.signal);
            if (options.label instanceof Error) throw options.label;
            return options.label ?? hid;
        },
    });
    const app: IChatApp = {
        connector: {
            content: content(),
            asUser: (userToken) => ({
                content: content(userToken),
                appApi: (name) => ({
                    post: async () => {
                        calls.push(`${who(userToken)}: post to ${name}`);
                        throw Object.assign(new Error("Request failed"), { response: { status: 404 } });
                    },
                }),
            }),
        },
        routes: (register) => { registered.push(register); },
    };
    return { app, calls, signals, registered };
}

function startedTurn(now: () => number = () => 0) {
    const store = createTurnStore({ now });
    const turn = store.start({ caller: ANNA, tenant: undefined, question: "Hi", history: [] });
    if ("refused" in turn) throw new Error("refused");
    return { store, turn };
}

let instance: FastifyInstance | undefined;

afterEach(async () => {
    await instance?.close();
    instance = undefined;
});

describe("wireChat", () => {

    it("puts the turn routes on the core-facing listener, for the user of each request", async () => {
        const { app, calls, registered } = fakeApp();
        wireChat(app, createTurnStore());
        instance = Fastify();
        expect(registered).toHaveLength(1);
        registered[0](instance);

        const userToken = token(Math.floor(Date.now() / 1000) + 120);
        const unknown = await instance.inject({ method: "GET", url: "/api/turns/3f0e2a52-6f0c-4d6e-9d3b-0a4b8f6f7a11?wait=0", headers: { "x-herp-caller": ANNA, "x-herp-user-token": userToken } });
        const anonymous = await instance.inject({ method: "POST", url: "/api/turns", payload: { question: "Hi" } });
        const conversations = await instance.inject({ method: "POST", url: "/api/conversations", headers: { "x-herp-caller": ANNA, "x-herp-user-token": userToken } });

        expect(unknown.statusCode).toBe(404);
        expect(anonymous.statusCode).toBe(401);
        expect(conversations.statusCode).toBe(404);
        expect(calls).toEqual([]);
    });
});

describe("turnServices", () => {

    it("gives a turn no access to records: only the provider, the model, the tools and the user's label", () => {
        const { app } = fakeApp();
        const { turn } = startedTurn();

        expect(Object.keys(turnServices(app, turn)).sort()).toEqual(["connectTools", "languageModel", "now", "provider", "stream", "userLabel"]);
    });

    it("reads the assistant's provider with the app's own connector", async () => {
        const { app, calls } = fakeApp();
        const { turn } = startedTurn();
        turn.tokens.offer(ANNA, token(120));

        await expect(turnServices(app, turn).provider(SIGNAL)).resolves.toMatchObject({ name: "LM Studio" });

        expect(calls).toEqual(["app: list ai/aiProvider"]);
    });

    it("reads the provider's key from the secret store with the app's own connector, never as the user", async () => {
        const { app, calls } = fakeApp({ provider: { ...PROVIDER, providerApiKey: { $secretStatus: "set" } } });
        const { turn } = startedTurn();
        turn.tokens.offer(ANNA, token(120));

        await expect(turnServices(app, turn).provider(SIGNAL)).resolves.toMatchObject({ apiKey: "sk-secret" });

        expect(calls).toEqual(["app: list ai/aiProvider", `app: reveal ${String(PROVIDER._hid)} providerApiKey`]);
    });

    it("lists the tools with the newest token of the turn", async () => {
        const { app, calls } = fakeApp();
        const { turn } = startedTurn();
        const first = token(120, "first");
        const second = token(240, "second");

        turn.tokens.offer(ANNA, first);
        await turnServices(app, turn).connectTools(SIGNAL);
        turn.tokens.offer(ANNA, second);
        await turnServices(app, turn).connectTools(SIGNAL);

        expect(calls).toEqual([
            `user ${first.slice(-20, -10)}: list mcp/aiTask`, `user ${first.slice(-20, -10)}: list mcp/aiTask`,
            `user ${second.slice(-20, -10)}: list mcp/aiTask`, `user ${second.slice(-20, -10)}: list mcp/aiTask`,
        ]);
    });

    it("lists no tools once the token ran out: the turn fails instead of acting without the user", async () => {
        let now = 0;
        const { app } = fakeApp();
        const { turn } = startedTurn(() => now);
        turn.tokens.offer(ANNA, token(120));
        now = 120_000;

        await expect(turnServices(app, turn).connectTools(SIGNAL)).rejects.toThrow();
    });

    it("lists no tools once the turn's signal fired", async () => {
        const { app, calls } = fakeApp();
        const { turn } = startedTurn();
        turn.tokens.offer(ANNA, token(120));

        await expect(turnServices(app, turn).connectTools(AbortSignal.abort(new Error("stopped")))).rejects.toThrow("stopped");

        expect(calls).toEqual([]);
    });

    it("lists the tools as the user and gives none without tasks", async () => {
        const { app, calls } = fakeApp();
        const { turn } = startedTurn();
        const userToken = token(120);
        turn.tokens.offer(ANNA, userToken);

        const toolset = await turnServices(app, turn).connectTools(SIGNAL);

        expect(toolset.tools).toEqual({});
        expect(calls).toEqual([`user ${userToken.slice(-20, -10)}: list mcp/aiTask`, `user ${userToken.slice(-20, -10)}: list mcp/aiTask`]);
    });

    it("hands the turn's signal to every call of its setup: the provider, its key, the tool listing and the label", async () => {
        const { app, calls, signals } = fakeApp({ provider: { ...PROVIDER, providerApiKey: { $secretStatus: "set" } }, label: "Anna Example" });
        const { turn } = startedTurn();
        turn.tokens.offer(ANNA, token(120));
        const services = turnServices(app, turn);

        await services.provider(SIGNAL);
        await services.connectTools(SIGNAL);
        await services.userLabel(SIGNAL);

        expect(calls.map((call) => call.replace(/^user [^:]+:/, "user:"))).toEqual([
            "app: list ai/aiProvider", `app: reveal ${String(PROVIDER._hid)} providerApiKey`,
            "user: list mcp/aiTask", "user: list mcp/aiTask", `user: label ${ANNA}`,
        ]);
        expect(signals).toEqual([SIGNAL, SIGNAL, SIGNAL, SIGNAL, SIGNAL]);
    });

    it("names the MCP Server app for the tool calls", () => {
        expect(MCP_APP_NAME).toBe("mcp.herp.app");
    });

    it("gives the user's label, and none when herp has only the hid or refuses", async () => {
        const named = fakeApp({ label: "Anna Example" });
        const bare = fakeApp();
        const refused = fakeApp({ label: new Error("Request failed") });
        const { turn } = startedTurn();
        turn.tokens.offer(ANNA, token(120));

        await expect(turnServices(named.app, turn).userLabel(SIGNAL)).resolves.toBe("Anna Example");
        await expect(turnServices(bare.app, turn).userLabel(SIGNAL)).resolves.toBeUndefined();
        await expect(turnServices(refused.app, turn).userLabel(SIGNAL)).resolves.toBeUndefined();
        expect(named.calls).toEqual([expect.stringContaining(`label ${ANNA}`)]);
    });
});
