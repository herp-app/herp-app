import { CLOUD_REQUEST_HEADERS, CLOUD_RESPONSE_HEADERS } from './envelope.js';
import type { CloudMethod, ICloudRequest, ICloudResponse } from './envelope.js';
import type { ICloudFeatures } from './entitlement.js';
import { CLOUD_TUNNEL_LIMITS } from './protocol.js';

/**
 * @file The transfer channel: how a large file passes herp Cloud. The envelope carries at most
 * `CLOUD_TUNNEL_LIMITS.maxBodyBytes`, so an upload or download on a transfer route gets a connection
 * of its own instead.
 *
 * 1. A consumer's request on a transfer route reaches the relay. The relay checks it like every
 *    request, but does not read the body.
 * 2. The relay sends `transfer` (`ICloudTransferOpen`) over the tunnel, without a body.
 * 3. The core checks it like an envelope and acks `{ id, accepted: true }`, or acks its refusal as an
 *    `ICloudResponse`.
 * 4. The core dials `wss://<relay>/transfer/<id>` with a fresh instance token (`aud: relay`) as
 *    `Authorization: Bearer <token>`. The relay takes it only for an open transfer of that instance
 *    within `CLOUD_TRANSFER_TIMING.openTimeoutMs`, and only once.
 * 5. On that socket the relay sends the request body as binary frames and then `{ type: 'end' }`.
 *    The core sends `{ type: 'head' }`, the response body as binary frames and then
 *    `{ type: 'end' }`. Both sides apply backpressure. A close with any other code than 1000 before
 *    the end is an abort.
 *
 * Only a core whose handshake names the capability `transfer` gets transfers; for an older core the
 * relay keeps the envelope with its 1 MiB limit.
 */

/** What a core can do beyond the envelope, sent in its handshake (`ICloudSocketAuth.capabilities`). */
export const CLOUD_CAPABILITIES = ['transfer'] as const;
export type CloudCapability = typeof CLOUD_CAPABILITIES[number];

/** A route that streams through the transfer channel. */
export interface ICloudTransferRoute {
    readonly method: CloudMethod;
    /** The core's Fastify route pattern; a parameter is one non-empty segment. */
    readonly url: string;
}

/**
 * The routes that take or give a whole file: the asset uploads (new asset, new version, preview) and
 * downloads (blob, preview, an older version). Each is on the core's tunnel allowlist as well. All
 * other routes stay envelopes.
 */
export const CLOUD_TRANSFER_ROUTES: ReadonlyArray<ICloudTransferRoute> = [
    { method: 'POST', url: '/api/assets' },
    { method: 'PUT', url: '/api/assets/:id' },
    { method: 'PUT', url: '/api/assets/:id/preview' },
    { method: 'GET', url: '/api/assets/:id/blob' },
    { method: 'GET', url: '/api/assets/:id/preview' },
    { method: 'GET', url: '/api/assets/:id/versions/:versionId/blob' },
];

function segmentsMatch(url: string, path: string): boolean {
    const pattern = url.split('/');
    const actual = path.split('/');
    if (pattern.length !== actual.length) {
        return false;
    }
    return pattern.every((segment, index) => (segment.startsWith(':') ? actual[index] !== '' : segment === actual[index]));
}

/** Whether a request (method as sent, path in WHATWG form, without query) goes through the transfer channel. */
export function isCloudTransferRoute(method: string, path: string): boolean {
    return CLOUD_TRANSFER_ROUTES.some((route) => route.method === method && segmentsMatch(route.url, path));
}

/** Request headers of a transfer: the envelope's, plus the body length and ranges. */
export const CLOUD_TRANSFER_REQUEST_HEADERS = [...CLOUD_REQUEST_HEADERS, 'content-length', 'if-range', 'range'] as const;
export type CloudTransferRequestHeader = typeof CLOUD_TRANSFER_REQUEST_HEADERS[number];

/** Response headers of a transfer: the envelope's, plus the body length and ranges. */
export const CLOUD_TRANSFER_RESPONSE_HEADERS = [...CLOUD_RESPONSE_HEADERS, 'accept-ranges', 'content-length', 'content-range', 'last-modified'] as const;
export type CloudTransferResponseHeader = typeof CLOUD_TRANSFER_RESPONSE_HEADERS[number];

/**
 * The start values of the limits. A plan sets its own in the entitlement features
 * (`relay.transfersAtOnce`, `relay.transferMaxMiB`, `relay.transferMaxMinutes`), and one instance may
 * get other values than its plan. A feature that is absent falls back to these.
 */
export const CLOUD_TRANSFER_DEFAULTS = { atOnce: 4, maxMiB: 1024, maxMinutes: 30 } as const;

/** Timers of a transfer. */
export const CLOUD_TRANSFER_TIMING = {
    /** From `transfer` to the core's transfer socket; after that the consumer gets `instance-timeout`. */
    openTimeoutMs: 10_000,
    /** A transfer that moves no byte this long is aborted. */
    idleTimeoutMs: 30_000,
} as const;

/** The largest binary frame on a transfer socket. */
export const CLOUD_TRANSFER_CHUNK_BYTES = 64 * 1024;

/** WebSocket close codes on a transfer socket. 1000 closes a transfer that has ended. */
export const CLOUD_TRANSFER_CLOSE = {
    done: 1000,
    /** One side gave up: the consumer hung up, the core's route failed, a timer ran out. */
    aborted: 4000,
    /** The relay knows no open transfer of this instance under the id, or the token does not hold. */
    refused: 4001,
    /** The body passed `maxBytes`. */
    tooLarge: 4002,
    /** A frame that breaks the rules above. */
    invalid: 4003,
} as const;

/** The limits of one instance's transfers, in the units the code counts in. */
export interface ICloudTransferLimits {
    /** Transfers open at once; 0 switches the channel off, and large files fail as before. */
    atOnce: number;
    maxBytes: number;
    maxSeconds: number;
}

const MIB = 1024 * 1024;

function positiveInteger(value: number | undefined): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/** The transfer limits an entitlement grants, each value on its own, the start value where it names none. */
export function cloudTransferLimits(features: ICloudFeatures): ICloudTransferLimits {
    const atOnce = features['relay.transfersAtOnce'];
    const maxMiB = features['relay.transferMaxMiB'];
    const maxMinutes = features['relay.transferMaxMinutes'];
    return {
        atOnce: typeof atOnce === 'number' && Number.isInteger(atOnce) && atOnce >= 0 ? atOnce : CLOUD_TRANSFER_DEFAULTS.atOnce,
        maxBytes: (positiveInteger(maxMiB) ? maxMiB : CLOUD_TRANSFER_DEFAULTS.maxMiB) * MIB,
        maxSeconds: (positiveInteger(maxMinutes) ? maxMinutes : CLOUD_TRANSFER_DEFAULTS.maxMinutes) * 60,
    };
}

/** 128 random bits in base64url without padding. */
const TRANSFER_ID = /^[A-Za-z0-9_-]{22}$/;

export function isCloudTransferId(value: unknown): value is string {
    return typeof value === 'string' && TRANSFER_ID.test(value);
}

const TRANSFER_PATH_PREFIX = '/transfer/';

/** The path of a transfer socket on the relay. */
export function cloudTransferPath(id: string): string {
    return `${TRANSFER_PATH_PREFIX}${id}`;
}

/** The transfer id of a transfer socket's path, or undefined for any other path. */
export function cloudTransferIdOfPath(path: string): string | undefined {
    if (!path.startsWith(TRANSFER_PATH_PREFIX)) {
        return undefined;
    }
    const id = path.slice(TRANSFER_PATH_PREFIX.length);
    return isCloudTransferId(id) ? id : undefined;
}

/**
 * The `transfer` event's payload, relay to core: an envelope without body. `id` is the transfer id,
 * which also serves as the correlation id. The limits are the instance's (`cloudTransferLimits`),
 * so the core stops a transfer at the same mark.
 */
export interface ICloudTransferOpen extends Omit<ICloudRequest, 'id' | 'headers' | 'body'> {
    id: string;
    headers: Partial<Record<CloudTransferRequestHeader, string>>;
    maxBytes: number;
    maxSeconds: number;
}

/** The core's ack of `transfer`: it dials the transfer socket, or it refuses with an answer. */
export type CloudTransferOpenAnswer = { id: string; accepted: true } | ICloudResponse;

/** A text frame on a transfer socket. */
export type CloudTransferControl =
    | { type: 'head'; status: number; headers: Partial<Record<CloudTransferResponseHeader, string>> }
    | { type: 'end' };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads a text frame of a transfer socket. A head keeps only the transfer response headers. Anything
 * else, and a frame above `CLOUD_TUNNEL_LIMITS.maxJsonPartBytes`, is undefined.
 */
export function parseCloudTransferControl(text: string): CloudTransferControl | undefined {
    if (text.length > CLOUD_TUNNEL_LIMITS.maxJsonPartBytes) {
        return undefined;
    }
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch {
        return undefined;
    }
    if (!isRecord(raw)) {
        return undefined;
    }
    if (raw.type === 'end') {
        return { type: 'end' };
    }
    if (raw.type !== 'head' || typeof raw.status !== 'number' || !Number.isInteger(raw.status) || raw.status < 100 || raw.status > 599 || !isRecord(raw.headers)) {
        return undefined;
    }
    const headers: Partial<Record<CloudTransferResponseHeader, string>> = {};
    for (const name of CLOUD_TRANSFER_RESPONSE_HEADERS) {
        const value = raw.headers[name];
        if (value === undefined) {
            continue;
        }
        if (typeof value !== 'string') {
            return undefined;
        }
        headers[name] = value;
    }
    return { type: 'head', status: raw.status, headers };
}
