import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { runInTenant } from "herp-connect";
import { tenantOf } from "herp-types/utils";
import { mayCall, readCaller } from "./access.js";
import type { ICallerSource } from "./access.js";
import { runAction } from "./actionRunner.js";
import type { IActionSource } from "./actionRunner.js";
import { createRecord, getRecord, listRecords, updateRecord } from "./dataRunner.js";
import type { IDataSource, QueryValues } from "./dataRunner.js";
import { registerDocsPage } from "./docsPage.js";
import type { DataOperation, IEndpoint } from "./endpointRegistry.js";
import { GatewayError } from "./gatewayError.js";
import { buildOpenApi } from "./openapi.js";

/**
 * @file The gateway's routes on the core-facing listener, reached only through the core's proxy.
 * The api side, `/api/...` (the core's `/apps/<app>/api/...`, and through herp Cloud
 * `/<prefix>/...`): every request runs as the calling user, with the user token the core forwards,
 * after the endpoint's caller check. `/api/openapi.json` documents the endpoints the caller may
 * call, with the server the core names in `x-forwarded-prefix`. The ui side (`/apps/<app>/ui/...`,
 * a logged-in user in herp): the docs page and the document of every enabled endpoint. A refusal
 * of the core keeps its status and message; anything else is a 502 without details.
 */

/** What the routes need of a user connector (herp-connect's, mockable in specs). */
export interface IUserConnector extends ICallerSource, IActionSource {
    rest: ICallerSource["rest"] & IActionSource["rest"];
    content: IDataSource;
}

export interface IGatewayHost {
    /** A connector acting as the user the core forwarded a token for, or nothing without one. */
    userConnector(request: FastifyRequest): IUserConnector | undefined;
    loadEndpoints(): Promise<IEndpoint[]>;
    /** The gateway's version, for the docs. */
    version: string;
}

const NO_USER_TOKEN = "No user token: grant the API Gateway app to act as the user in its install or update review.";

/** A refusal of the core out of a failed call: its status and message, never the request it made. */
function coreRefusal(error: unknown): { status: number; message: string } | undefined {
    const response = (error as { response?: { status?: unknown; data?: unknown } } | null | undefined)?.response;
    const status = typeof response?.status === "number" ? response.status : undefined;
    if (status === undefined || status < 400 || status >= 500) return undefined;
    const data = response?.data as { message?: unknown; error?: unknown } | undefined;
    const message = typeof data?.message === "string" ? data.message : typeof data?.error === "string" ? data.error : `herp refused the request (HTTP ${status}).`;
    return { status, message };
}

function send(reply: FastifyReply, error: unknown): FastifyReply {
    if (error instanceof GatewayError) {
        return reply.status(error.status).send({ message: error.message });
    }
    const refusal = coreRefusal(error);
    if (refusal) {
        return reply.status(refusal.status).send({ message: refusal.message });
    }
    console.error("Gateway request failed:", error instanceof Error ? error.message : String(error));
    return reply.status(502).send({ message: "The request failed inside herp." });
}

/** The server of the api side as the core names it; the ui side's prefix points at the api side. */
function serverUrlOf(request: FastifyRequest, fallback: string): string {
    const value = request.headers["x-forwarded-prefix"];
    const prefix = typeof value === "string" && value.startsWith("/") ? value.replace(/\/+$/, "") : undefined;
    if (prefix === undefined) return fallback;
    return prefix.replace(/\/ui$/, "/api");
}

/** Runs `work` as the caller, in the request's tenant: refuses without a user token, a caller, or the caller's right on the endpoint. */
async function asCaller<T>(request: FastifyRequest, host: IGatewayHost, work: (connector: IUserConnector, endpoints: IEndpoint[], allowed: (endpoint: IEndpoint) => boolean) => Promise<T>): Promise<T> {
    const connector = host.userConnector(request);
    if (!connector) throw new GatewayError(401, NO_USER_TOKEN);
    return runInTenant(tenantOf(request.headers), async () => {
        const caller = await readCaller(request.headers, connector);
        if (!caller) throw new GatewayError(401, "No authenticated user.");
        const endpoints = await host.loadEndpoints();
        return work(connector, endpoints, (endpoint) => mayCall(endpoint, caller));
    });
}

/** The endpoint at `path` the caller may call, or a 404 or 403. */
function endpointAt(endpoints: IEndpoint[], path: string, allowed: (endpoint: IEndpoint) => boolean): IEndpoint {
    const endpoint = endpoints.find((candidate) => candidate.path === path);
    if (!endpoint) throw new GatewayError(404, "No such endpoint.");
    if (!allowed(endpoint)) throw new GatewayError(403, "This api key's user may not call this endpoint.");
    return endpoint;
}

function assertOperation(endpoint: IEndpoint, operation: DataOperation): asserts endpoint is IEndpoint & { mode: { kind: "data" } } {
    if (endpoint.mode.kind !== "data" || !endpoint.mode.operations.includes(operation)) {
        throw new GatewayError(405, "This endpoint does not take this method.");
    }
}

export function registerGatewayRoutes(instance: FastifyInstance, host: IGatewayHost): void {
    type PathParams = { Params: { path: string } };
    type RecordParams = { Params: { path: string; hid: string } };

    instance.get("/api/openapi.json", async (request, reply) => {
        try {
            const document = await asCaller(request, host, async (_connector, endpoints, allowed) =>
                buildOpenApi(endpoints.filter(allowed), { serverUrl: serverUrlOf(request, "/api"), version: host.version }));
            return reply.send(document);
        } catch (error) {
            return send(reply, error);
        }
    });

    instance.get<PathParams>("/api/:path", async (request, reply) => {
        try {
            const result = await asCaller(request, host, async (connector, endpoints, allowed) => {
                const endpoint = endpointAt(endpoints, request.params.path, allowed);
                assertOperation(endpoint, "list");
                return listRecords(connector.content, endpoint.mode, request.query as QueryValues);
            });
            return reply.send(result);
        } catch (error) {
            return send(reply, error);
        }
    });

    instance.get<RecordParams>("/api/:path/:hid", async (request, reply) => {
        try {
            const result = await asCaller(request, host, async (connector, endpoints, allowed) => {
                const endpoint = endpointAt(endpoints, request.params.path, allowed);
                assertOperation(endpoint, "get");
                return getRecord(connector.content, endpoint.mode, request.params.hid);
            });
            return reply.send(result);
        } catch (error) {
            return send(reply, error);
        }
    });

    instance.post<PathParams>("/api/:path", async (request, reply) => {
        try {
            const answer = await asCaller(request, host, async (connector, endpoints, allowed) => {
                const endpoint = endpointAt(endpoints, request.params.path, allowed);
                if (endpoint.mode.kind === "action") {
                    return { status: 202, body: await runAction(connector, endpoint.mode, request.body) };
                }
                assertOperation(endpoint, "create");
                return { status: 201, body: await createRecord(connector.content, endpoint.mode, request.body) };
            });
            return reply.status(answer.status).send(answer.body);
        } catch (error) {
            return send(reply, error);
        }
    });

    instance.patch<RecordParams>("/api/:path/:hid", async (request, reply) => {
        try {
            const result = await asCaller(request, host, async (connector, endpoints, allowed) => {
                const endpoint = endpointAt(endpoints, request.params.path, allowed);
                assertOperation(endpoint, "update");
                return updateRecord(connector.content, endpoint.mode, request.params.hid, request.body);
            });
            return reply.send(result);
        } catch (error) {
            return send(reply, error);
        }
    });

    // The ui side: a logged-in user in herp, whom the core's menu and persona already chose.
    instance.get("/openapi.json", async (request, reply) => {
        try {
            const endpoints = await runInTenant(tenantOf(request.headers), () => host.loadEndpoints());
            return reply.send(buildOpenApi(endpoints, { serverUrl: serverUrlOf(request, "/api"), version: host.version }));
        } catch (error) {
            return send(reply, error);
        }
    });

    registerDocsPage(instance);
}
