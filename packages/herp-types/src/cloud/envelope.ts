/**
 * @file The envelope a cloud request travels in: the methods and headers it may carry, the request
 * and response shapes on the tunnel and on HTTP routes, and the reader of a consumer's Bearer.
 */

/** Methods an envelope carries: those core routes use (PATCH: comments, notifications, vocabularies). */
export const CLOUD_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type CloudMethod = typeof CLOUD_METHODS[number];

/**
 * Request headers an envelope may carry, lowercase. Whoever builds an envelope drops every other
 * header, and the core drops them again before `inject`.
 *
 * - `authorization`: `Bearer <keyId>.<secret>` (see `parseCloudBearer`), which the core's Bearer
 *   bridge turns into the HMAC signature, or a finished `Signature ...` from a central app's App-Key.
 *   The core refuses any other scheme, so no herp session JWT enters through the tunnel.
 * - `date`: lets an outside signer sign `(request-target) host date`, so fastify-api-key refuses a
 *   replayed signature after 300 s instead of never.
 * - `if-none-match`: conditional GETs; the asset routes answer 304.
 * - `x-tenant`: opaque. The cloud passes it on unconditionally and never reads it. Only the instance
 *   evaluates it. herp tenants are no access boundary, so the header needs no capability
 *   and no check on its way. No field of this protocol names it.
 */
export const CLOUD_REQUEST_HEADERS = [
    'accept',
    'accept-language',
    'authorization',
    'content-type',
    'date',
    'idempotency-key',
    'if-none-match',
    'x-tenant',
] as const;
export type CloudRequestHeader = typeof CLOUD_REQUEST_HEADERS[number];

/**
 * Response headers that travel back, lowercase. `set-cookie`, `server-timing`, the CORS headers and
 * everything else stay inside the instance.
 */
export const CLOUD_RESPONSE_HEADERS = [
    'cache-control',
    'content-disposition',
    'content-type',
    'etag',
    'location',
    'retry-after',
] as const;
export type CloudResponseHeader = typeof CLOUD_RESPONSE_HEADERS[number];

/**
 * A request for one instance: the tunnel's `request` payload, relay to core. Deliberately without a
 * tenant field. On HTTP routes it travels as `CloudEnvelopePost`.
 */
export interface ICloudRequest {
    /** Correlation id, a UUID the relay assigns. Both ends log it, and the response echoes it. */
    id: string;
    method: CloudMethod;
    /**
     * The core path without query (`/api/...`, `/apps/<app>/api/...`), in WHATWG form: what
     * `new URL(target, base).pathname` returns. `inject` normalizes the URL, so a target it would
     * change no longer matches an outside signature, and the core refuses it. The path allowlist and
     * the audit see this field, never the query.
     */
    path: string;
    /**
     * The query string without `?`, byte for byte what a signer signed (WHATWG form, like `path`).
     * A string, not a record: re-serializing a record (`+` or `%20`, `'` or `%27`) breaks HMAC
     * signatures computed outside the instance.
     */
    query?: string;
    headers: Partial<Record<CloudRequestHeader, string>>;
    /**
     * The body's raw bytes; absent when there is none. socket.io sends a `Uint8Array` (in Node a
     * `Buffer`) as a binary attachment, a frame of its own, so a body costs its byte length: no
     * base64 and no JSON escaping. The JSON form on HTTP routes is `ICloudJsonBody`.
     */
    body?: Uint8Array;
    /**
     * The central service the envelope comes from (`cloud.herp.app`), set by the relay from the
     * service token and never taken from the poster. Absent for a consumer's direct request. Audit only.
     */
    via?: string;
}

/** The instance's answer, through the `request` event's ack. */
export interface ICloudResponse {
    /** The request's `id`. */
    id: string;
    status: number;
    headers: Partial<Record<CloudResponseHeader, string>>;
    /** Raw bytes, like `ICloudRequest.body`. */
    body?: Uint8Array;
}

/**
 * A body in JSON, for HTTP routes: utf8 text, or base64 for anything else. Absent `encoding` means
 * utf8, like `IAppFile.encoding`. On the socket, bodies are bytes instead.
 */
export interface ICloudJsonBody {
    body?: string;
    encoding?: 'base64';
}

/** Body of the relay's envelope route: the relay assigns `id` and sets `via` itself. */
export type CloudEnvelopePost = Omit<ICloudRequest, 'id' | 'via' | 'body'> & ICloudJsonBody;

/** The relay's 200 answer on its envelope route: the instance's response with a JSON body. */
export type CloudEnvelopeAnswer = Omit<ICloudResponse, 'body'> & ICloudJsonBody;

/**
 * The request target as the core injects it and an outside signer signs it. One composition for both
 * ends, because the signature holds only while they agree to the byte.
 */
export function cloudRequestTarget(request: Pick<ICloudRequest, 'path' | 'query'>): string {
    return request.query ? `${request.path}?${request.query}` : request.path;
}

/**
 * The key id in a Bearer, as a JSON-schema `pattern`: the 24 lowercase hex of the api-key record,
 * without its type prefix.
 */
export const CLOUD_API_KEY_ID_PATTERN = '^[0-9a-f]{24}$';

/** An api key as a consumer presents it: `Authorization: Bearer <keyId>.<secret>`. */
export interface ICloudBearer {
    keyId: string;
    secret: string;
}

const BEARER_SCHEME = 'bearer ';
/** Key id, the first dot, then 1 to 256 visible ASCII characters (a secret may contain dots). */
const BEARER_CREDENTIAL = /^([0-9a-f]{24})\.([\x21-\x7E]{1,256})$/;

/**
 * Reads `Bearer <keyId>.<secret>`, the one credential a consumer of the public API sends. The relay's
 * pre-check and the core's Bearer bridge both call it, so neither accepts a credential the other
 * refuses. Only the scheme is case-insensitive; the key id is never case-folded and carries no type
 * prefix, and the split is at the first dot. Anything else is no Bearer and yields `undefined`.
 */
export function parseCloudBearer(authorization: string | undefined): ICloudBearer | undefined {
    if (typeof authorization !== 'string' || authorization.slice(0, BEARER_SCHEME.length).toLowerCase() !== BEARER_SCHEME) {
        return undefined;
    }
    const credential = BEARER_CREDENTIAL.exec(authorization.slice(BEARER_SCHEME.length));
    return credential ? { keyId: credential[1], secret: credential[2] } : undefined;
}
