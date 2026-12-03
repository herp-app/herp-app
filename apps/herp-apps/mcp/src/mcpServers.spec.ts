import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import type HerpConnect from "herp-connect";
import { buildUserServer, CREATE_PARAMETER_TYPES } from "./mcpServers.js";
import type { IAiContentTask, IAiTask, IAiTaskKindBlock, IAiWorkflowTask, IWorkflowStart } from "./taskRegistry.js";

/**
 * @file Specs of the user server through a real MCP client: one tool per usable task with the inputs
 * its kind block chose, a task without a kind, what `visible` hides, a shared or inherited name, a
 * null list filter, a failing tool, and whose connector a tool runs on. Also the text of a tool
 * error (the core's reason from the response body, never the failed call itself), the read-only
 * hints, and the parameters of a create tool per field type (the exported list of types names
 * exactly the ones that give a parameter); the system fields herp sets itself give none. A workflow tool takes one parameter per
 * input key, starts the workflow and answers the job id; a dropped start is a tool error. A create
 * or workflow call with a key the tool does not take is refused and writes nothing, and a workflow
 * tool without input keys runs with and without `arguments`. A call the caller gives up aborts the
 * core call in flight, for every kind.
 */

function task(name: string, overrides: Partial<IAiContentTask> = {}): IAiContentTask {
    return { _hid: `Content__mcp__aiTask.${name}`, name, kind: { search: {} }, targetBundle: "crm", targetEntity: "customers", ...overrides };
}

const CUSTOMER = { _hid: "Content__crm__customers.1", customerNumber: "7", city: "Ulm" };

/** Fails like axios: the config holds the key and signature of the call, the response the core's answer. */
function coreFailure(status: number, data?: unknown) {
    return Object.assign(new Error(`Request failed with status code ${status}`), {
        config: { headers: { "x-herp-api-key": "made-up-key", "x-herp-signature": "made-up-signature" } },
        response: { status, data },
    });
}

const INVOICE_FIELDS = {
    title: "string", amount: "number", paid: "boolean", dueDate: "date", deliveryDay: "dateOnly", customer: "reference", state: "enumeration",
    positions: "multiple", address: "document", tags: "referenceMultiple", constructor: "string",
};

const WORKFLOW = "Workflow.6afc2255e6b81e0732593deb";

/** A workflow task as the registry makes it: no target, its start checked. */
function workflowTask(name: string, start: Partial<IWorkflowStart> = {}): IAiWorkflowTask {
    return { _hid: `Content__mcp__aiTask.${name}`, name, kind: { workflow: {} }, start: { workflow: WORKFLOW, inputFields: [], ...start } };
}

function connector(failure?: Error, triggered: unknown = { jobId: "job-1", dropped: false }) {
    const calls: Array<{ path: string; body: unknown }> = [];
    const creates: Array<{ bundle: string; entity: string; values: unknown }> = [];
    const fake = {
        rest: {
            post: async (path: string, body: unknown) => {
                calls.push({ path, body });
                if (failure) throw failure;
                if (path.startsWith("/workflows/")) return { data: triggered };
                return { data: { hits: [], total: 0 } };
            },
        },
        content: {
            listRaw: async () => ({ data: [CUSTOMER], length: 1 }),
            createRaw: async (bundle: string, entity: string, values: unknown) => {
                creates.push({ bundle, entity, values });
                if (failure) throw failure;
                return { _hid: "Content__crm__invoices.9", title: "Rent" };
            },
        },
    } as unknown as HerpConnect;
    return { fake, calls, creates };
}

async function connect(server: McpServer) {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "spec", version: "1.0.0" });
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
    return client;
}

async function listed(tasks: IAiTask[], visible?: ReadonlySet<string>) {
    const client = await connect(buildUserServer(tasks, connector().fake, visible));
    return (await client.listTools()).tools;
}

describe("buildUserServer", () => {
    let warn: ReturnType<typeof jest.spyOn>;

    beforeEach(() => {
        warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    });

    afterEach(() => {
        warn.mockRestore();
    });

    it("offers one tool per task, with the inputs of its kind", async () => {
        const tools = await listed([
            task("search", { label: "Search", description: "Finds things." }),
            task("list", { kind: { list: { filterFields: ["number", "name"] } } }),
            task("get", { kind: { get: "hid" } }),
        ]);

        expect(tools.map((tool) => tool.name)).toEqual(["search", "list", "get"]);
        expect(tools[0]).toMatchObject({ title: "Search", description: "Finds things." });
        expect(Object.keys(tools[0].inputSchema.properties ?? {})).toEqual(["query"]);
        expect(tools[1].description).toBe("list Provide at least one of: number, name.");
        expect(Object.keys(tools[1].inputSchema.properties ?? {})).toEqual(["number", "name"]);
        expect(Object.keys(tools[2].inputSchema.properties ?? {})).toEqual(["hid"]);
    });

    it("skips a list without filter fields and warns", async () => {
        const tools = await listed([task("usable"), task("broken", { kind: { list: {} } })]);

        expect(tools.map((tool) => tool.name)).toEqual(["usable"]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('"broken"'));
    });

    it("skips a task whose block holds no single kind it knows, and warns", async () => {
        const unknownChoice: Record<string, unknown> = { remove: {} };
        const tools = await listed([
            task("usable"),
            task("unchosen", { kind: { _hid: "Field_block_a_search.1" } }),
            task("twice", { kind: { search: {}, get: "hid" } }),
            task("unknown", { kind: unknownChoice as IAiTaskKindBlock }),
        ]);

        expect(tools.map((tool) => tool.name)).toEqual(["usable"]);
        expect(warn).toHaveBeenCalledTimes(3);
        expect(warn).toHaveBeenCalledWith('aiTask "unchosen": no kind chosen (search, list, get, create or workflow) — skipped');
    });

    it("runs a search with the limit of its search alternative", async () => {
        const { fake, calls } = connector();
        const client = await connect(buildUserServer([task("find", { kind: { search: { resultLimit: 7 } } })], fake));

        await client.callTool({ name: "find", arguments: { query: "acme" } });

        expect(calls).toEqual([{ path: "/content/search", body: { q: "acme", types: ["crm/customers"], limit: 7 } }]);
    });

    it("answers a tool list with method-not-found when no task is registered", async () => {
        const client = await connect(buildUserServer([], connector().fake));

        const refused = await client.listTools().catch((error: unknown) => error);

        expect(refused).toBeInstanceOf(McpError);
        expect((refused as McpError).code).toBe(ErrorCode.MethodNotFound);
    });

    it("hides what `visible` leaves out, and lists everything without it", async () => {
        const tasks = [task("seen"), task("hidden")];

        expect((await listed(tasks)).map((tool) => tool.name)).toEqual(["seen", "hidden"]);
        expect((await listed(tasks, new Set([tasks[0]._hid]))).map((tool) => tool.name)).toEqual(["seen"]);
    });

    it("still answers a tool list when everything is hidden", async () => {
        await expect(listed([task("hidden")], new Set())).resolves.toEqual([]);
    });

    it("keeps the first task of a name, so a duplicate can never throw", async () => {
        const first = task("find", { _hid: "Content__mcp__aiTask.first", description: "The first." });
        const second = task("find", { _hid: "Content__mcp__aiTask.second", description: "The second." });

        const tools = await listed([first, second]);

        expect(tools.map((tool) => tool.description)).toEqual(["The first."]);
    });

    it("hides the name with its first task: the second one never takes over", async () => {
        const first = task("find", { _hid: "Content__mcp__aiTask.first" });
        const second = task("find", { _hid: "Content__mcp__aiTask.second" });

        await expect(listed([first, second], new Set([second._hid]))).resolves.toEqual([]);
    });

    it("lets a task keep a name only an unusable task held before it", async () => {
        const broken = task("find", { _hid: "Content__mcp__aiTask.broken", kind: { list: {} } });
        const usable = task("find", { _hid: "Content__mcp__aiTask.usable", description: "Usable." });

        const tools = await listed([broken, usable]);

        expect(tools.map((tool) => tool.description)).toEqual(["Usable."]);
    });

    it("skips a task named after an inherited key, so it cannot throw the others away", async () => {
        const tools = await listed([task("constructor"), task("usable")]);

        expect(tools.map((tool) => tool.name)).toEqual(["usable"]);
        expect(warn).toHaveBeenCalledWith('aiTask "constructor": that name cannot be a tool name, skipped');
    });

    describe("a list filter that is null", () => {
        const findCustomer = task("findCustomer", { kind: { list: { filterFields: ["customerNumber", "city"] } } });

        it("is allowed by the advertised schema, which still asks for no filter in particular", async () => {
            const [tool] = await listed([findCustomer]);

            expect(tool.inputSchema.required).toBeUndefined();
            expect(tool.inputSchema.properties?.city).toMatchObject({ anyOf: [{ type: ["string", "number", "boolean"] }, { type: "null" }] });
        });

        it("counts as left out", async () => {
            const client = await connect(buildUserServer([findCustomer], connector().fake));

            const answer = await client.callTool({ name: "findCustomer", arguments: { customerNumber: "7", city: null } });

            expect(answer.isError).toBeUndefined();
            expect(answer.content).toEqual([{ type: "text", text: JSON.stringify({ count: 1, total: 1, results: [CUSTOMER] }, null, 2) }]);
        });

        it("answers the missing filter when every filter is null", async () => {
            const client = await connect(buildUserServer([findCustomer], connector().fake));

            await expect(client.callTool({ name: "findCustomer", arguments: { customerNumber: null, city: null } })).resolves.toEqual({
                content: [{ type: "text", text: "Error: Provide at least one filter: customerNumber, city" }],
                isError: true,
            });
        });
    });

    it("runs a tool on the connector it was given", async () => {
        const { fake, calls } = connector();
        const client = await connect(buildUserServer([task("find")], fake));

        const answer = await client.callTool({ name: "find", arguments: { query: "acme" } });

        expect(answer.isError).toBeUndefined();
        expect(calls).toEqual([{ path: "/content/search", body: { q: "acme", types: ["crm/customers"], limit: 3 } }]);
    });

    it("answers a failing tool with isError instead of failing the exchange", async () => {
        const { fake } = connector(new Error("Request failed with status code 403"));
        const client = await connect(buildUserServer([task("find")], fake));

        await expect(client.callTool({ name: "find", arguments: { query: "acme" } })).resolves.toEqual({
            content: [{ type: "text", text: "Error: Request failed with status code 403" }],
            isError: true,
        });
    });

    describe("a tool error", () => {

        async function failingWith(failure: Error) {
            const client = await connect(buildUserServer([task("find")], connector(failure).fake));
            return client.callTool({ name: "find", arguments: { query: "acme" } });
        }

        it("gives the core's validation text of a 400", async () => {
            const answer = await failingWith(coreFailure(400, {
                name: "ValidationError", message: "Value is required for field [title] in schema invoices", errorText: "Value is required", path: ["title"],
            }));

            expect(answer).toEqual({
                content: [{ type: "text", text: "Error: herp answered HTTP 400: Value is required for field [title] in schema invoices" }],
                isError: true,
            });
        });

        it("adds the error text and the path a message does not hold", async () => {
            const answer = await failingWith(coreFailure(400, { message: "Invalid value", errorText: "Must be a number", path: ["positions", 0, "qty"] }));

            expect(answer.content).toEqual([{ type: "text", text: "Error: herp answered HTTP 400: Invalid value — Must be a number (path: positions.0.qty)" }]);
        });

        it("gives the message and the reason of a 403", async () => {
            const answer = await failingWith(coreFailure(403, { message: "No create permission on Content__crm__invoices", reason: "delegated-scope" }));

            expect(answer.content).toEqual([{ type: "text", text: "Error: herp answered HTTP 403: No create permission on Content__crm__invoices (reason: delegated-scope)" }]);
        });

        it("names the status alone when the body holds no text", async () => {
            expect((await failingWith(coreFailure(403))).content).toEqual([{ type: "text", text: "Error: herp answered HTTP 403." }]);
            expect((await failingWith(coreFailure(502, "<html>Bad gateway</html>"))).content).toEqual([{ type: "text", text: "Error: herp answered HTTP 502." }]);
            expect((await failingWith(coreFailure(400, { message: { nested: true }, path: { no: "path" } }))).content)
                .toEqual([{ type: "text", text: "Error: herp answered HTTP 400." }]);
        });

        it("never holds the key, the signature or the config of the failed call", async () => {
            const answer = await failingWith(coreFailure(400, { message: "Value is required", config: { secret: "made-up-secret" } }));

            const text = JSON.stringify(answer);
            expect(text).not.toContain("made-up");
            expect(text).not.toContain("x-herp");
            expect(text).not.toContain("config");
        });
    });

    describe("annotations", () => {

        it("mark a workflow as a write, with no word on what it destroys", async () => {
            const [tool] = await listed([workflowTask("start")]);

            expect(tool.annotations).toEqual({ readOnlyHint: false });
        });

        it("mark search, list and get as read-only, and create as a write that destroys nothing", async () => {
            const tools = await listed([
                task("search"),
                task("list", { kind: { list: { filterFields: ["number"] } } }),
                task("get", { kind: { get: "hid" } }),
                task("create", { kind: { create: { inputFields: ["title"] } }, targetFields: INVOICE_FIELDS }),
            ]);

            expect(tools.map((tool) => tool.annotations)).toEqual([
                { readOnlyHint: true },
                { readOnlyHint: true },
                { readOnlyHint: true },
                { readOnlyHint: false, destructiveHint: false },
            ]);
        });
    });

    describe("a workflow task", () => {
        it("takes one optional text, number or yes/no parameter per input key", async () => {
            const [tool] = await listed([workflowTask("startOrder", { inputFields: ["orderNumber", "urgent"] })]);

            expect(tool.name).toBe("startOrder");
            expect(tool.description).toBe("startOrder");
            expect(tool.inputSchema.required).toBeUndefined();
            expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual(["orderNumber", "urgent"]);
            expect(tool.inputSchema.properties).toMatchObject({
                orderNumber: { anyOf: [{ type: ["string", "number", "boolean"] }, { type: "null" }] },
            });
        });

        it("takes no parameters without input keys, and sends empty data", async () => {
            const { fake, calls } = connector();
            const client = await connect(buildUserServer([workflowTask("start")], fake));

            const [tool] = (await client.listTools()).tools;
            expect(tool.inputSchema.properties ?? {}).toEqual({});

            const answer = await client.callTool({ name: "start", arguments: {} });

            expect(answer.isError).toBeUndefined();
            expect(calls).toEqual([{ path: `/workflows/${WORKFLOW}/trigger`, body: { source: "manual", data: {} } }]);
            expect(answer.content).toEqual([{ type: "text", text: JSON.stringify({ jobId: "job-1" }, null, 2) }]);
        });

        it("starts without input keys also when the call leaves `arguments` out", async () => {
            const { fake, calls } = connector();
            const client = await connect(buildUserServer([workflowTask("start")], fake));

            const answer = await client.callTool({ name: "start" });

            expect(answer.isError).toBeUndefined();
            expect(calls).toEqual([{ path: `/workflows/${WORKFLOW}/trigger`, body: { source: "manual", data: {} } }]);
            expect(answer.content).toEqual([{ type: "text", text: JSON.stringify({ jobId: "job-1" }, null, 2) }]);
        });

        it("refuses a key on a tool without input keys, and starts nothing", async () => {
            const { fake, calls } = connector();
            const client = await connect(buildUserServer([workflowTask("start")], fake));

            const answer = await client.callTool({ name: "start", arguments: { zzz: 1 } });

            expect(answer.isError).toBe(true);
            expect(JSON.stringify(answer.content)).toContain("zzz");
            expect(calls).toEqual([]);
        });

        it("starts the workflow with what was set and the trigger key, null counting as left out", async () => {
            const { fake, calls } = connector();
            const client = await connect(buildUserServer([workflowTask("startOrder", { trigger: "from mcp", inputFields: ["orderNumber", "urgent", "note"] })], fake));

            await client.callTool({ name: "startOrder", arguments: { orderNumber: "A-7", urgent: false, note: null } });

            expect(calls).toEqual([{
                path: `/workflows/${WORKFLOW}/trigger`,
                body: { source: "manual", trigger: "from mcp", data: { orderNumber: "A-7", urgent: false } },
            }]);
        });

        it("refuses a key that is no input key, and starts nothing", async () => {
            const { fake, calls } = connector();
            const client = await connect(buildUserServer([workflowTask("startOrder", { inputFields: ["orderNumber"] })], fake));

            const answer = await client.callTool({ name: "startOrder", arguments: { orderNumber: "A-7", other: "x" } });

            expect(answer.isError).toBe(true);
            expect(JSON.stringify(answer.content)).toContain("other");
            expect(calls).toEqual([]);
        });

        it("says in the listed schema that it takes no other key", async () => {
            const [withKeys, without] = await listed([workflowTask("startOrder", { inputFields: ["orderNumber"] }), workflowTask("start")]);

            expect(withKeys.inputSchema.additionalProperties).toBe(false);
            expect(without.inputSchema).toMatchObject({ type: "object" });
            expect(without.inputSchema.required).toBeUndefined();
        });

        it("answers a dropped start as a tool error", async () => {
            const { fake } = connector(undefined, { dropped: true });
            const client = await connect(buildUserServer([workflowTask("start")], fake));

            await expect(client.callTool({ name: "start", arguments: {} })).resolves.toEqual({
                content: [{ type: "text", text: "Error: The workflow did not start: it is already running and takes no second start now." }],
                isError: true,
            });
        });

        it("answers the core's refusal as a readable tool error", async () => {
            const { fake } = connector(coreFailure(403, { message: "No execute permission on Workflow__crm__startOrder" }));
            const client = await connect(buildUserServer([workflowTask("start")], fake));

            await expect(client.callTool({ name: "start", arguments: {} })).resolves.toEqual({
                content: [{ type: "text", text: "Error: herp answered HTTP 403: No execute permission on Workflow__crm__startOrder" }],
                isError: true,
            });
        });

        it("is skipped with a warning when its block chose another kind", async () => {
            const odd: IAiTask = { ...workflowTask("odd"), kind: { search: {} } };

            const tools = await listed([task("usable"), odd]);

            expect(tools.map((tool) => tool.name)).toEqual(["usable"]);
            expect(warn).toHaveBeenCalledWith('aiTask "odd": no kind chosen (search, list, get, create or workflow) — skipped');
        });
    });

    describe("a create task", () => {
        const invoice = (inputFields?: string[], overrides: Partial<IAiTask> = {}) => task("addInvoice", {
            kind: { create: { inputFields } }, targetEntity: "invoices", targetFields: INVOICE_FIELDS, ...overrides,
        });

        it("takes one optional parameter per input field, typed from the field", async () => {
            const [tool] = await listed([invoice(["title", "amount", "paid", "dueDate", "deliveryDay", "customer", "state"])]);

            expect(tool.inputSchema.required).toBeUndefined();
            expect(tool.inputSchema.properties).toMatchObject({
                title: { type: ["string", "null"] },
                amount: { type: ["number", "null"] },
                paid: { type: ["boolean", "null"] },
                dueDate: { type: ["string", "null"], description: expect.stringContaining("ISO") },
                deliveryDay: { type: ["string", "null"], description: expect.stringContaining("YYYY-MM-DD") },
                customer: { type: ["string", "null"], description: expect.stringContaining("_hid") },
                state: { type: ["string", "null"] },
            });
            expect(tool.description).toBe("addInvoice Set at least one of: title, amount, paid, dueDate, deliveryDay, customer, state.");
            expect(tool.inputSchema.additionalProperties).toBe(false);
        });

        it("gives a parameter for every type of CREATE_PARAMETER_TYPES and none for a list", async () => {
            const targetFields: Record<string, string> = { ...Object.fromEntries(CREATE_PARAMETER_TYPES.map((type) => [`a_${type}`, type])), a_multiple: "multiple" };
            const [tool] = await listed([invoice(Object.keys(targetFields), { targetFields })]);

            expect([...CREATE_PARAMETER_TYPES]).toEqual(["string", "number", "boolean", "date", "dateOnly", "reference", "enumeration"]);
            expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual(CREATE_PARAMETER_TYPES.map((type) => `a_${type}`));
        });

        it("leaves out a field of another type, an unknown field and a reserved name, with a warning each", async () => {
            const [tool] = await listed([invoice(["title", "positions", "address", "tags", "missing", "constructor", "__proto__"])]);

            expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual(["title"]);
            expect(warn).toHaveBeenCalledTimes(6);
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('"positions"'));
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('"constructor"'));
        });

        it("leaves out the system fields herp sets itself, with a warning each", async () => {
            const targetFields = { ...INVOICE_FIELDS, createdBy: "reference", createdAt: "date", updatedBy: "reference", updatedAt: "date", deleted: "boolean" };
            const [tool] = await listed([invoice(["title", "createdBy", "createdAt", "updatedBy", "updatedAt", "deleted"], { targetFields })]);

            expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual(["title"]);
            expect(warn).toHaveBeenCalledTimes(5);
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('input field "createdBy" is set by herp'));
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('input field "deleted" is set by herp'));
        });

        it("makes no tool for a create task that names system fields only", async () => {
            const targetFields = { ...INVOICE_FIELDS, createdBy: "reference", deleted: "boolean" };
            const tools = await listed([task("usable"), invoice(["createdBy", "deleted"], { targetFields })]);

            expect(tools.map((tool) => tool.name)).toEqual(["usable"]);
        });

        it.each([
            ["no input field", invoice()],
            ["no usable input field", invoice(["positions", "missing"])],
            ["no field types of its target", invoice(["title"], { targetFields: undefined })],
        ])("is skipped with a warning when it has %s", async (_case, broken) => {
            const tools = await listed([task("usable"), broken]);

            expect(tools.map((tool) => tool.name)).toEqual(["usable"]);
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('aiTask "addInvoice": kind "create" needs at least one input field'));
        });

        it("creates the record with what was set, null counting as left out", async () => {
            const { fake, creates } = connector();
            const client = await connect(buildUserServer([invoice(["title", "amount", "paid"], { outputFields: ["title"] })], fake));

            const answer = await client.callTool({ name: "addInvoice", arguments: { title: "Rent", amount: null, paid: false } });

            expect(answer.isError).toBeUndefined();
            expect(creates).toEqual([{ bundle: "crm", entity: "invoices", values: { title: "Rent", paid: false } }]);
            expect(answer.content).toEqual([{ type: "text", text: JSON.stringify({ _hid: "Content__crm__invoices.9", title: "Rent" }, null, 2) }]);
        });

        it.each([
            ["a field that was left out of the parameters", { title: "Rent", positions: [{ qty: 1 }] }, "positions"],
            ["a field that is no input field", { title: "Rent", amount: 7 }, "amount"],
        ])("refuses %s, and creates nothing", async (_what, input, refusedKey) => {
            const { fake, creates } = connector();
            const client = await connect(buildUserServer([invoice(["title", "positions"])], fake));

            const answer = await client.callTool({ name: "addInvoice", arguments: input });

            expect(answer.isError).toBe(true);
            expect(JSON.stringify(answer.content)).toContain(refusedKey);
            expect(creates).toEqual([]);
        });

        it("answers the core's refusal as a readable tool error", async () => {
            const { fake } = connector(coreFailure(400, { message: "Value is required for field [state] in schema invoices" }));
            const client = await connect(buildUserServer([invoice(["title"])], fake));

            await expect(client.callTool({ name: "addInvoice", arguments: { title: "Rent" } })).resolves.toEqual({
                content: [{ type: "text", text: "Error: herp answered HTTP 400: Value is required for field [state] in schema invoices" }],
                isError: true,
            });
        });
    });
});

describe("a tool call the caller gives up", () => {

    /** A connector whose every core call waits until its signal fires; `reached` resolves at the first call. */
    function hangingConnector() {
        const signals: Array<AbortSignal | undefined> = [];
        let onReached: () => void = () => undefined;
        const reached = new Promise<void>((resolve) => { onReached = resolve; });
        const hang = (options?: { signal?: AbortSignal }) => {
            signals.push(options?.signal);
            onReached();
            return new Promise<never>((_resolve, reject) => {
                options?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
            });
        };
        const fake = {
            rest: { post: async (_path: string, _body: unknown, options?: { signal?: AbortSignal }) => hang(options) },
            content: {
                getRaw: async (_id: string, _query: unknown, options?: { signal?: AbortSignal }) => hang(options),
                listRaw: async (_bundle: string, _entity: string, _params: unknown, options?: { signal?: AbortSignal }) => hang(options),
                createRaw: async (_bundle: string, _entity: string, _values: unknown, options?: { signal?: AbortSignal }) => hang(options),
            },
        } as unknown as HerpConnect;
        return { fake, signals, reached };
    }

    it.each<[string, IAiTask, Record<string, unknown>]>([
        ["search", task("find"), { query: "acme" }],
        ["list", task("list", { kind: { list: { filterFields: ["customerNumber"] } } }), { customerNumber: "7" }],
        ["get", task("get", { kind: { get: "hid" } }), { hid: "Content__crm__customers.1" }],
        ["create", task("add", { kind: { create: { inputFields: ["title"] } }, targetFields: { title: "string" } }), { title: "Rent" }],
        ["workflow", workflowTask("start"), {}],
    ])("%s: the core call in flight is aborted", async (_kind, aiTask, input) => {
        const { fake, signals, reached } = hangingConnector();
        const client = await connect(buildUserServer([aiTask], fake));
        const caller = new AbortController();

        const calling = client.callTool({ name: aiTask.name, arguments: input }, undefined, { signal: caller.signal }).catch(() => undefined);
        await reached;
        expect(signals[0]?.aborted).toBe(false);
        caller.abort();
        await calling;

        expect(signals).toHaveLength(1);
        expect(signals[0]?.aborted).toBe(true);
    });
});
