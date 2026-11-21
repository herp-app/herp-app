import { CLOUD_METHODS, CLOUD_TRANSFER_REQUEST_HEADERS, isCloudTransferId } from 'herp-types/cloud';
import type { ICloudTransferOpen } from 'herp-types/cloud';
import { isCloudMethod, isCloudVia, readCloudHeaders, readCloudTarget } from './envelopeParser.js';
import { CloudTunnelError } from './tunnelErrors.js';

/**
 * @file The transfer parser: what arrives on the tunnel's `transfer` event, checked like an envelope
 * (envelopeParser) before anything of it reaches the REST stack. A transfer has no body, keeps the
 * transfer headers (length and ranges) and names the limits the relay holds it to.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** The transfer's id if it carries a usable one, else `''`: even a refusal echoes what it can. */
export function cloudTransferIdOf(raw: unknown): string {
    return isRecord(raw) && isCloudTransferId(raw.id) ? raw.id : '';
}

/** Checks a `transfer` event and returns it with only what the core uses; anything malformed is `envelope-invalid`. */
export function parseCloudTransferOpen(raw: unknown): ICloudTransferOpen | CloudTunnelError {
    if (!isRecord(raw)) {
        return new CloudTunnelError('envelope-invalid', 'The transfer is not an object.');
    }
    const { id, method, path, query, headers, maxBytes, maxSeconds, via, body } = raw;
    if (!isCloudTransferId(id)) {
        return new CloudTunnelError('envelope-invalid', 'The transfer id is not 22 base64url characters.');
    }
    if (!isCloudMethod(method)) {
        return new CloudTunnelError('envelope-invalid', `The method is not one of ${CLOUD_METHODS.join(', ')}.`);
    }
    if (body !== undefined) {
        return new CloudTunnelError('envelope-invalid', 'A transfer carries its body on its own socket.');
    }
    const target = readCloudTarget(path, query);
    if (target instanceof CloudTunnelError) {
        return target;
    }
    const kept = readCloudHeaders(headers, CLOUD_TRANSFER_REQUEST_HEADERS);
    if (kept instanceof CloudTunnelError) {
        return kept;
    }
    if (!isPositiveInteger(maxBytes) || !isPositiveInteger(maxSeconds)) {
        return new CloudTunnelError('envelope-invalid', 'maxBytes and maxSeconds must be positive integers.');
    }
    if (via !== undefined && !isCloudVia(via)) {
        return new CloudTunnelError('envelope-invalid', 'via is not 1 to 128 visible ASCII characters.');
    }
    const viaText = via as string | undefined;
    return {
        id,
        method,
        path: target.path,
        ...(target.query !== undefined ? { query: target.query } : {}),
        headers: kept,
        maxBytes,
        maxSeconds,
        ...(viaText !== undefined ? { via: viaText } : {}),
    };
}
