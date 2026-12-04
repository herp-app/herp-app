import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type HerpConnect from "herp-connect";
import type { IAiTask, IAiWorkflowTask } from "./taskRegistry.js";
import { CallerRefused, visibleTaskHids } from "./taskVisibility.js";

/**
 * @file Specs of the read probe: what each outcome means for a task, that a target which is no
 * machine name, or none at all, is never probed, and that a failed call's error object (which holds
 * the user token) never reaches the log or the refusal. A workflow task is probed with the trigger
 * info of its manual trigger, once per workflow and trigger key; its trigger key is encoded so that
 * the path survives the URL of the call unchanged (an apostrophe too). A refusal names what the core
 * refused: the user token or the app's signature for a user connector, the api key for a key caller.
 */

const TOKEN = "user-token-from-the-core";

function task(name: string, targetEntity: string): IAiTask {
    return { _hid: `Content__mcp__aiTask.${name}`, name, kind: { search: {} }, targetBundle: "crm", targetEntity };
}

const WORKFLOW = "Workflow.6afc2255e6b81e0732593deb";
const OTHER_WORKFLOW = "Workflow.6afc2256603548326a7f44a5";

function workflowTask(name: string, workflow = WORKFLOW, trigger?: string): IAiWorkflowTask {
    return { _hid: `Content__mcp__aiTask.${name}`, name, kind: { workflow: {} }, start: { workflow, ...(trigger ? { trigger } : {}), inputFields: [] } };
}

/** Fails like axios: its config holds the headers of the call, so it must never be logged whole. */
function failure(status?: number, data?: unknown) {
    return Object.assign(new Error(status ? `Request failed with status code ${status}` : "connect ECONNREFUSED"), {
        config: { headers: { "x-herp-user-token": TOKEN } },
        ...(status ? { response: { status, data } } : {}),
    });
}

function connector(outcomes: Record<string, unknown> = {}) {
    const probes: Array<{ target: string; params: unknown }> = [];
    const infos: Array<{ path: string; params: unknown; options: unknown }> = [];
    const fake = {
        rest: {
            get: async (path: string, params?: unknown, options?: unknown) => {
                infos.push({ path, params, options });
                const outcome = outcomes[path];
                if (outcome instanceof Error) throw outcome;
                return { data: outcome ?? { disabled: false } };
            },
        },
        content: {
            listHidsRaw: async (bundle: string, entity: string, params: unknown) => {
                probes.push({ target: `${bundle}/${entity}`, params });
                if (outcomes[entity]) throw outcomes[entity];
                return { data: [], length: 0 };
            },
        },
    } as unknown as HerpConnect;
    return { fake, probes, infos };
}

describe("visibleTaskHids", () => {
    let warn: ReturnType<typeof jest.spyOn>;

    beforeEach(() => {
        warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    });

    afterEach(() => {
        warn.mockRestore();
    });

    it("keeps a task whose probe answers, with one row asked for", async () => {
        const { fake, probes } = connector();

        await expect(visibleTaskHids([task("find", "customers")], fake)).resolves.toEqual(new Set(["Content__mcp__aiTask.find"]));

        expect(probes).toEqual([{ target: "crm/customers", params: { limit: 1 } }]);
        expect(warn).not.toHaveBeenCalled();
    });

    it("hides a task on a plain 403 without a word", async () => {
        const { fake } = connector({ customers: failure(403, { reason: "missing-permission" }), orders: failure(403) });

        await expect(visibleTaskHids([task("find", "customers"), task("list", "orders")], fake)).resolves.toEqual(new Set());

        expect(warn).not.toHaveBeenCalled();
    });

    it.each([
        ["a 500", failure(500), "HTTP 500"],
        ["a 404", failure(404), "HTTP 404"],
        ["no response", failure(), "no response"],
    ])("hides a task on %s and warns with its name and target, not the token", async (_case, outcome, said) => {
        const { fake } = connector({ customers: outcome });

        await expect(visibleTaskHids([task("find", "customers"), task("list", "orders")], fake))
            .resolves.toEqual(new Set(["Content__mcp__aiTask.list"]));

        expect(warn).toHaveBeenCalledTimes(1);
        const logged = JSON.stringify(warn.mock.calls);
        expect(logged).toContain('\\"find\\"');
        expect(logged).toContain("crm/customers");
        expect(logged).toContain(said);
        expect(logged).not.toContain(TOKEN);
    });

    it("lets tasks on one entity share a probe", async () => {
        const { fake, probes } = connector();
        const tasks = [task("a", "customers"), task("b", "customers"), task("c", "orders")];

        await expect(visibleTaskHids(tasks, fake)).resolves.toEqual(new Set(tasks.map((entry) => entry._hid)));

        expect(probes.map((probe) => probe.target)).toEqual(["crm/customers", "crm/orders"]);
    });

    it("gives tasks sharing a refused probe the same verdict", async () => {
        const { fake, probes } = connector({ customers: failure(403) });

        await expect(visibleTaskHids([task("a", "customers"), task("b", "customers")], fake)).resolves.toEqual(new Set());

        expect(probes).toHaveLength(1);
    });

    it("probes nothing when it is given nothing", async () => {
        const { fake, probes } = connector();

        await expect(visibleTaskHids([], fake)).resolves.toEqual(new Set());

        expect(probes).toEqual([]);
    });

    it.each([
        ["a delegated 403", failure(403, { reason: "delegated-not-an-app" }), "herp refused the user token: delegated-not-an-app."],
        ["a delegated 401", failure(401, { reason: "delegated-expired" }), "herp refused the user token: delegated-expired."],
        ["a 401 with another reason", failure(401, { reason: "jwt must be provided" }), "herp refused the MCP Server app's signature: jwt must be provided."],
        ["a 401 without a reason", failure(401), "herp refused the MCP Server app's signature: HTTP 401."],
    ])("fails the list on %s: a refused token or signature is not a user without rights", async (_case, outcome, message) => {
        const { fake } = connector({ customers: outcome });

        const refused = await visibleTaskHids([task("find", "customers"), task("list", "orders")], fake).catch((error: unknown) => error);

        expect(refused).toBeInstanceOf(CallerRefused);
        expect((refused as Error).message).toBe(message);
        expect((refused as Error).cause).toBeUndefined();
        expect(Object.getOwnPropertyNames(refused).sort()).toEqual(["message", "stack"]);
    });

    it.each([
        ["a 401 with a reason", failure(401, { reason: "unknown-api-key" }), "herp refused the api key: unknown-api-key."],
        ["a 401 without a reason", failure(401), "herp refused the api key: HTTP 401."],
    ])("names the api key for a key caller on %s", async (_case, outcome, message) => {
        const { fake } = connector({ customers: outcome });

        const refused = await visibleTaskHids([task("find", "customers")], fake, "key").catch((error: unknown) => error);

        expect(refused).toBeInstanceOf(CallerRefused);
        expect((refused as Error).message).toBe(message);
        expect((refused as Error).cause).toBeUndefined();
        expect(Object.getOwnPropertyNames(refused).sort()).toEqual(["message", "stack"]);
    });

    it("hides a task for a key caller on a plain 403, a delegated reason included: a key carries no user token", async () => {
        const { fake } = connector({ customers: failure(403, { reason: "delegated-not-an-app" }), orders: failure(403) });

        await expect(visibleTaskHids([task("find", "customers"), task("list", "orders")], fake, "key")).resolves.toEqual(new Set());

        expect(warn).not.toHaveBeenCalled();
    });

    it.each([
        ["a trailing space in the entity", "crm", "customers "],
        ["an umlaut in the entity", "crm", "kündigungen"],
        ["a slash in the bundle", "crm/x", "customers"],
    ])("hides a task with %s unprobed, and keeps the others", async (_case, targetBundle, targetEntity) => {
        // What the core answers to such a probe: the path is signed raw but sent encoded.
        const { fake, probes } = connector({ [targetEntity]: failure(401, { reason: "jwt must be provided" }) });
        const typo: IAiTask = { ...task("typo", targetEntity), targetBundle };

        await expect(visibleTaskHids([typo, task("list", "orders")], fake)).resolves.toEqual(new Set(["Content__mcp__aiTask.list"]));

        expect(probes.map((probe) => probe.target)).toEqual(["crm/orders"]);
        expect(warn).toHaveBeenCalledWith(`aiTask "typo": hidden, its target ${targetBundle}/${targetEntity} is no machine name`);
    });

    it("hides a task without a target unprobed, which a pattern test of `undefined` would pass", async () => {
        const { fake, probes } = connector();
        const missing = { ...task("missing", "customers"), targetBundle: undefined } as unknown as IAiTask;

        await expect(visibleTaskHids([missing, task("list", "orders")], fake)).resolves.toEqual(new Set(["Content__mcp__aiTask.list"]));

        expect(probes.map((probe) => probe.target)).toEqual(["crm/orders"]);
    });

    describe("a workflow task", () => {
        const INFO = `/workflows/${WORKFLOW}/trigger-info?source=manual`;

        it("is kept when the trigger info of its manual trigger answers, asked uncached", async () => {
            const { fake, probes, infos } = connector();

            await expect(visibleTaskHids([workflowTask("start")], fake)).resolves.toEqual(new Set(["Content__mcp__aiTask.start"]));

            expect(infos).toEqual([{ path: INFO, params: undefined, options: { cache: false } }]);
            expect(probes).toEqual([]);
            expect(warn).not.toHaveBeenCalled();
        });

        it("asks with the trigger key encoded inside the path, which is signed as it is sent", async () => {
            const { fake, infos } = connector();

            await visibleTaskHids([workflowTask("start", WORKFLOW, "from mcp&source=menu/ü")], fake);

            expect(infos.map((info) => info.path)).toEqual([`${INFO}&trigger=from%20mcp%26source%3Dmenu%2F%C3%BC`]);
        });

        it.each([
            ["today's", "today%27s"],
            ["it's (new)! *~", "it%27s%20(new)!%20*~"],
        ])("encodes the trigger key %j as the URL of the call does, so the signed path is the sent one", async (trigger, encoded) => {
            const { fake, infos } = connector();

            await visibleTaskHids([workflowTask("start", WORKFLOW, trigger)], fake);

            const [path] = infos.map((info) => info.path);
            expect(path).toBe(`${INFO}&trigger=${encoded}`);
            // The http client sends the path through a URL, and the core signs what arrives.
            const sent = new URL(`http://herp.invalid/api${path}`);
            expect(`${sent.pathname}${sent.search}`).toBe(`/api${path}`);
            expect(sent.searchParams.get("trigger")).toBe(trigger);
        });

        it("is hidden without a word on a 403 and when the workflow is disabled", async () => {
            const { fake } = connector({
                [INFO]: failure(403, { reason: "missing-permission" }),
                [`/workflows/${OTHER_WORKFLOW}/trigger-info?source=manual`]: { disabled: true },
            });

            await expect(visibleTaskHids([workflowTask("a"), workflowTask("b", OTHER_WORKFLOW), task("list", "orders")], fake))
                .resolves.toEqual(new Set(["Content__mcp__aiTask.list"]));

            expect(warn).not.toHaveBeenCalled();
        });

        it.each([
            ["a 404", failure(404), "HTTP 404"],
            ["a 400", failure(400), "HTTP 400"],
            ["no response", failure(), "no response"],
        ])("is hidden on %s and warns with its name and workflow, not the token", async (_case, outcome, said) => {
            const { fake } = connector({ [INFO]: outcome });

            await expect(visibleTaskHids([workflowTask("start"), task("list", "orders")], fake))
                .resolves.toEqual(new Set(["Content__mcp__aiTask.list"]));

            expect(warn).toHaveBeenCalledTimes(1);
            const logged = JSON.stringify(warn.mock.calls);
            expect(logged).toContain('\\"start\\"');
            expect(logged).toContain(WORKFLOW);
            expect(logged).toContain(said);
            expect(logged).not.toContain(TOKEN);
        });

        it("shares a probe per workflow and trigger key", async () => {
            const { fake, infos } = connector();
            const tasks = [
                workflowTask("a"), workflowTask("b"), workflowTask("c", WORKFLOW, "second"),
                workflowTask("d", WORKFLOW, "second"), workflowTask("e", OTHER_WORKFLOW),
            ];

            await expect(visibleTaskHids(tasks, fake)).resolves.toEqual(new Set(tasks.map((entry) => entry._hid)));

            expect(infos.map((info) => info.path)).toEqual([
                INFO,
                `${INFO}&trigger=second`,
                `/workflows/${OTHER_WORKFLOW}/trigger-info?source=manual`,
            ]);
        });

        it.each([
            ["a delegated 403", failure(403, { reason: "delegated-not-an-app" }), "herp refused the user token: delegated-not-an-app."],
            ["a 401", failure(401), "herp refused the MCP Server app's signature: HTTP 401."],
        ])("fails the list on %s", async (_case, outcome, message) => {
            const { fake } = connector({ [INFO]: outcome });

            const refused = await visibleTaskHids([workflowTask("start")], fake).catch((error: unknown) => error);

            expect(refused).toBeInstanceOf(CallerRefused);
            expect((refused as Error).message).toBe(message);
        });

        it("names the api key for a key caller on a 401", async () => {
            const { fake } = connector({ [INFO]: failure(401, { reason: "unknown-api-key" }) });

            const refused = await visibleTaskHids([workflowTask("start")], fake, "key").catch((error: unknown) => error);

            expect(refused).toBeInstanceOf(CallerRefused);
            expect((refused as Error).message).toBe("herp refused the api key: unknown-api-key.");
        });

        it("is hidden unprobed when its workflow hid would leave the path", async () => {
            const { fake, infos } = connector();

            await expect(visibleTaskHids([workflowTask("odd", "Workflow.x/../y")], fake)).resolves.toEqual(new Set());

            expect(infos).toEqual([]);
            expect(warn).toHaveBeenCalledWith('aiTask "odd": hidden, its workflow Workflow.x/../y is no Workflow hid');
        });
    });
});
