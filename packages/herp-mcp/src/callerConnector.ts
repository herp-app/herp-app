import type { FastifyInstance, FastifyRequest } from "fastify";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import HerpConnect from "herp-connect";
import { handleMcpRequest, jsonRpcError, rejectStatefulMethods } from "./statelessHttp.js";

/**
 * @file The caller of a public MCP endpoint: an outside client sends its api key pair in two
 * headers and the app signs with it, so every call to herp runs with the rights of the caller and
 * never with the app's. Also the POST route built on that. It answers 401 without the headers and
 * for a caller herp refused, and a user token means nothing to it.
 */

// No MCP client can compute herp's HMAC request signatures, so callers hand
// over their key pair and the app signs on their behalf.
export const API_KEY_HEADER = "x-herp-api-key";
export const API_SECRET_HEADER = "x-herp-api-secret";

/** The 401 text of a request without the two key headers. */
export const MISSING_KEY_HEADERS = `Missing ${API_KEY_HEADER} / ${API_SECRET_HEADER} headers.`;

/** Where the herp api is reached: the target of the app's own connection. */
export interface IApiTarget {
    host: string;
    port: number;
    routePrefix?: string;
}

/**
 * herp refused the caller itself: the api key, the user token or the app's signature. This is not a
 * caller without a right. Its message goes to the client as it is, so it must hold no secret.
 */
export class CallerRefused extends Error {}

/**
 * A connector to the given api target that signs with the key pair of the headers, uncached.
 * Nothing when a header is missing, empty or sent twice. A target given as a function is asked
 * only once the key pair is there, so a request without keys never reads the app's connection.
 */
export function callerConnector(
    connection: IApiTarget | (() => IApiTarget),
    headers: Record<string, string | string[] | undefined>,
): HerpConnect | undefined {
    const apiKey = headers[API_KEY_HEADER];
    const apiSecret = headers[API_SECRET_HEADER];
    if (typeof apiKey !== "string" || typeof apiSecret !== "string" || !apiKey || !apiSecret) {
        return undefined;
    }

    const { host, port, routePrefix } = typeof connection === "function" ? connection() : connection;
    return new HerpConnect({ host, port, routePrefix, apiKey, apiSecret }, { cache: { enabled: false } });
}

/**
 * Puts a stateless MCP endpoint for key header callers on `path`: POST runs one exchange on the
 * server `buildServer` gives for the caller's connector, GET and DELETE answer 405.
 *
 * `connection` is asked on every request, so it follows a changed app configuration. `buildServer`
 * runs before the reply is taken over: a `CallerRefused` it throws answers 401 with its message,
 * any other error is left to Fastify.
 */
export function registerKeyHeaderRoute(
    instance: FastifyInstance,
    path: string,
    connection: () => IApiTarget,
    buildServer: (connector: HerpConnect, request: FastifyRequest) => McpServer | Promise<McpServer>,
): void {
    instance.post(path, async (request, reply) => {
        const connector = callerConnector(connection, request.headers);
        if (!connector) {
            reply.status(401).send(jsonRpcError(MISSING_KEY_HEADERS));
            return;
        }

        let server: McpServer;
        try {
            server = await buildServer(connector, request);
        } catch (error) {
            if (!(error instanceof CallerRefused)) throw error;
            reply.status(401).send(jsonRpcError(error.message));
            return;
        }

        await handleMcpRequest(request, reply, server);
    });

    rejectStatefulMethods(instance, path);
}
