import type { LightMyRequestResponse } from 'fastify';
import { CLOUD_RESPONSE_HEADERS, CLOUD_TRANSFER_RESPONSE_HEADERS, CLOUD_TUNNEL_LIMITS } from 'herp-types/cloud';
import type { CloudResponseHeader, CloudTransferResponseHeader, ICloudResponse } from 'herp-types/cloud';
import { CLOUD_HEADER_VALUE, utf8ByteLength } from './envelopeParser.js';
import { CloudTunnelError } from './tunnelErrors.js';

/**
 * @file The response mapper: turns what a route answered into the envelope that travels back — only
 * the response headers the protocol lets through, the body as UTF-8 or base64 within the 1 MiB
 * limit, and a protocol error in place of an answer that cannot travel (too large, encoded, a status
 * outside the protocol's range). For a transfer it reads only the head; the body streams.
 */

/** The headers a route set, as the injected response reports them. */
export type CloudRouteHeaders = Readonly<Record<string, number | string | ReadonlyArray<string> | undefined>>;

/** What the tunnel sends back for one injected request. */
export interface ICloudMappedResponse {
    response: ICloudResponse;
    /**
     * `answered`: the route's answer travels. `too-large`: the route answered, but above the body
     * limit, so `response-too-large` travels instead. `refused`: the answer cannot travel at all
     * (an encoded body, a status outside 200..599), and `instance-error` does.
     */
    outcome: 'answered' | 'too-large' | 'refused';
    /** The status the route answered, also when another one travels. */
    routeStatus: number;
}

/**
 * The response headers that travel, out of what the route set: only `CLOUD_RESPONSE_HEADERS`;
 * a number as its decimal string; a list (a header set twice) and a value outside Node's grammar
 * dropped; and no more than `maxHeaderBytes` in all, so a header that would cross it is dropped
 * too. The relay closes the whole tunnel on an answer it cannot read, so the core never sends one.
 */
export function cloudResponseHeaders(headers: CloudRouteHeaders): Partial<Record<CloudResponseHeader, string>> {
    return cloudRouteHeaders(headers, CLOUD_RESPONSE_HEADERS);
}

/** Like `cloudResponseHeaders`, over another allowlist (a transfer's, with length and ranges). */
export function cloudRouteHeaders<T extends string>(headers: CloudRouteHeaders, allowlist: ReadonlyArray<T>): Partial<Record<T, string>> {
    const kept: Partial<Record<T, string>> = {};
    let headerBytes = 0;
    for (const name of allowlist) {
        const raw = headers[name];
        const value = typeof raw === 'number' ? String(raw) : raw;
        if (typeof value !== 'string' || !CLOUD_HEADER_VALUE.test(value)) {
            continue;
        }
        const bytes = utf8ByteLength(name) + utf8ByteLength(value);
        if (headerBytes + bytes > CLOUD_TUNNEL_LIMITS.maxHeaderBytes) {
            continue;
        }
        headerBytes += bytes;
        kept[name] = value;
    }
    return kept;
}

/** 204 and 304 carry no body, whatever the route wrote. */
function isBodyless(status: number): boolean {
    return status === 204 || status === 304;
}

/**
 * Whether the body is sent in an encoding the consumer would not learn of: `content-encoding` does
 * not travel, so compressed bytes would arrive as garbage. The core compresses nothing today; this
 * keeps it that way for the tunnel.
 */
function isEncoded(headers: CloudRouteHeaders): boolean {
    const encoding = headers['content-encoding'];
    if (encoding === undefined) {
        return false;
    }
    return String(encoding).trim().toLowerCase() !== 'identity';
}

/** The head of a route's answer as a transfer sends it; its body streams after it. */
export interface ICloudTransferHead {
    status: number;
    headers: Partial<Record<CloudTransferResponseHeader, string>>;
    /** 204 and 304: whatever the route wrote, no body travels. */
    bodyless: boolean;
}

/**
 * The head of a route's answer for a transfer, or the protocol error that travels in its place: a
 * status outside 200..599, or an encoded body.
 */
export function cloudTransferHead(response: LightMyRequestResponse): ICloudTransferHead | CloudTunnelError {
    const status = response.statusCode;
    if (!Number.isInteger(status) || status < 200 || status > 599) {
        return new CloudTunnelError('instance-error', `The route answered with status ${status}, which the tunnel does not carry.`);
    }
    if (isEncoded(response.headers)) {
        return new CloudTunnelError('instance-error', 'The route answered with an encoded body, which the tunnel does not carry.');
    }
    return { status, headers: cloudRouteHeaders(response.headers, CLOUD_TRANSFER_RESPONSE_HEADERS), bodyless: isBodyless(status) };
}

/**
 * Ends the route's answer early: the stream the route writes into is gone, so a handler that sends
 * a stream stops reading its source instead of waiting for a reader that will never come.
 */
export function abandonInjectedResponse(response: LightMyRequestResponse): void {
    response.raw.res.destroy();
}

/**
 * Reads an injected request's answer (`inject` with `payloadAsStream`) into the envelope's ack.
 * The body is read while counting, and the read stops above `maxBodyBytes`: the answer is then
 * abandoned and `response-too-large` (502) travels in its place, since the route has already run.
 */
export async function readCloudResponse(response: LightMyRequestResponse, id: string, maxBodyBytes: number = CLOUD_TUNNEL_LIMITS.maxBodyBytes): Promise<ICloudMappedResponse> {
    const routeStatus = response.statusCode;
    if (!Number.isInteger(routeStatus) || routeStatus < 200 || routeStatus > 599) {
        abandonInjectedResponse(response);
        return { response: new CloudTunnelError('instance-error', `The route answered with status ${routeStatus}, which the tunnel does not carry.`).toResponse(id), outcome: 'refused', routeStatus };
    }
    if (isEncoded(response.headers)) {
        abandonInjectedResponse(response);
        return { response: new CloudTunnelError('instance-error', 'The route answered with an encoded body, which the tunnel does not carry.').toResponse(id), outcome: 'refused', routeStatus };
    }

    const chunks: Array<Buffer> = [];
    let size = 0;
    let tooLarge = false;
    for await (const chunk of response.stream()) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
        size += bytes.byteLength;
        if (size > maxBodyBytes) {
            tooLarge = true;
            break;
        }
        chunks.push(bytes);
    }
    if (tooLarge) {
        abandonInjectedResponse(response);
        return {
            response: new CloudTunnelError('response-too-large', `The answer exceeds ${maxBodyBytes} bytes; it ran, but the tunnel cannot carry it back.`).toResponse(id),
            outcome: 'too-large',
            routeStatus,
        };
    }

    const body = Buffer.concat(chunks, size);
    return {
        response: {
            id,
            status: routeStatus,
            headers: cloudResponseHeaders(response.headers),
            ...(!isBodyless(routeStatus) && body.byteLength > 0 ? { body } : {}),
        },
        outcome: 'answered',
        routeStatus,
    };
}
