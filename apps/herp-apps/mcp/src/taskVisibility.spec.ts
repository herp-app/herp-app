import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type HerpConnect from "herp-connect";
import type { IAiTask } from "./taskRegistry.js";
import { UserTokenRefused, visibleTaskHids } from "./taskVisibility.js";

/**
 * @file Specs of the read probe: what each outcome means for a task, that a target which is no
 * machine name, or none at all, is never probed, and that a failed call's error object (which holds
 * the user token) never reaches the log or the refusal.
 */

const TOKEN = "user-token-from-the-core";

function task(name: string, targetEntity: string): IAiTask {
    return { _hid: `Content__mcp__aiTask.${name}`, name, kind: { search: {} }, targetBundle: "crm", targetEntity };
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
    const fake = {
        content: {
            listHidsRaw: async (bundle: string, entity: string, params: unknown) => {
                probes.push({ target: `${bundle}/${entity}`, params });
                if (outcomes[entity]) throw outcomes[entity];
                return { data: [], length: 0 };
            },
        },
    } as unknown as HerpConnect;
    return { fake, probes };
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

        expect(refused).toBeInstanceOf(UserTokenRefused);
        expect((refused as Error).message).toBe(message);
        expect((refused as Error).cause).toBeUndefined();
        expect(Object.getOwnPropertyNames(refused).sort()).toEqual(["message", "stack"]);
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
});
