import type { FastifyInstance, FastifyReply, FastifyRequest, RawServerBase, RouteGenericInterface } from "fastify";
import type { IncomingHttpHeaders } from "node:http";
import type { ClientOptions } from "ws";
import type { RequestCredential } from "../../../system/user/UserService.js";
import * as Configs from '../../../serverconfig/index.js';
import User from "../../../system/user/User.js";
import AppService from "../../../system/apps/AppService.js";
import FastifyProxy from '@fastify/http-proxy';
import { Agent, type Dispatcher } from "undici";
import SystemLogMessageService from "../../../system/systemLogMessages/SystemLogMessageService.js";
import { APP_CALLER_HEADER, APP_USER_TOKEN_HEADER, appSafeName } from "herp-types/utils";
import { mintUserToken, PROXY_USER_TOKEN_TTL_SECONDS } from "../../../system/apps/delegation/userDelegation.js";

/**
 * @file The proxy from `/apps/<app>/ui/*` and `/apps/<app>/api/*` to an installed app. It looks
 * the app up per request, keeps the user's core credentials from the app, and refuses what must
 * not reach the app through it (see proxyRefusal). The authenticated user travels as
 * x-herp-caller and, on the api kind for an app granted actAsUser, as a short-lived user token
 * minted for the routed record. A request herp Cloud routed by the app's public prefix tells the app
 * that prefix in x-forwarded-prefix. When the caller goes away before its answer is ended, the
 * proxy ends its own request to the app (see CallerBoundAgent), so the app can stop its work. This
 * holds for a request herp Cloud injects as well.
 */

// using declaration merging, add your plugin props to the appropriate fastify interfaces
declare module 'fastify' {
    interface FastifyRequest {
        User: User;
    }
}

/** The address an app is reachable at, when it has one. */
export interface AppUpstream {
    /** The app record's hid: a user token is minted for exactly the record the request is routed to. */
    hid: string;
    name: string;
    host?: string;
    port?: number | string;
    /** The task and node paths the app registered. The core calls them on the app's port, never through the proxy. */
    corePaths?: string[];
    /** The public api prefix the operator granted the app, under which herp Cloud reaches its api. */
    publicApiPrefix?: string;
}

/** Where the proxy looks an app up — the app service, or a fake in a spec. */
export type AppLookup = (safeName: string) => AppUpstream | undefined;

/** Mints the user token an app gets with a forwarded request, or nothing (see mintUserToken). */
export type UserTokenMinter = (appHid: string, user: User | undefined, notAfter: number | undefined) => string | undefined;

type AppRequest = FastifyRequest<{ Params: { app: string } }>;

/**
 * The key under which a proxied request hands its caller's signal to the agent. reply-from passes
 * the request headers on to the agent and has no other way to carry it. A symbol key never goes on
 * the wire, and the agent takes it off before undici sees the headers.
 */
const CALLER_SIGNAL = Symbol("appProxy.callerSignal");

/** The signal of each proxied request: it fires when the caller goes away. An entry goes with its request. */
type CallerSignals = WeakMap<FastifyRequest<RouteGenericInterface, RawServerBase>, AbortSignal>;

/**
 * A signal that fires when the caller of a request goes away: its connection closes before the
 * answer was ended. A normal end closes the answer too, but ended, so nothing fires. The check is
 * whether the answer was ended, not whether it was flushed: an answer of `fastify.inject` (the herp
 * Cloud tunnel) has no real socket and never counts as flushed. A caller that left while the core
 * was still busy with the request (authentication) fires it at once, and the app is never called.
 */
function callerGoneSignal(reply: FastifyReply): AbortSignal {
    const controller = new AbortController();
    const response = reply.raw;
    const onClose = () => {
        if (!response.writableEnded) {
            controller.abort();
        }
    };
    if (response.destroyed) {
        onClose();
    } else {
        response.once("close", onClose);
    }
    return controller.signal;
}

/** The headers with the caller's signal under CALLER_SIGNAL, for the agent to take off. */
function withCallerSignal(headers: IncomingHttpHeaders, signal: AbortSignal | undefined): IncomingHttpHeaders {
    return signal ? Object.assign(headers, { [CALLER_SIGNAL]: signal }) : headers;
}

/** Whether reply-from handed the headers on with a caller's signal. */
function carriesCallerSignal(headers: unknown): headers is IncomingHttpHeaders & { [CALLER_SIGNAL]: AbortSignal } {
    return typeof headers === "object" && headers !== null && CALLER_SIGNAL in headers && headers[CALLER_SIGNAL] instanceof AbortSignal;
}

/**
 * The undici agent the proxy reaches the apps with. It takes the caller's signal off the request
 * headers and gives it to undici, which closes the request to the app when the signal fires: an app
 * whose caller went away stops waiting for nobody. undici's request takes a signal, but reply-from
 * never passes one, so the agent adds it.
 */
class CallerBoundAgent extends Agent {
    request<TOpaque = null>(options: Dispatcher.RequestOptions<TOpaque>, callback: (err: Error | null, data: Dispatcher.ResponseData<TOpaque>) => void): void;
    request<TOpaque = null>(options: Dispatcher.RequestOptions<TOpaque>): Promise<Dispatcher.ResponseData<TOpaque>>;
    request<TOpaque = null>(options: Dispatcher.RequestOptions<TOpaque>, callback?: (err: Error | null, data: Dispatcher.ResponseData<TOpaque>) => void): Promise<Dispatcher.ResponseData<TOpaque>> | void {
        let bound = options;
        if (carriesCallerSignal(options.headers)) {
            const { [CALLER_SIGNAL]: signal, ...headers } = options.headers;
            bound = { ...options, headers, signal };
        }
        return callback ? super.request(bound, callback) : super.request(bound);
    }
}

/**
 * A failed upstream request answers with reply-from's own status (502/503/504)
 * and a log line that names the app, the path and the error code — reply-from's
 * default hands the bare error to the error handler, which logs it without any
 * of that. A request the proxy ended because its caller went away is no failure
 * of the app: nothing is logged, and nobody is left to answer.
 */
function proxyErrorHandler(lookup: AppLookup, callerSignals: CallerSignals) {
    return (reply: FastifyReply, { error }: { error: Error }) => {
        if (callerSignals.get(reply.request)?.aborted) {
            return;
        }
        const failure = error as Error & { code?: string; statusCode?: number };
        const status = failure.statusCode ?? 502;
        const safeName = (reply.request as AppRequest).params.app;
        const app = lookup(safeName);
        const appName = app?.name ?? safeName;
        const upstream = app ? upstreamOf(app) : "unknown";
        SystemLogMessageService.getInstance().log({
            message: `App proxy to "${appName}" (${upstream}) failed for ${reply.request.method} ${reply.request.url}: ${failure.code ?? failure.name}${failure.message ? ` — ${failure.message}` : ""}`,
            variant: status >= 500 ? "error" : "warning",
            source: "server",
            category: "administration",
            readableOnUi: false,
            details: failure.stack,
        });
        reply.status(status).send({ message: `App "${appName}" is not reachable (${failure.code ?? status}).` });
    };
}

/** The cookies that carry a user's login. The core sets them on `/`, so the browser sends them to every app route too. */
const CORE_CREDENTIAL_COOKIES = new Set(["x-refreshToken", "x-accessToken"]);

/**
 * The request headers without the user's core credentials: the login cookies, a bearer token
 * (the app-bound token of the widget client), an app's signature (`Signature …`, so app A's key
 * never reaches app B), and whatever a client sent under x-herp-caller or x-herp-user-token.
 * Forwarded, they would let an app act as the user on the core api — with the refresh cookie for
 * as long as the login lasts. An app learns who calls from APP_CALLER_HEADER instead, and a granted
 * app gets the user's token from the proxy alone. Its own cookies and other authorization schemes
 * (Basic, which an app checks itself) pass.
 */
export function withoutCoreCredentials(headers: IncomingHttpHeaders): IncomingHttpHeaders {
    const { cookie, authorization, [APP_CALLER_HEADER]: _caller, [APP_USER_TOKEN_HEADER]: _userToken, ...rest } = headers;
    const kept: IncomingHttpHeaders = { ...rest };
    if (authorization && !/^(Bearer|Signature)\s/i.test(authorization)) {
        kept.authorization = authorization;
    }
    const cookies = (cookie ?? "")
        .split(";")
        .map((entry) => entry.trim())
        .filter((entry) => entry !== "" && !CORE_CREDENTIAL_COOKIES.has(entry.split("=")[0].trim()));
    if (cookies.length > 0) {
        kept.cookie = cookies.join("; ");
    }
    return kept;
}

function upstreamOf(app: AppUpstream): string {
    return `http://${app.host}:${app.port}`;
}

/**
 * What the app SDK serves the core on an app's port: the installation handover (it takes and
 * hands out the app's credentials), parked files, node calls and the app's own api. These routes
 * do not authenticate, because only the core's network reaches the port.
 */
const SDK_CORE_PATHS = ["/api", "/install", "/files", "/nodes"];

/**
 * The path the app receives, the way it reads it: dot segments resolved (as the upstream URL
 * resolves them), percent escapes decoded once (as the app's router does), repeated slashes
 * collapsed. Undefined when it cannot be read, so the caller refuses it.
 */
function upstreamPath(rest: string): string | undefined {
    try {
        // Appended to an origin, as the upstream URL is: a leading `//` stays a path.
        const decoded = decodeURIComponent(new URL(`http://app${rest}`).pathname);
        // Resolved again: an escaped slash or dot reads as one once decoded.
        return new URL(`http://app${decoded.replace(/\/{2,}/g, "/")}`).pathname.replace(/\/{2,}/g, "/").toLowerCase();
    } catch {
        return undefined;
    }
}

function isUnder(path: string, prefix: string): boolean {
    const base = prefix.toLowerCase().replace(/\/+$/, "");
    return path === base || path.startsWith(`${base}/`);
}

/**
 * Why a request must not pass the proxy, or undefined when it may.
 *
 * The ui kind serves an app's pages and widget bundles to a logged-in browser. It only reads
 * (GET and HEAD; a websocket upgrade is a GET), and it never reaches what the app serves the
 * core: the SDK routes and the task and node paths the app registered. Through it, a user could
 * otherwise hand an app new core credentials or start a node. The api kind stays under the app's
 * `/api`, so a `..` cannot leave it.
 */
export function proxyRefusal(kind: "ui" | "api", method: string, url: string, app: AppUpstream): { status: number; message: string } | undefined {
    const match = url.split("?")[0].match(/^\/apps\/[^/]+\/(?:ui|api)(\/.*)?$/);
    const path = match ? upstreamPath(`${kind === "api" ? "/api" : ""}${match[1] ?? "/"}`) : undefined;
    if (path === undefined) {
        return { status: 400, message: "The path cannot be read." };
    }
    if (kind === "api") {
        return isUnder(path, "/api") ? undefined : { status: 404, message: "Not found." };
    }
    if (method !== "GET" && method !== "HEAD") {
        return { status: 405, message: `The app ui only answers GET and HEAD, not ${method}.` };
    }
    const blocked = [...SDK_CORE_PATHS, ...(app.corePaths ?? [])];
    return blocked.some((prefix) => isUnder(path, prefix)) ? { status: 404, message: "Not found." } : undefined;
}

/** The apps as the service holds them NOW — an app installed after boot is in the list. */
function lookupInAppService(): AppLookup {
    return (safeName) => {
        const app = AppService.getInstance().getApps().data.find((entry) => appSafeName(entry.name) === safeName);
        if (!app) {
            return undefined;
        }
        const corePaths = (app.endpoints ?? [])
            .flatMap((endpoint) => [endpoint.task?.path, endpoint.node?.path])
            .filter((path): path is string => typeof path === "string" && path.length > 0);
        const publicApiPrefix = typeof app.values.publicApiPrefix === "string" ? app.values.publicApiPrefix : undefined;
        return { hid: app._hid.toString(), name: app.name, host: app.host, port: app.port, corePaths, ...(publicApiPrefix ? { publicApiPrefix } : {}) };
    };
}

/** Mints with the app service's records: the 120 s proxy token, capped by `notAfter`. */
function mintWithAppService(): UserTokenMinter {
    return (appHid, user, notAfter) => mintUserToken({ user, app: appHid, ttlSeconds: PROXY_USER_TOKEN_TTL_SECONDS, notAfter });
}

/** When the token a delegated request came with expires: nothing minted on from it ends later. */
function delegationExpiryOf(credential: RequestCredential | undefined): number | undefined {
    return credential?.kind === "delegated" ? credential.expiresAt : undefined;
}

/**
 * Proxies `/apps/<app>/ui/*` to an app's root and `/apps/<app>/api/*` to its `/api`.
 *
 * One route per kind, with the app as a wildcard: the upstream is looked up per request, so
 * an app installed, re-registered or moved after the api came up is reached without a
 * restart — registering a fixed upstream per app at boot left a fresh install unreachable
 * until the next start. An unknown app answers 404, one without an instance yet 503.
 */
export function pluginServiceProxy(fastify: FastifyInstance, lookup: AppLookup = lookupInAppService(), mintToken: UserTokenMinter = mintWithAppService()) {

    const callerSignals: CallerSignals = new WeakMap();

    const kinds: Array<{ kind: "ui" | "api"; rewritePrefix: string; websocket: boolean }> = [
        // UI proxy: maps /apps/<app>/ui/*  ->  http://<app>:<port>/*
        { kind: "ui", rewritePrefix: "/", websocket: true },
        // API proxy: maps /apps/<app>/api/*  ->  http://<app>:<port>/api/*
        { kind: "api", rewritePrefix: "/api", websocket: false },
    ];

    for (const { kind, rewritePrefix, websocket } of kinds) {
        // The proxy's options are typed as websocket on or off, never as a plain boolean.
        const websocketOptions = websocket ? { websocket: true as const } : { websocket: false as const };
        // @fastify/http-proxy reads `rewriteRequestHeaders` from its ws client options at runtime,
        // but its types leave it out, so the options are typed here and passed as a value.
        const wsClientOptions: ClientOptions & { rewriteRequestHeaders: (headers: IncomingHttpHeaders, request: FastifyRequest) => IncomingHttpHeaders } = {
            rewriteRequestHeaders: (headers, request) => withoutCoreCredentials({ ...headers, cookie: request.headers.cookie }),
        };
        fastify.register(FastifyProxy, {
            // No fixed upstream: `getUpstream` names it per request.
            upstream: "",
            prefix: `/apps/:app/${kind}`,
            rewritePrefix,
            ...websocketOptions,
            http2: false,
            // The ui proxy upgrades websockets as well: the upgrade request goes without the
            // credentials too (the default rewrite would copy every cookie).
            wsClientOptions,
            preHandler: (request, reply, done) => {
                const safeName = (request as AppRequest).params.app;
                const app = lookup(safeName);
                if (!app) {
                    reply.status(404).send({ message: `No app "${safeName}" is installed.` });
                    return;
                }
                const refusal = proxyRefusal(kind, request.method, request.url, app);
                if (refusal) {
                    reply.status(refusal.status).send({ message: refusal.message });
                    return;
                }
                if (!app.host || !app.port) {
                    reply.status(503).send({ message: `App "${app.name}" has no running instance yet.` });
                    return;
                }
                callerSignals.set(request, callerGoneSignal(reply));
                done();
            },
            // One agent per kind, with the pool settings reply-from gives its own agent.
            undici: new CallerBoundAgent({ connections: 128, pipelining: 1 }),
            replyOptions: {
                getUpstream: (request) => {
                    const app = lookup((request as AppRequest).params.app);
                    return app ? upstreamOf(app) : "";
                },
                onError: proxyErrorHandler(lookup, callerSignals),
                rewriteRequestHeaders: (req, headers) => {
                    // The user the core authenticated travels along under its own header, so an
                    // app can act in that user's name; whatever a client sent under it is dropped,
                    // and so are the user's core credentials.
                    const forwarded = withoutCoreCredentials(headers);
                    const caller = req.User?._hid ? String(req.User._hid) : undefined;
                    // Only the api kind gets a user token. The ui kind needs a login too, but it only
                    // reads pages and widget bundles, so it has no use for one. The token is minted
                    // for the record this request is routed to — getUpstream looks up the same one.
                    const target = kind === "api" ? lookup((req as AppRequest).params.app) : undefined;
                    const userToken = target ? mintToken(target.hid, req.User, delegationExpiryOf(req.credential)) : undefined;
                    // A request herp Cloud routed by the app's public prefix reached the app under
                    // that prefix, so links and api docs the app builds must use it.
                    const routedPrefix = target?.publicApiPrefix !== undefined && req.cloudEnvelope?.app === (req as AppRequest).params.app
                        ? `/${target.publicApiPrefix}`
                        : undefined;
                    // The caller's signal rides along to the agent, which takes it off again.
                    return withCallerSignal({
                        ...forwarded,
                        "x-forwarded-host": req.headers.host ?? "",
                        "x-forwarded-proto": req.protocol ?? "http",
                        "x-forwarded-prefix": routedPrefix ?? `/apps/${(req as AppRequest).params.app}/${kind}`,
                        host: req.headers.host ?? headers.host,
                        ...(caller ? { [APP_CALLER_HEADER]: caller } : {}),
                        ...(userToken ? { [APP_USER_TOKEN_HEADER]: userToken } : {}),
                    }, callerSignals.get(req));
                },
            },
        });
    }

}
