import type { CloudConnectErrorCode, ICloudConnectErrorBody } from 'herp-types';
import { CloudApiError } from './CloudApiClient.js';
import { CloudIdentityError } from './CloudIdentityService.js';

/**
 * @file Cloud Connect's refusals on their way to the REST routes: the core's own status (never the
 * cloud's 401 or 403, which a web client would misread), a code the System card branches on and a
 * readable sentence for the operator.
 */

/**
 * A refused Cloud Connect action, carried from the service up to the route: the status the route
 * answers, a code the System card can branch on, and a readable sentence for the operator.
 *
 * The statuses are the core's, not herp Cloud's: a cloud-side 401 or 403 is about this instance's
 * token or standing, never about the viewer, so it must not reach the web client as one (a 401 makes
 * it renew the session, a 403 reads as a missing permission).
 */
export class CloudConnectError extends Error {
    readonly statusCode: number;
    readonly code: CloudConnectErrorCode;
    readonly retryAfterSeconds?: number;

    constructor(statusCode: number, code: CloudConnectErrorCode, message: string, retryAfterSeconds?: number) {
        super(message);
        this.name = 'CloudConnectError';
        this.statusCode = statusCode;
        this.code = code;
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public toBody(): ICloudConnectErrorBody {
        return { message: this.message, code: this.code, readableOnUi: false };
    }
}

/** What the operator was doing, for the sentence. */
export type CloudConnectAction = 'pair' | 'disconnect';

/**
 * Turns what a call to herp Cloud threw into a `CloudConnectError`: the cloud's refusals by code,
 * then by status; no answer is `cloud-unreachable`; an answer that is none `answer-invalid`.
 */
export function cloudConnectErrorOf(error: unknown, action: CloudConnectAction): CloudConnectError {
    if (error instanceof CloudConnectError) {
        return error;
    }
    if (error instanceof CloudIdentityError) {
        return new CloudConnectError(409, 'identity', error.message);
    }
    if (!(error instanceof CloudApiError)) {
        return new CloudConnectError(500, 'internal-error', `The instance could not ${action === 'pair' ? 'be paired' : 'be disconnected'}: ${(error as Error)?.message ?? String(error)}`);
    }
    if (error.status === undefined) {
        return new CloudConnectError(503, 'cloud-unreachable', `herp Cloud cannot be reached: ${error.message} Try again later.`);
    }
    switch (error.code) {
        case 'pairing-code-invalid':
            return new CloudConnectError(400, error.code, 'The pairing code is unknown, expired or already used. Create a new one in the herp Cloud console.');
        case 'request-invalid':
            return new CloudConnectError(400, error.code, `herp Cloud refused the request as malformed: ${error.message}`);
        case 'token-expired':
            return new CloudConnectError(502, error.code, "herp Cloud refused this server's token as outside its time window. Check the server's clock.");
        case 'token-invalid':
        case 'forbidden':
            return new CloudConnectError(502, error.code, `herp Cloud did not accept this instance's token: ${error.message}`);
        case 'instance-revoked':
            return new CloudConnectError(409, error.code, 'herp Cloud has revoked this instance. Ask herp Cloud support to reinstate it.');
        case 'instance-already-paired':
            return new CloudConnectError(409, error.code, 'herp Cloud holds this instance with another key or for another account. Disconnect it in the herp Cloud console first, then pair again.');
        case 'instance-unknown':
            return new CloudConnectError(409, error.code, 'herp Cloud does not know this instance.');
        case 'protocol-unsupported':
            return new CloudConnectError(409, error.code, "herp Cloud no longer serves this core's protocol version. Update the core first.");
        case 'rate-limited':
            return new CloudConnectError(429, error.code, 'herp Cloud asks to wait a moment before the next try.', error.retryAfterSeconds);
        default:
            break;
    }
    if (error.status === 429) {
        return new CloudConnectError(429, error.code ?? 'rate-limited', 'herp Cloud asks to wait a moment before the next try.', error.retryAfterSeconds);
    }
    if (error.status >= 500) {
        return new CloudConnectError(503, error.code ?? 'service-unavailable', `herp Cloud is unavailable right now (${error.message}). Try again later.`, error.retryAfterSeconds);
    }
    if (error.status >= 200 && error.status < 300) {
        return new CloudConnectError(502, 'answer-invalid', error.message);
    }
    return new CloudConnectError(502, error.code ?? 'answer-invalid', `herp Cloud refused to ${action === 'pair' ? 'pair' : 'disconnect'} the instance (${error.status}): ${error.message}`);
}
