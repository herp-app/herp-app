import type { Readable } from "node:stream";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type HerpApi from "./herpApi.js";
import { ApiError } from "./herpApi.js";
import type WebdavResolver from "./resolver.js";
import type Notifier from "./notifier.js";
import LockManager from "./locks.js";
import { isJunkName, isJunkPath } from "./junk.js";
import { mimeTypeFor } from "./mime.js";
import { parseBasicAuth } from "./auth.js";
import type { IPrincipalCredentials, IWebdavEntry } from "./types.js";
import {
    encodeHref,
    extractLockOwner,
    extractPropertyNames,
    lockDiscoveryXml,
    lockResponseXml,
    multistatusXml,
    proppatchForbiddenXml,
    responseXml,
    xmlEscape,
} from "./xml.js";

const DAV_PREFIX = "/dav";
const ALLOWED_METHODS = "OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, PROPPATCH, MKCOL, COPY, MOVE, LOCK, UNLOCK";
const XML_CONTENT_TYPE = "application/xml; charset=utf-8";

export interface IDavDependencies {
    /** Blob streaming (existing `/api/assets/:id/blob` route). */
    api: HerpApi;
    /** The virtual filesystem (mounts from the service config). */
    resolver: WebdavResolver;
    locks: LockManager;
    log: { info: (obj: unknown, msg?: string) => void; warn: (obj: unknown, msg?: string) => void; error: (obj: unknown, msg?: string) => void };
    /** Pushes failure reasons back to herp (user bell + admin log). */
    notifier?: Notifier;
    /** Log every request (method/path/status/ms) — off by default. */
    traceRequests?: boolean;
}

type DavRequest = FastifyRequest<{ Params: { "*"?: string } }>;

/** Virtual path of the request ("" = WebDAV root), URI-decoded per segment.
 *  Segments are canonicalised to Unicode NFC: macOS clients send decomposed
 *  (NFD) paths (ä → a + combining ¨) while our generated names are NFC, so
 *  without this an umlaut folder never matches and every write 404s. */
function requestPath(request: DavRequest): string | undefined {
    const raw = request.params["*"] ?? "";
    try {
        return raw
            .split("/")
            .map((segment) => decodeURIComponent(segment).normalize("NFC"))
            .filter((segment) => segment.length > 0)
            .join("/");
    } catch {
        return undefined;
    }
}

/** Public base of hrefs — behind the ingress proxy the client sees
 *  /services/<name>/ui/dav/…, directly it is /dav/… . */
function hrefBase(request: DavRequest): string {
    const forwarded = request.headers["x-forwarded-prefix"];
    const prefix = typeof forwarded === "string" ? forwarded.replace(/\/$/, "") : "";
    return `${prefix}${DAV_PREFIX}`;
}

function hrefOf(request: DavRequest, path: string, collection: boolean): string {
    const suffix = path.length > 0 ? `/${encodeHref(path)}` : "";
    return `${hrefBase(request)}${suffix}${collection ? "/" : ""}`;
}

function unauthorized(reply: FastifyReply): void {
    reply
        .status(401)
        .header("WWW-Authenticate", 'Basic realm="herp WebDAV", charset="UTF-8"')
        .header("Content-Type", "text/plain; charset=utf-8")
        .send("Authenticate with your herp username and an app password (API key).");
}

/** Consume a request body stream we do not intend to persist. */
function drain(body: unknown): void {
    const stream = body as Readable | undefined;
    if (stream && typeof stream.resume === "function") stream.resume();
}

interface IErrorContext {
    log: IDavDependencies["log"];
    notifier?: Notifier;
    credentials: IPrincipalCredentials;
    method: string;
    path: string;
}

/** Map a herp API failure onto the DAV verb's status vocabulary. Genuine
 *  problems are warn-logged — DAV clients swallow response bodies (Finder
 *  shows "-8058"), so the service log must tell the real story. */
function sendApiError(reply: FastifyReply, error: ApiError, context: IErrorContext, mapping?: Partial<Record<number, number>>): void {
    if (error.status === 401) {
        unauthorized(reply);
        return;
    }
    // 400 = schema validation (e.g. a min-items field refusing to drop its
    // last file) — a client-condition, not a gateway fault.
    const status =
        mapping?.[error.status] ??
        (error.status === 404 ? 404 : error.status === 403 ? 403 : error.status === 409 ? 403 : error.status === 400 ? 403 : 502);
    // A 404 is a NORMAL client condition: stale paths, and above all macOS
    // probing folders whose names look like packages (a customer "…e.V" is
    // taken for a bundle, so Finder asks for "…/Contents"). Warn-logging
    // these floods the log; `traceRequests` still records them if enabled.
    if (status !== 404) {
        context.log.warn(
            { method: context.method, path: context.path, davStatus: status, apiStatus: error.status, reason: error.message },
            "webdav request rejected",
        );
    }
    // Push the real reason back to herp (the client hides it). Classified on
    // the UPSTREAM status/reason; noise (404 etc.) is dropped in the notifier.
    context.notifier?.report(context.credentials, {
        method: context.method,
        path: context.path,
        status: error.status,
        reason: error.message,
    });
    reply.status(status).header("Content-Type", "text/plain; charset=utf-8").send(error.message);
}

interface IAuthedHandlerArgs {
    request: DavRequest;
    reply: FastifyReply;
    credentials: IPrincipalCredentials;
    path: string;
}

/** Shared guard chain: decodable path + Basic credentials. */
function guarded(
    deps: IDavDependencies,
    handler: (args: IAuthedHandlerArgs) => Promise<void>,
): (request: DavRequest, reply: FastifyReply) => Promise<void> {
    return async (request, reply) => {
        const path = requestPath(request);
        if (path === undefined) {
            drain(request.body);
            reply.status(400).send("Malformed path encoding");
            return;
        }
        const credentials = parseBasicAuth(request.headers.authorization);
        if (!credentials) {
            drain(request.body);
            unauthorized(reply);
            return;
        }
        try {
            await handler({ request, reply, credentials, path });
        } catch (error) {
            drain(request.body);
            if (error instanceof ApiError) {
                sendApiError(reply, error, { log: deps.log, notifier: deps.notifier, credentials, method: request.method, path });
                return;
            }
            deps.log.error({ err: error, path, method: request.method }, "webdav handler failed");
            reply.status(500).send("Internal error");
        }
    };
}

export function registerDavRoutes(fastify: FastifyInstance, deps: IDavDependencies): void {
    const { api, resolver, locks } = deps;

    // WebDAV clients sometimes PUT without a Content-Type; make sure the
    // catch-all parser (raw stream) is used instead of a 415.
    fastify.addHook("onRequest", (request, _reply, done) => {
        if (!request.headers["content-type"] && ["PUT", "PROPFIND", "PROPPATCH", "LOCK", "MKCOL"].includes(request.method)) {
            request.headers["content-type"] = "application/octet-stream";
        }
        done();
    });

    // Request trace (opt-in): the full client sequence with status + timing.
    // The one reliable way to see WHY a DAV client bails — Finder etc. hide
    // the response body and only show an opaque OS error.
    if (deps.traceRequests) {
        const started = new WeakMap<FastifyRequest, number>();
        fastify.addHook("onRequest", (request, _reply, done) => {
            started.set(request, Date.now());
            done();
        });
        fastify.addHook("onResponse", (request, reply, done) => {
            deps.log.info(
                {
                    method: request.method,
                    url: request.raw.url,
                    status: reply.statusCode,
                    ms: Date.now() - (started.get(request) ?? Date.now()),
                    depth: request.headers.depth,
                    destination: request.headers.destination,
                    if: request.headers.if,
                    lockToken: request.headers["lock-token"],
                    contentLength: request.headers["content-length"],
                    contentType: request.headers["content-type"],
                    hasAuth: !!request.headers.authorization,
                },
                "dav request",
            );
            done();
        });
    }

    fastify.removeAllContentTypeParsers();
    fastify.addContentTypeParser("*", (_request, payload, done) => {
        done(null, payload);
    });

    /** Buffer a small XML body (PROPFIND/PROPPATCH/LOCK) with a hard cap. */
    async function readBody(request: DavRequest): Promise<string> {
        const stream = request.body as Readable | undefined;
        if (!stream || typeof stream.on !== "function") return "";
        const chunks: Array<Buffer> = [];
        let size = 0;
        for await (const chunk of stream) {
            const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
            size += buffer.length;
            if (size > 1024 * 1024) throw new ApiError(413, "Request body too large");
            chunks.push(buffer);
        }
        return Buffer.concat(chunks).toString("utf8");
    }

    // ── OPTIONS — compliance advertisement (no auth: probe before login) ──
    const options = async (_request: DavRequest, reply: FastifyReply): Promise<void> => {
        reply
            .status(200)
            .header("DAV", "1, 2")
            .header("MS-Author-Via", "DAV")
            .header("Allow", ALLOWED_METHODS)
            .header("Content-Length", "0")
            .send();
    };

    // ── PROPFIND ──────────────────────────────────────────────────────────
    const propfind = guarded(deps, async ({ request, reply, credentials, path }) => {
        drain(request.body);

        const depthHeader = String(request.headers.depth ?? "infinity").toLowerCase();
        if (depthHeader !== "0" && depthHeader !== "1") {
            // Walking the whole DB is off the table.
            reply
                .status(403)
                .header("Content-Type", XML_CONTENT_TYPE)
                .send('<?xml version="1.0" encoding="utf-8"?><D:error xmlns:D="DAV:"><D:propfind-finite-depth/></D:error>');
            return;
        }
        if (isJunkPath(path)) {
            reply.status(404).send();
            return;
        }

        try {
            const depth = depthHeader === "1" ? 1 : 0;
            const result = await resolver.resolve(credentials, path, depth);

            const selfHref = hrefOf(request, path, result.node.collection);
            const selfLock = locks.get(path);
            const responses: Array<string> = [
                responseXml(
                    selfHref,
                    result.node,
                    selfLock ? lockDiscoveryXml(selfLock.token, selfLock.owner, remainingSeconds(selfLock.expiresAt), selfHref) : undefined,
                ),
            ];

            for (const child of result.children ?? []) {
                if (isJunkName(child.name)) continue;
                const childPath = path.length > 0 ? `${path}/${child.name}` : child.name;
                const childLock = locks.get(childPath);
                const childHref = hrefOf(request, childPath, child.collection);
                responses.push(
                    responseXml(
                        childHref,
                        child,
                        childLock ? lockDiscoveryXml(childLock.token, childLock.owner, remainingSeconds(childLock.expiresAt), childHref) : undefined,
                    ),
                );
            }

            if (result.truncated) {
                deps.log.warn({ path }, "webdav listing truncated at server list limit");
            }

            reply.status(207).header("Content-Type", XML_CONTENT_TYPE).send(multistatusXml(responses));
        } catch (error) {
            if (error instanceof ApiError) {
                sendApiError(reply, error, { log: deps.log, notifier: deps.notifier, credentials, method: request.method, path });
                return;
            }
            throw error;
        }
    });

    // ── GET / HEAD ────────────────────────────────────────────────────────
    const get = guarded(deps, async ({ request, reply, credentials, path }) => {
        if (isJunkPath(path)) {
            reply.status(404).send();
            return;
        }

        const result = await resolver.resolve(credentials, path, 1);

        if (result.node.collection) {
            reply.status(200).header("Content-Type", "text/html; charset=utf-8").send(folderHtml(request, path, result.node, result.children ?? []));
            return;
        }

        const blob = await api.blobStream(credentials, String(result.node.assetHid), request.headers.range, result.node.tenant);
        reply.status(blob.status);
        for (const [name, value] of Object.entries(blob.headers)) {
            reply.header(name, value);
        }
        if (result.node.etag) reply.header("ETag", `"${result.node.etag}"`);
        if (result.node.mtime) reply.header("Last-Modified", new Date(result.node.mtime).toUTCString());
        reply.header("Accept-Ranges", "bytes");
        return reply.send(blob.stream);
    });

    const head = guarded(deps, async ({ request, reply, credentials, path }) => {
        if (isJunkPath(path)) {
            reply.status(404).send();
            return;
        }
        const result = await resolver.resolve(credentials, path, 0);
        if (result.node.collection) {
            reply.status(200).header("Content-Type", "text/html; charset=utf-8").send();
            return;
        }
        sendFileHead(reply, result.node);
        reply.send();
    });

    // ── PUT ───────────────────────────────────────────────────────────────
    const put = guarded(deps, async ({ request, reply, credentials, path }) => {
        const segments = path.split("/").filter((segment) => segment.length > 0);
        const filename = segments[segments.length - 1] ?? "";

        if (isJunkName(filename)) {
            // Acknowledge without persisting — Finder/Office noise.
            drain(request.body);
            reply.status(201).header("Content-Length", "0").send();
            return;
        }
        if (segments.length === 0) {
            drain(request.body);
            reply.status(403).send("The WebDAV root is read-only");
            return;
        }
        if (!locks.mayWrite(path, credentials.keyId, request.headers.if as string | undefined)) {
            drain(request.body);
            reply.status(423).send("Locked");
            return;
        }

        try {
            // Derive the real type from the filename when the client sent a
            // generic one — Finder/Explorer PUT octet-stream, and the stored
            // mimeType drives thumbnails and viewers.
            const result = await resolver.putFile(
                credentials,
                path,
                mimeTypeFor(filename, request.headers["content-type"] as string | undefined),
                request.body as Readable,
            );
            reply.status(result.created ? 201 : 204);
            if (result.etag) reply.header("ETag", `"${result.etag}"`);
            reply.send();
        } catch (error) {
            if (error instanceof ApiError) {
                // A missing intermediate collection is a 409 in WebDAV terms.
                sendApiError(reply, error, { log: deps.log, notifier: deps.notifier, credentials, method: request.method, path }, { 404: 409 });
                return;
            }
            throw error;
        }
    });

    // ── DELETE ────────────────────────────────────────────────────────────
    const del = guarded(deps, async ({ request, reply, credentials, path }) => {
        const filename = path.split("/").filter((segment) => segment.length > 0).pop() ?? "";
        if (isJunkName(filename)) {
            reply.status(204).send();
            return;
        }
        if (!locks.mayWrite(path, credentials.keyId, request.headers.if as string | undefined)) {
            reply.status(423).send("Locked");
            return;
        }
        await resolver.deleteFile(credentials, path);
        locks.release(path);
        reply.status(204).send();
    });

    // ── MKCOL / COPY — structure is config-derived ───────────────────────
    const mkcol = guarded(deps, async ({ request, reply }) => {
        drain(request.body);
        reply.status(403).send("Folders are defined by the herp mount configuration");
    });

    const copy = guarded(deps, async ({ reply }) => {
        reply.status(403).send("COPY is not supported (v1) — download and re-upload instead");
    });

    // ── MOVE — rename within the folder ───────────────────────────────────
    const move = guarded(deps, async ({ request, reply, credentials, path }) => {
        const destination = destinationPath(request);
        if (!destination) {
            reply.status(400).send("Missing or foreign Destination header");
            return;
        }
        if (isJunkPath(path)) {
            reply.status(404).send();
            return;
        }
        if (isJunkPath(destination)) {
            reply.status(403).send("Destination name is reserved");
            return;
        }
        const ifHeader = request.headers.if as string | undefined;
        if (!locks.mayWrite(path, credentials.keyId, ifHeader) || !locks.mayWrite(destination, credentials.keyId, ifHeader)) {
            reply.status(423).send("Locked");
            return;
        }

        try {
            await resolver.rename(credentials, path, destination);
            locks.release(path);
            reply.status(201).send();
        } catch (error) {
            if (error instanceof ApiError) {
                // Name collision / unsupported cross-folder move.
                sendApiError(reply, error, { log: deps.log, notifier: deps.notifier, credentials, method: request.method, path }, { 409: 412 });
                return;
            }
            throw error;
        }
    });

    // ── LOCK / UNLOCK ─────────────────────────────────────────────────────
    const lock = guarded(deps, async ({ request, reply, credentials, path }) => {
        const body = await readBody(request);
        const owner = body ? extractLockOwner(body) : undefined;
        const refreshToken = LockManager.parseLockTokenHeader(
            /<([^>]+)>/.exec(String(request.headers.if ?? ""))?.[1],
        );

        // Locks are granted on any path, including not-yet-existing files —
        // Office locks before the first PUT (lock-null resources).
        const result = locks.lock({
            path,
            principal: credentials.keyId,
            owner: owner ? xmlEscape(owner) : undefined,
            timeoutSeconds: LockManager.parseTimeout(request.headers.timeout as string | undefined),
            refreshToken,
        });

        if ("conflict" in result) {
            reply.status(423).send("Locked");
            return;
        }

        const href = hrefOf(request, path, false);
        reply
            .status(200)
            .header("Content-Type", XML_CONTENT_TYPE)
            .header("Lock-Token", `<${result.lock.token}>`)
            .send(lockResponseXml(result.lock.token, result.lock.owner, result.timeoutSeconds, href));
    });

    const unlock = guarded(deps, async ({ request, reply, path }) => {
        const token = LockManager.parseLockTokenHeader(request.headers["lock-token"] as string | undefined);
        if (!token) {
            reply.status(400).send("Missing Lock-Token header");
            return;
        }
        const existing = locks.get(path);
        if (!existing) {
            reply.status(204).send();
            return;
        }
        if (!locks.unlock(path, token)) {
            reply.status(403).send("Lock token does not match");
            return;
        }
        reply.status(204).send();
    });

    // ── PROPPATCH — all dead properties are refused ──────────────────────
    const proppatch = guarded(deps, async ({ request, reply, path }) => {
        const body = await readBody(request);
        const href = hrefOf(request, path, false);
        reply.status(207).header("Content-Type", XML_CONTENT_TYPE).send(proppatchForbiddenXml(href, extractPropertyNames(body)));
    });

    // ── Route registration (root + wildcard per verb) ─────────────────────
    const routes: Array<{ method: string; handler: (request: DavRequest, reply: FastifyReply) => Promise<void>; head?: boolean }> = [
        { method: "OPTIONS", handler: options },
        { method: "PROPFIND", handler: propfind },
        { method: "PROPPATCH", handler: proppatch },
        { method: "MKCOL", handler: mkcol },
        { method: "GET", handler: get },
        { method: "PUT", handler: put },
        { method: "DELETE", handler: del },
        { method: "COPY", handler: copy },
        { method: "MOVE", handler: move },
        { method: "LOCK", handler: lock },
        { method: "UNLOCK", handler: unlock },
    ];

    for (const url of [DAV_PREFIX, `${DAV_PREFIX}/*`]) {
        for (const route of routes) {
            fastify.route({
                method: route.method as "GET",
                url,
                exposeHeadRoute: false,
                handler: route.handler,
            });
        }
        // Explicit HEAD (auto-HEAD would stream the full blob and drop it).
        fastify.route({ method: "HEAD", url, exposeHeadRoute: false, handler: head });
    }
}

function remainingSeconds(expiresAt: number): number {
    return Math.max(1, Math.round((expiresAt - Date.now()) / 1000));
}

function sendFileHead(reply: FastifyReply, node: IWebdavEntry): void {
    reply.status(200);
    reply.header("Content-Type", node.mimeType || "application/octet-stream");
    if (node.size !== undefined) reply.header("Content-Length", String(node.size));
    if (node.etag) reply.header("ETag", `"${node.etag}"`);
    if (node.mtime) reply.header("Last-Modified", new Date(node.mtime).toUTCString());
    reply.header("Accept-Ranges", "bytes");
}

/** Destination header → virtual path (same host/prefix required). */
function destinationPath(request: DavRequest): string | undefined {
    const header = request.headers.destination;
    if (typeof header !== "string" || header.length === 0) return undefined;

    let pathname: string;
    try {
        pathname = header.startsWith("/") ? header : new URL(header).pathname;
    } catch {
        return undefined;
    }

    const base = hrefBase(request);
    if (!pathname.startsWith(base)) return undefined;
    const raw = pathname.slice(base.length);
    try {
        return raw
            .split("/")
            .map((segment) => decodeURIComponent(segment).normalize("NFC"))
            .filter((segment) => segment.length > 0)
            .join("/");
    } catch {
        return undefined;
    }
}

/** Minimal browsable folder view — handy for debugging in a browser. */
function folderHtml(request: DavRequest, path: string, node: IWebdavEntry, children: Array<IWebdavEntry>): string {
    const rows = children
        .filter((child) => !isJunkName(child.name))
        .map((child) => {
            const childPath = path.length > 0 ? `${path}/${child.name}` : child.name;
            const href = hrefOf(request, childPath, child.collection);
            const size = child.collection ? "" : ` (${child.size ?? 0} bytes)`;
            return `<li><a href="${xmlEscape(href)}">${xmlEscape(child.name)}</a>${size}</li>`;
        })
        .join("");
    const title = xmlEscape(node.name || "herp WebDAV");
    return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1><ul>${rows}</ul></body></html>`;
}
