import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import type { IListResponse, IValues } from "herp-types";
import { currentTenant } from "herp-connect";
import { registerGatewayRoutes } from "./routes.js";
import type { IGatewayHost, IUserConnector } from "./routes.js";
import type { IEndpoint } from "./endpointRegistry.js";

/**
 * @file The gateway's routes as the core's proxy reaches them: `/api/<path>` runs an endpoint as the
 * calling user, after the caller check; `/api/openapi.json` documents what the caller may call
 * under the prefix the core names; the docs page and its document live on the ui side. Refusals of
 * the core keep their status, other failures become 502, and a missing user token is a 401.
 * Both documents end with the file routes of herp, which stay on the root of the host.
 */

/** The file routes of herp that every document lists after the endpoints. */
const FILE_PATHS = ["/api/assets", "/api/assets/{hid}/blob"];

const PAULA = "Content__system__users.6af3210e12a5b8a0c3e1f060";
const SHOP = "Content__system__roles.6af3210e12a5b8a0c3e1f061";
const ORDER = "Content__shop__order.6af3210e12a5b8a0c3e1f062";

const orders: IEndpoint = {
    _hid: "Content__gateway__endpoint.6af3210e12a5b8a0c3e1f063",
    path: "orders",
    label: "Orders",
    allowedRoles: [SHOP],
    allowedUsers: [],
    mode: { kind: "data", bundle: "shop", entity: "order", operations: ["list", "get", "create"], outputFields: ["number"], inputFields: ["number"], filterFields: ["number"], resultLimit: 10 },
};
const hidden: IEndpoint = { ...orders, _hid: "Content__gateway__endpoint.6af3210e12a5b8a0c3e1f064", path: "internal", label: "Internal", allowedRoles: [] };
const checkout: IEndpoint = {
    _hid: "Content__gateway__endpoint.6af3210e12a5b8a0c3e1f065",
    path: "checkout",
    label: "Checkout",
    allowedRoles: [],
    allowedUsers: [PAULA],
    mode: { kind: "action", workflow: "Workflow.6af3210e12a5b8a0c3e1f066", inputFields: [] },
};

interface ICoreFailure {
    response: { status: number; data: { message?: string } };
}

function coreFailure(status: number, message: string): ICoreFailure {
    return { response: { status, data: { message } } };
}

describe("gateway routes", () => {
    let app: FastifyInstance;
    let roles: string[];
    let tenants: Array<string | undefined>;
    let failure: ICoreFailure | Error | undefined;
    let tokenGranted: boolean;

    const connector: IUserConnector = {
        rest: {
            get: async <T>(path: string): Promise<{ data: T }> => {
                if (path !== "/users/info") throw new Error(`unexpected ${path}`);
                return { data: { user: { _hid: PAULA, roles } } as T };
            },
            post: async <T>(): Promise<{ data: T }> => ({ data: { jobId: "job-7", dropped: false } as T }),
        },
        content: {
            listRaw: async <T extends IValues>(): Promise<IListResponse<T>> => {
                tenants.push(currentTenant());
                if (failure) throw failure;
                return { data: [{ _hid: ORDER, number: "A-1", notes: "x" } as unknown as T], length: 1 };
            },
            listHidsRaw: async (): Promise<IListResponse<string>> => ({ data: [ORDER], length: 1 }),
            getRaw: async <T extends IValues>(): Promise<T> => ({ _hid: ORDER, number: "A-1" } as unknown as T),
            createRaw: async <T extends IValues>(_bundle: string, _entity: string, content: Omit<T, "_hid">): Promise<T> => ({ _hid: ORDER, ...content } as unknown as T),
            updateRaw: async <T extends IValues>(): Promise<T> => ({ _hid: ORDER } as T),
        },
    };

    const host: IGatewayHost = {
        userConnector: () => (tokenGranted ? connector : undefined),
        loadEndpoints: async () => [orders, hidden, checkout],
        version: "1.0.0",
    };

    beforeAll(async () => {
        app = Fastify();
        registerGatewayRoutes(app, host);
        await app.ready();
    });

    afterAll(async () => {
        await app.close();
    });

    beforeEach(() => {
        roles = [SHOP];
        tenants = [];
        failure = undefined;
        tokenGranted = true;
    });

    const asPaula = { "x-herp-caller": PAULA };

    it("lists through a data endpoint as the caller, in the request's tenant", async () => {
        const response = await app.inject({ method: "GET", url: "/api/orders?number=A-1", headers: { ...asPaula, "x-tenant": "north" } });
        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ data: [{ _hid: ORDER, number: "A-1" }], length: 1 });
        expect(tenants).toEqual(["north"]);
    });

    it("creates with 201 and starts an action with 202", async () => {
        const created = await app.inject({ method: "POST", url: "/api/orders", headers: asPaula, payload: { number: "A-2" } });
        expect(created.statusCode).toBe(201);
        expect(created.json()).toEqual({ _hid: ORDER, number: "A-2" });
        const started = await app.inject({ method: "POST", url: "/api/checkout", headers: asPaula, payload: {} });
        expect(started.statusCode).toBe(202);
        expect(started.json()).toEqual({ jobId: "job-7" });
    });

    it("answers 404 for an unknown endpoint and 405 for an operation the endpoint does not allow", async () => {
        expect((await app.inject({ method: "GET", url: "/api/nothing", headers: asPaula })).statusCode).toBe(404);
        const update = await app.inject({ method: "PATCH", url: `/api/orders/${ORDER}`, headers: asPaula, payload: { number: "x" } });
        expect(update.statusCode).toBe(405);
        expect((await app.inject({ method: "GET", url: "/api/checkout", headers: asPaula })).statusCode).toBe(405);
    });

    it("refuses a caller the endpoint does not allow with 403, and a request without a user token with 401", async () => {
        roles = [];
        expect((await app.inject({ method: "GET", url: "/api/orders", headers: asPaula })).statusCode).toBe(403);
        expect((await app.inject({ method: "GET", url: "/api/orders", headers: {} })).statusCode).toBe(401);
        tokenGranted = false;
        const response = await app.inject({ method: "GET", url: "/api/orders", headers: asPaula });
        expect(response.statusCode).toBe(401);
        expect(response.json().message).toContain("act as the user");
    });

    it("keeps the status of a refusal of the core, and answers 502 for anything else", async () => {
        failure = coreFailure(403, "You may not read shop/order.");
        const refused = await app.inject({ method: "GET", url: "/api/orders", headers: asPaula });
        expect(refused.statusCode).toBe(403);
        expect(refused.json()).toEqual({ message: "You may not read shop/order." });
        failure = new Error("socket hang up");
        const broken = await app.inject({ method: "GET", url: "/api/orders", headers: asPaula });
        expect(broken.statusCode).toBe(502);
        expect(broken.json().message).not.toContain("socket");
    });

    it("documents only what the caller may call, under the prefix the core names", async () => {
        const response = await app.inject({ method: "GET", url: "/api/openapi.json", headers: { ...asPaula, "x-forwarded-prefix": "/shop" } });
        expect(response.statusCode).toBe(200);
        const document = response.json();
        expect(document.servers).toEqual([{ url: "/shop" }]);
        expect(Object.keys(document.paths)).toEqual(["/orders", "/orders/{hid}", "/checkout", ...FILE_PATHS]);
        // The file routes of herp are not under the prefix: they keep the root of the host.
        expect(document.paths["/api/assets"].servers).toEqual([expect.objectContaining({ url: "/" })]);
    });

    it("serves the docs page and the document of every endpoint on the ui side, pointing at the api", async () => {
        const page = await app.inject({ method: "GET", url: "/docs" });
        expect(page.statusCode).toBe(200);
        expect(page.headers["content-type"]).toContain("text/html");
        expect(page.body).toContain("docs/assets/swagger-ui-bundle.js");
        const document = (await app.inject({ method: "GET", url: "/openapi.json", headers: { "x-forwarded-prefix": "/apps/gateway-herp-app/ui" } })).json();
        expect(document.servers).toEqual([{ url: "/apps/gateway-herp-app/api" }]);
        expect(Object.keys(document.paths)).toEqual(["/orders", "/orders/{hid}", "/internal", "/internal/{hid}", "/checkout", ...FILE_PATHS]);
        expect(document.paths["/api/assets/{hid}/blob"].servers).toEqual([expect.objectContaining({ url: "/" })]);
        const script = await app.inject({ method: "GET", url: "/docs/assets/swagger-ui-bundle.js" });
        expect(script.statusCode).toBe(200);
        expect(script.headers["content-type"]).toContain("javascript");
        expect((await app.inject({ method: "GET", url: "/docs/assets/..%2Fpackage.json" })).statusCode).toBe(404);
    });
});
