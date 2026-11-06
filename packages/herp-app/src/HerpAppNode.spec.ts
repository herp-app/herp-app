import { describe, expect, it } from "@jest/globals";
import type { IApp, IAppInstallationData, IAppNodeRequest } from "herp-types";
import type HerpConnect from "herp-connect";
import HerpAppInstance from "./HerpAppInstance.js";
import { currentTenant } from "herp-connect";

/**
 * @file Specs of the SDK's node API against the engine protocol:
 * fastify.inject plays the workflow engine (IAppNodeRequest bodies, the
 * caller, tenant and user-token headers), the fake connector records the
 * signed resume POST of an async completion.
 */
describe("HerpAppNode", () => {

    function createInstance() {
        const posts: Array<{ path: string; body: unknown }> = [];
        const connector = {
            rest: {
                post: async (path: string, body: unknown) => {
                    posts.push({ path, body });
                    return { data: {}, status: 200 };
                },
            },
        } as unknown as HerpConnect;
        const config: IApp = {
            _hid: "App.657b2407a7c3fb2008e1c2aa",
            type: "app",
            bundle: "spec",
            name: "calculator",
            label: "Calculator",
            host: "http://localhost",
            port: 4999,
            version: "1.0.0",
        } as unknown as IApp;
        const instance = new HerpAppInstance(connector, config, {} as IAppInstallationData);
        return { instance, posts };
    }

    function engineRequest(overrides: Partial<IAppNodeRequest> = {}): IAppNodeRequest {
        return {
            jobId: "job-1",
            nodeId: "n7",
            idempotencyKey: "job-1:n7:1",
            config: { factor: 2 },
            inputs: { amount: 21 },
            callback: { jobId: "job-1", token: "resume-token" },
            ...overrides,
        };
    }

    it("answers a sync execution with 200 + outputs", async () => {
        const { instance } = createInstance();
        const node = instance.node<{ amount: number }, { total: number }, { factor: number }>({
            name: "calculate",
            label: "Calculate",
            icon: "calculate",
        });
        node.onExecute(async ({ config, inputs }) => ({ outputs: { total: inputs.amount * config.factor } }));

        const response = await instance.fastify.inject({
            method: "POST",
            url: "/nodes/calculate",
            payload: engineRequest(),
        });
        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ outputs: { total: 42 } });
    });

    it("hands the handler the user the core forwards, and nothing when it forwards none", async () => {
        const { instance } = createInstance();
        const callers: Array<string | undefined> = [];
        const node = instance.node<{ amount: number }, { seen: number }>({ name: "author", label: "Author", icon: "person" });
        node.onExecute(async ({ caller }) => { callers.push(caller); return { outputs: { seen: callers.length } }; });

        await instance.fastify.inject({ method: "POST", url: "/nodes/author", payload: engineRequest(), headers: { "x-herp-caller": "Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa" } });
        await instance.fastify.inject({ method: "POST", url: "/nodes/author", payload: engineRequest() });
        expect(callers).toEqual(["Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa", undefined]);
    });

    it("hands the handler the user token the core forwards for an app acting as the user, and nothing without one", async () => {
        const { instance } = createInstance();
        const tokens: Array<string | undefined> = [];
        const node = instance.node<{ amount: number }, { seen: number }>({ name: "acting", label: "Acting", icon: "person" });
        node.onExecute(async ({ userToken }) => { tokens.push(userToken); return { outputs: { seen: tokens.length } }; });

        await instance.fastify.inject({ method: "POST", url: "/nodes/acting", payload: engineRequest(), headers: { "x-herp-user-token": "header.payload.signature" } });
        await instance.fastify.inject({ method: "POST", url: "/nodes/acting", payload: engineRequest() });
        expect(tokens).toEqual(["header.payload.signature", undefined]);
    });

    it("runs the handler in the job's tenant, so every herp call inside goes there", async () => {
        const { instance } = createInstance();
        const seen: Array<{ request?: string; scope?: string }> = [];
        const node = instance.node<Record<string, unknown>, { ok: boolean }>({ name: "tenanted", label: "Tenanted", icon: "domain" });
        node.onExecute(async ({ tenant }) => {
            // Across an await, as a herp-connect call inside the handler would be.
            await Promise.resolve();
            seen.push({ request: tenant, scope: currentTenant() });
            return { outputs: { ok: true } };
        });

        await instance.fastify.inject({ method: "POST", url: "/nodes/tenanted", payload: engineRequest(), headers: { "x-tenant": "Content__system__tenants.bbbbbbbbbbbbbbbbbbbbbbbb" } });
        await instance.fastify.inject({ method: "POST", url: "/nodes/tenanted", payload: engineRequest() });

        expect(seen).toEqual([
            { request: "Content__system__tenants.bbbbbbbbbbbbbbbbbbbbbbbb", scope: "Content__system__tenants.bbbbbbbbbbbbbbbbbbbbbbbb" },
            { request: undefined, scope: undefined },
        ]);
        expect(currentTenant()).toBeUndefined();
    });

    it("answers an async execution with 202 and completes via the resume callback", async () => {
        const { instance, posts } = createInstance();
        const node = instance.node<{ amount: number }, { total: number }>({ name: "slow" });
        let captured: IAppNodeRequest["callback"] | undefined;
        node.onExecute(async (request) => {
            captured = request.callback;
            return node.acceptAsync();
        });

        const response = await instance.fastify.inject({
            method: "POST",
            url: "/nodes/slow",
            payload: engineRequest(),
        });
        expect(response.statusCode).toBe(202);
        expect(response.json()).toEqual({ async: true });

        await node.complete(captured!, { total: 7 });
        expect(posts).toEqual([{
            path: "/workflows/jobs/job-1/resume",
            body: { token: "resume-token", payload: { total: 7 } },
        }]);
    });

    it("fails the execution (500) when no handler is wired or the handler throws", async () => {
        const { instance } = createInstance();
        // Routes must exist before the first inject — fastify freezes
        // routing once the instance handles a request.
        instance.node({ name: "unwired" });
        const failing = instance.node({ name: "failing" });
        failing.onExecute(async () => { throw new Error("boom"); });

        const unwired = await instance.fastify.inject({ method: "POST", url: "/nodes/unwired", payload: engineRequest() });
        expect(unwired.statusCode).toBe(500);
        const failed = await instance.fastify.inject({ method: "POST", url: "/nodes/failing", payload: engineRequest() });
        expect(failed.statusCode).toBe(500);
    });

    it("collects node endpoints into the registration payload (path derived from name)", () => {
        const { instance } = createInstance();
        const node = instance.node({
            name: "calculate",
            label: "Calculate price",
            description: "Multiplies amount by factor",
            icon: "calculate",
            timeout: 15000,
            inputs: { amount: { _hid: "Field__number.657b2407a7c3fb2008e1c2bb", type: "field", fieldType: "number", name: "amount", label: "Amount", bundle: "Bundle.1" } },
        });
        expect(node.endpoint).toEqual({
            path: "/nodes/calculate",
            label: "Calculate price",
            description: "Multiplies amount by factor",
            icon: "calculate",
            timeout: 15000,
            inputs: { amount: { _hid: "Field__number.657b2407a7c3fb2008e1c2bb", type: "field", fieldType: "number", name: "amount", label: "Amount", bundle: "Bundle.1" } },
        });
        // Explicit path override wins.
        expect(instance.node({ name: "x", path: "/custom" }).endpoint.path).toBe("/custom");
    });
});
