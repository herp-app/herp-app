import { afterEach, describe, expect, it, jest } from "@jest/globals";
import Fastify from "fastify";
import type { UserTokenSource } from "herp-app";
import { currentTenant } from "herp-connect";
import type HerpConnect from "herp-connect";
import type { IValues } from "herp-types";
import { APP_USER_TOKEN_HEADER, TENANT_HEADER, userTokenOf } from "herp-types/utils";
import { createTaskRegistry, type IAiTask, type IAiTaskRecord, type ITaskSource } from "./taskRegistry.js";
import { registerUserMcpRoute, SELECTED_TASKS_META, type IUserMcpHost } from "./userMcpRoute.js";

/**
 * @file Specs of POST /api/mcp through a real McpServer and transport with a fake host: no token, no
 * service; a message's selection, under the key both apps pin, decides the tools; the tool list
 * probes as the user and nothing else does; a selected task of a write kind (create or workflow) is neither
 * offered nor run here; and the tenant reaches the tasks, the probes and the tool runs. A caller
 * that goes away during a tool call, on a real port, aborts the core call of that tool, and one that
 * went away before the route ran gets no tool run at all.
 */

const AXIOS_ACCEPT = "application/json, text/plain, */*";
const TOKEN_A = "made-up-token-a";
const TOKEN_B = "made-up-token-b";
const TENANT = "Content__system__tenants.a";

const NO_TOKEN_BODY = {
    jsonrpc: "2.0",
    error: { code: -32000, message: "No user token: update the MCP Server app so it may act as the user." },
    id: null,
};

function task(name: string, targetEntity: string, overrides: Partial<IAiTask> = {}): IAiTask {
    return {
        _hid: `Content__mcp__aiTask.${name}`, name, kind: { list: { filterFields: ["number"] } }, targetBundle: "crm",
        targetEntity, outputFields: ["number"], ...overrides,
    };
}

const FIND_CUSTOMER = task("findCustomer", "customers");
const FIND_ORDER = task("findOrder", "orders");
const ADD_CUSTOMER = task("addCustomer", "customers", { kind: { create: { inputFields: ["number"] } }, targetFields: { number: "string" } });

const START_ORDER: IAiTask = {
    _hid: "Content__mcp__aiTask.startOrder", name: "startOrder", kind: { workflow: {} },
    start: { workflow: "Workflow.6afc2255e6b81e0732593deb", inputFields: ["number"] },
};

function hids(...tasks: IAiTask[]) {
    return { [SELECTED_TASKS_META]: tasks.map((entry) => entry._hid) };
}

function toolsList(meta?: Record<string, unknown>) {
    return { jsonrpc: "2.0", id: 1, method: "tools/list", params: meta ? { _meta: meta } : {} };
}

function toolsCall(name: string, meta?: Record<string, unknown>) {
    return { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: { number: "7" }, ...(meta ? { _meta: meta } : {}) } };
}

const INITIALIZE = {
    jsonrpc: "2.0", id: 3, method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "spec", version: "1.0.0" } },
};

/** Fails like axios: its config holds the headers of the call, so it must never be logged whole. */
function failure(status: number, data?: unknown, token = TOKEN_A) {
    return Object.assign(new Error(`Request failed with status code ${status}`), {
        config: { headers: { [APP_USER_TOKEN_HEADER]: token } },
        response: { status, data },
    });
}

/** `refusals` per token: the entities that token's user fails on, with the error to fail with. */
function setup(options: { tasks?: IAiTask[]; refusals?: Record<string, Record<string, unknown>>; loadTasks?: IUserMcpHost["loadTasks"] } = {}) {
    const tasks = options.tasks ?? [FIND_CUSTOMER, FIND_ORDER];
    const seen = {
        built: [] as string[],
        loads: [] as Array<string | undefined>,
        probes: [] as Array<{ token: string; target: string; tenant: string | undefined }>,
        runs: [] as Array<{ token: string; target: string; tenant: string | undefined }>,
        creates: [] as Array<{ token: string; target: string }>,
        workflowCalls: [] as string[],
    };

    const connectorFor = (token: string) => {
        seen.built.push(token);
        const refusal = (entity: string) => options.refusals?.[token]?.[entity];
        return {
            rest: {
                get: async (path: string) => {
                    seen.workflowCalls.push(path);
                    return { data: { disabled: false } };
                },
                post: async (path: string) => {
                    seen.workflowCalls.push(path);
                    return { data: { jobId: "job-1", dropped: false } };
                },
            },
            content: {
                listHidsRaw: async (bundle: string, entity: string) => {
                    seen.probes.push({ token, target: `${bundle}/${entity}`, tenant: currentTenant() });
                    if (refusal(entity)) throw refusal(entity);
                    return { data: [], length: 0 };
                },
                listRaw: async (bundle: string, entity: string) => {
                    seen.runs.push({ token, target: `${bundle}/${entity}`, tenant: currentTenant() });
                    if (refusal(entity)) throw refusal(entity);
                    return { data: [{ _hid: `Content__${bundle}__${entity}.1`, number: "7" }], length: 1 };
                },
                createRaw: async (bundle: string, entity: string) => {
                    seen.creates.push({ token, target: `${bundle}/${entity}` });
                    return { _hid: `Content__${bundle}__${entity}.2`, number: "7" };
                },
            },
        } as unknown as HerpConnect;
    };

    const instance = Fastify();
    registerUserMcpRoute(instance, {
        // Decides "no token" on what the real userConnector reads.
        userConnector: (source: UserTokenSource) => {
            const token = "headers" in source ? userTokenOf(source.headers) : source.userToken;
            return token ? connectorFor(token) : undefined;
        },
        loadTasks: options.loadTasks ?? (async () => {
            seen.loads.push(currentTenant());
            return tasks;
        }),
    });

    const post = (message: unknown, headers: Record<string, string> = { [APP_USER_TOKEN_HEADER]: TOKEN_A }) => instance.inject({
        method: "POST",
        url: "/api/mcp",
        headers: { "content-type": "application/json", accept: AXIOS_ACCEPT, ...headers },
        payload: JSON.stringify(message),
    });

    return { instance, post, seen };
}

function toolNames(body: { result?: { tools?: Array<{ name: string }> } }) {
    return body.result?.tools?.map((tool) => tool.name);
}

describe("POST /api/mcp", () => {

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("reads the selection under the key the AI app's client sends", () => {
        expect(SELECTED_TASKS_META).toBe("app.herp.mcp/tasks");
    });

    describe("without a token", () => {

        it("answers 401 with the JSON-RPC error and loads nothing", async () => {
            const { post, seen } = setup();

            const response = await post(toolsList(hids(FIND_CUSTOMER)), {});

            expect(response.statusCode).toBe(401);
            expect(response.json()).toEqual(NO_TOKEN_BODY);
            expect(seen.loads).toEqual([]);
            expect(seen.probes).toEqual([]);
        });

        it("does not take key headers instead", async () => {
            const { post, seen } = setup();

            const response = await post(toolsList(hids(FIND_CUSTOMER)), { "x-herp-api-key": "made-up-key", "x-herp-api-secret": "made-up-secret" });

            expect(response.statusCode).toBe(401);
            expect(seen.built).toEqual([]);
        });
    });

    describe("batches", () => {

        it("are refused first of all, with or without a token", async () => {
            const { post, seen } = setup();
            const batch = [toolsList(hids(FIND_CUSTOMER))];

            const withAndWithout: Array<Record<string, string>> = [{ [APP_USER_TOKEN_HEADER]: TOKEN_A }, {}];
            for (const headers of withAndWithout) {
                const response = await post(batch, headers);

                expect(response.statusCode).toBe(400);
                expect(response.json()).toEqual({ jsonrpc: "2.0", error: { code: -32000, message: "Batches are not supported." }, id: null });
            }
            expect(seen.built).toEqual([]);
            expect(seen.loads).toEqual([]);
        });
    });

    describe("tools/list", () => {

        it("lists what is selected and readable", async () => {
            const { post } = setup({
                tasks: [FIND_CUSTOMER, FIND_ORDER, task("other", "invoices")],
                refusals: { [TOKEN_A]: { orders: failure(403) } },
            });

            const response = await post(toolsList(hids(FIND_CUSTOMER, FIND_ORDER)));

            expect(response.statusCode).toBe(200);
            expect(toolNames(response.json())).toEqual(["findCustomer"]);
        });

        it("works with the accept header axios sends by default, and with none", async () => {
            const { post, instance } = setup();

            expect((await post(toolsList(hids(FIND_CUSTOMER)), { [APP_USER_TOKEN_HEADER]: TOKEN_A, accept: AXIOS_ACCEPT })).statusCode).toBe(200);

            const bare = await instance.inject({
                method: "POST",
                url: "/api/mcp",
                headers: { "content-type": "application/json", [APP_USER_TOKEN_HEADER]: TOKEN_A },
                payload: JSON.stringify(toolsList(hids(FIND_CUSTOMER))),
            });
            expect(bare.statusCode).toBe(200);
        });

        it("does not probe what is not selected", async () => {
            const { post, seen } = setup();

            await post(toolsList(hids(FIND_CUSTOMER)));

            expect(seen.probes.map((probe) => probe.target)).toEqual(["crm/customers"]);
        });

        it("ignores what in a selection is no string", async () => {
            const { post, seen } = setup();

            const response = await post(toolsList({ [SELECTED_TASKS_META]: [FIND_CUSTOMER._hid, 7, null] }));

            expect(toolNames(response.json())).toEqual(["findCustomer"]);
            expect(seen.probes).toHaveLength(1);
        });

        it.each([
            ["no _meta", undefined],
            ["a selection that is no list", { [SELECTED_TASKS_META]: FIND_CUSTOMER._hid }],
            ["an empty selection", { [SELECTED_TASKS_META]: [] }],
        ])("with %s registers no tool and probes nothing: method not found", async (_case, meta) => {
            const { post, seen } = setup();

            const response = await post(toolsList(meta));

            expect(response.statusCode).toBe(200);
            expect(response.json().error.code).toBe(-32601);
            expect(seen.probes).toEqual([]);
        });

        it("answers an empty list when everything selected is hidden", async () => {
            const { post } = setup({ refusals: { [TOKEN_A]: { customers: failure(403), orders: failure(403) } } });

            const response = await post(toolsList(hids(FIND_CUSTOMER, FIND_ORDER)));

            expect(response.statusCode).toBe(200);
            expect(response.json().result.tools).toEqual([]);
        });

        it("keeps each user's list apart", async () => {
            const { post, seen } = setup({ refusals: { [TOKEN_A]: { orders: failure(403) }, [TOKEN_B]: { customers: failure(403, undefined, TOKEN_B) } } });
            const selection = toolsList(hids(FIND_CUSTOMER, FIND_ORDER));

            const first = await post(selection, { [APP_USER_TOKEN_HEADER]: TOKEN_A });
            const second = await post(selection, { [APP_USER_TOKEN_HEADER]: TOKEN_B });

            expect(toolNames(first.json())).toEqual(["findCustomer"]);
            expect(toolNames(second.json())).toEqual(["findOrder"]);
            expect(seen.built).toEqual([TOKEN_A, TOKEN_B]);
            expect(new Set(seen.probes.filter((probe) => probe.token === TOKEN_A).map((probe) => probe.target))).toEqual(new Set(["crm/customers", "crm/orders"]));
        });

        it("answers 401 with the reason when the core refuses the token at a probe", async () => {
            const { post } = setup({ refusals: { [TOKEN_A]: { customers: failure(403, { reason: "delegated-not-an-app" }) } } });

            const response = await post(toolsList(hids(FIND_CUSTOMER)));

            expect(response.statusCode).toBe(401);
            expect(response.json()).toEqual({
                jsonrpc: "2.0",
                error: { code: -32000, message: "herp refused the user token: delegated-not-an-app." },
                id: null,
            });
        });

        it("answers 401 naming the app's signature when the core refuses it at a probe", async () => {
            const { post } = setup({ refusals: { [TOKEN_A]: { customers: failure(401, { reason: "jwt must be provided" }) } } });

            const response = await post(toolsList(hids(FIND_CUSTOMER)));

            expect(response.statusCode).toBe(401);
            expect(response.json()).toEqual({
                jsonrpc: "2.0",
                error: { code: -32000, message: "herp refused the MCP Server app's signature: jwt must be provided." },
                id: null,
            });
        });
    });

    describe("other methods", () => {

        it("answers initialize with no task and no probe", async () => {
            const { post, seen } = setup();

            const response = await post(INITIALIZE);

            expect(response.statusCode).toBe(200);
            expect(response.json().result.serverInfo).toEqual({ name: "herp", version: "1.0.0" });
            expect(seen.probes).toEqual([]);
        });

        it("answers a notification with an empty 202 and no probe", async () => {
            const { post, seen } = setup();

            const response = await post({ jsonrpc: "2.0", method: "notifications/initialized" });

            expect(response.statusCode).toBe(202);
            expect(response.body).toBe("");
            expect(seen.probes).toEqual([]);
        });

        it("answers a malformed message with the transport's 400", async () => {
            const { post } = setup();

            const response = await post({ nonsense: true });

            expect(response.statusCode).toBe(400);
            expect(response.json().error.code).toBe(-32700);
        });

        it("refuses GET and DELETE: this server is stateless", async () => {
            const { instance } = setup();

            for (const method of ["GET", "DELETE"] as const) {
                const response = await instance.inject({ method, url: "/api/mcp", headers: { [APP_USER_TOKEN_HEADER]: TOKEN_A } });

                expect(response.statusCode).toBe(405);
                expect(response.headers.allow).toBe("POST");
            }
        });
    });

    describe("tools/call", () => {

        it("runs a selected task on the user's connector without a probe", async () => {
            const { post, seen } = setup();

            const response = await post(toolsCall("findCustomer", hids(FIND_CUSTOMER)));

            expect(response.statusCode).toBe(200);
            expect(response.json().result.isError).toBeUndefined();
            expect(JSON.parse(response.json().result.content[0].text).results).toEqual([{ _hid: "Content__crm__customers.1", number: "7" }]);
            expect(seen.runs).toEqual([{ token: TOKEN_A, target: "crm/customers", tenant: undefined }]);
            expect(seen.probes).toEqual([]);
        });

        it("leaves a run to the user's rights: a 403 comes back as isError", async () => {
            const { post, seen } = setup({ refusals: { [TOKEN_A]: { customers: failure(403) } } });

            const response = await post(toolsCall("findCustomer", hids(FIND_CUSTOMER)));

            expect(response.statusCode).toBe(200);
            expect(response.json().result).toEqual({
                content: [{ type: "text", text: "Error: herp answered HTTP 403." }],
                isError: true,
            });
            expect(seen.probes).toEqual([]);
        });

        it("answers a tool that is not selected as unknown, without running it", async () => {
            const { post, seen } = setup();

            const response = await post(toolsCall("findOrder", hids(FIND_CUSTOMER)));

            expect(response.json().result).toEqual({
                content: [{ type: "text", text: expect.stringContaining("Tool findOrder not found") }],
                isError: true,
            });
            expect(seen.runs).toEqual([]);
        });

        it("runs nothing without a selection: no tool is registered", async () => {
            const { post, seen } = setup();

            const response = await post(toolsCall("findCustomer"));

            expect(response.json().error.code).toBe(-32601);
            expect(seen.runs).toEqual([]);
        });
    });

    describe("a task of a write kind", () => {

        it("is not offered, also when it is selected and readable", async () => {
            const { post, seen } = setup({ tasks: [FIND_CUSTOMER, ADD_CUSTOMER] });

            const response = await post(toolsList(hids(FIND_CUSTOMER, ADD_CUSTOMER)));

            expect(response.statusCode).toBe(200);
            expect(toolNames(response.json())).toEqual(["findCustomer"]);
            expect(seen.probes).toHaveLength(1);
        });

        it("is not run: the tool is unknown here", async () => {
            const { post, seen } = setup({ tasks: [FIND_CUSTOMER, ADD_CUSTOMER] });

            const response = await post(toolsCall("addCustomer", hids(FIND_CUSTOMER, ADD_CUSTOMER)));

            expect(response.json().result).toEqual({
                content: [{ type: "text", text: expect.stringContaining("Tool addCustomer not found") }],
                isError: true,
            });
            expect(seen.creates).toEqual([]);
        });

        it("is not offered, probed or started when it starts a workflow", async () => {
            const { post, seen } = setup({ tasks: [FIND_CUSTOMER, START_ORDER] });

            const list = await post(toolsList(hids(FIND_CUSTOMER, START_ORDER)));
            const call = await post(toolsCall("startOrder", hids(FIND_CUSTOMER, START_ORDER)));

            expect(toolNames(list.json())).toEqual(["findCustomer"]);
            expect(call.json().result).toEqual({
                content: [{ type: "text", text: expect.stringContaining("Tool startOrder not found") }],
                isError: true,
            });
            expect(seen.workflowCalls).toEqual([]);
        });
    });

    describe("tenant", () => {

        it("reaches the tasks, the probes and the tool's run", async () => {
            const { post, seen } = setup();
            const headers = { [APP_USER_TOKEN_HEADER]: TOKEN_A, [TENANT_HEADER]: TENANT };

            await post(toolsList(hids(FIND_CUSTOMER)), headers);
            await post(toolsCall("findCustomer", hids(FIND_CUSTOMER)), headers);

            expect(seen.loads).toEqual([TENANT, TENANT]);
            expect(seen.probes.map((probe) => probe.tenant)).toEqual([TENANT]);
            expect(seen.runs.map((run) => run.tenant)).toEqual([TENANT]);
        });

        it("is nothing without the header", async () => {
            const { post, seen } = setup();

            await post(toolsList(hids(FIND_CUSTOMER)));
            await post(toolsCall("findCustomer", hids(FIND_CUSTOMER)));

            expect(seen.loads).toEqual([undefined, undefined]);
            expect(seen.probes.map((probe) => probe.tenant)).toEqual([undefined]);
            expect(seen.runs.map((run) => run.tenant)).toEqual([undefined]);
        });
    });

    describe("a name in both the own and the default tenant", () => {
        const SHARED = task("find", "orders", { _hid: "Content__mcp__aiTask.shared", description: "The default tenant's." });
        const OWN = task("find", "customers", { _hid: "Content__mcp__aiTask.own", description: "The tenant's own." });

        /** A task as stored: its targets are hids. */
        const stored = (task: IAiTask): IAiTaskRecord => ({ ...task, targetBundle: `Bundle.${task.targetBundle}`, targetEntity: `Entity.${task.targetEntity}` });
        /** A task as the populated read returns it: its targets are the Bundle and Entity records. */
        const populated = (task: IAiTask): IAiTaskRecord => ({
            ...task,
            targetBundle: { _hid: `Bundle.${task.targetBundle}`, name: task.targetBundle },
            targetEntity: { _hid: `Entity.${task.targetEntity}`, name: task.targetEntity, bundle: `Bundle.${task.targetBundle}` },
        });

        function inTenant() {
            const source: ITaskSource = {
                listRaw: async <T extends IValues>(_bundle: string, _entity: string, _params?: unknown, options?: { tenant?: string | null }) => {
                    const data = (options?.tenant === null ? [SHARED] : [OWN]).map(stored);
                    return { data: data as unknown as T[], length: 1 };
                },
                getRaw: async <T extends IValues>(id: string) => populated([SHARED, OWN].find((candidate) => candidate._hid === id) ?? OWN) as unknown as T,
            };
            const registry = createTaskRegistry(source);
            const { post, seen } = setup({ loadTasks: () => registry.loadEnabled() });
            const headers = { [APP_USER_TOKEN_HEADER]: TOKEN_A, [TENANT_HEADER]: TENANT };
            return { seen, send: (message: unknown) => post(message, headers) };
        }

        it("lists and runs the selected default tenant's task, not the own one", async () => {
            const { send, seen } = inTenant();

            const listed = await send(toolsList(hids(SHARED)));
            await send(toolsCall("find", hids(SHARED)));

            expect(listed.json().result.tools.map((tool: { description: string }) => tool.description))
                .toEqual([expect.stringContaining("The default tenant's.")]);
            expect(seen.probes.map((probe) => probe.target)).toEqual(["crm/orders"]);
            expect(seen.runs.map((run) => run.target)).toEqual(["crm/orders"]);
        });

        it("gives the own task the name when both are selected", async () => {
            const { send, seen } = inTenant();

            const listed = await send(toolsList(hids(SHARED, OWN)));
            await send(toolsCall("find", hids(SHARED, OWN)));

            expect(listed.json().result.tools.map((tool: { description: string }) => tool.description))
                .toEqual([expect.stringContaining("The tenant's own.")]);
            expect(seen.runs.map((run) => run.target)).toEqual(["crm/customers"]);
        });
    });

    describe("a failure", () => {

        it("answers 500 and logs the message only, never the token an axios error carries", async () => {
            const error = jest.spyOn(console, "error").mockImplementation(() => undefined);
            const { post } = setup({ loadTasks: async () => { throw failure(500); } });

            const response = await post(toolsList(hids(FIND_CUSTOMER)));

            expect(response.statusCode).toBe(500);
            expect(response.json()).toEqual({ jsonrpc: "2.0", error: { code: -32000, message: "Internal server error" }, id: null });
            expect(error).toHaveBeenCalledWith("MCP request failed:", "Request failed with status code 500");
            expect(JSON.stringify(error.mock.calls)).not.toContain(TOKEN_A);
        });
    });
});

describe("POST /api/mcp, a caller that goes away", () => {

    /** The route on a real port, with a connector whose list read waits until its signal fires. */
    async function listening() {
        const signals: Array<AbortSignal | undefined> = [];
        let onReached: () => void = () => undefined;
        const reached = new Promise<void>((resolve) => { onReached = resolve; });
        const connector = {
            content: {
                listRaw: async (_bundle: string, _entity: string, _params: unknown, options?: { signal?: AbortSignal }) => {
                    signals.push(options?.signal);
                    onReached();
                    return new Promise<never>((_resolve, reject) => {
                        options?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
                    });
                },
            },
        } as unknown as HerpConnect;
        // A handler that never ends must not hold the close of the spec's server.
        const instance = Fastify({ forceCloseConnections: true });
        registerUserMcpRoute(instance, { userConnector: () => connector, loadTasks: async () => [FIND_CUSTOMER] });
        await instance.listen({ port: 0, host: "127.0.0.1" });
        const address = instance.server.address();
        const port = typeof address === "object" && address ? address.port : 0;
        return { instance, port, signals, reached };
    }

    it("aborts the core call of the running tool", async () => {
        const { instance, port, signals, reached } = await listening();
        const caller = new AbortController();
        try {
            const calling = fetch(`http://127.0.0.1:${port}/api/mcp`, {
                method: "POST",
                headers: { "content-type": "application/json", accept: AXIOS_ACCEPT, [APP_USER_TOKEN_HEADER]: TOKEN_A },
                body: JSON.stringify(toolsCall("findCustomer", hids(FIND_CUSTOMER))),
                signal: caller.signal,
            }).catch(() => undefined);
            await reached;
            expect(signals[0]?.aborted).toBe(false);
            caller.abort();
            await calling;

            await until(() => signals[0]?.aborted === true);
            expect(signals).toHaveLength(1);
        } finally {
            await instance.close();
        }
    });
});

describe("POST /api/mcp, a caller that left before the route ran", () => {

    it("runs no tool and answers 499 when the caller went away while the app was still busy with the request", async () => {
        const signals: Array<AbortSignal | undefined> = [];
        const loads: string[] = [];
        const sent: number[] = [];
        let onBusy: () => void = () => undefined;
        const busy = new Promise<void>((resolve) => { onBusy = resolve; });
        const connector = {
            content: {
                listRaw: async (_bundle: string, _entity: string, _params: unknown, options?: { signal?: AbortSignal }) => {
                    signals.push(options?.signal);
                    return new Promise<never>((_resolve, reject) => {
                        options?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
                    });
                },
            },
        } as unknown as HerpConnect;
        const instance = Fastify({ forceCloseConnections: true });
        // The app's own work before the route (its hooks): the caller goes away meanwhile, and the
        // response closes before the route can listen for it.
        instance.addHook("preHandler", async (_request, reply) => {
            const gone = new Promise<void>((resolve) => reply.raw.once("close", () => resolve()));
            onBusy();
            await gone;
        });
        instance.addHook("onSend", async (_request, reply, payload) => {
            sent.push(reply.statusCode);
            return payload;
        });
        registerUserMcpRoute(instance, {
            userConnector: () => connector,
            loadTasks: async () => {
                loads.push("tasks");
                return [FIND_CUSTOMER];
            },
        });
        await instance.listen({ port: 0, host: "127.0.0.1" });
        const address = instance.server.address();
        const port = typeof address === "object" && address ? address.port : 0;
        const caller = new AbortController();
        try {
            const calling = fetch(`http://127.0.0.1:${port}/api/mcp`, {
                method: "POST",
                headers: { "content-type": "application/json", accept: AXIOS_ACCEPT, [APP_USER_TOKEN_HEADER]: TOKEN_A },
                body: JSON.stringify(toolsCall("findCustomer", hids(FIND_CUSTOMER))),
                signal: caller.signal,
            }).catch(() => undefined);
            await busy;
            caller.abort();
            await calling;

            // Either the route answered, or a tool started that nobody waits for any more.
            await until(() => sent.length > 0 || signals.length > 0);
            expect(signals.length).toBe(0);
            expect(loads).toEqual([]);
            expect(sent).toEqual([499]);
        } finally {
            await instance.close();
        }
    });
});

async function until(condition: () => boolean): Promise<void> {
    for (let tries = 0; tries < 200; tries++) {
        if (condition()) return;
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error("condition never met");
}
