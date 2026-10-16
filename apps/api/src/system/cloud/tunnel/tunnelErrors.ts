import { CLOUD_ERROR_STATUS } from 'herp-types/cloud';
import type { CloudErrorCode, ICloudErrorBody, ICloudResponse } from 'herp-types/cloud';

/**
 * @file The tunnel's refusals as protocol errors: a code from `herp-types/cloud` with its status and
 * `Retry-After`, answered in the shape the relay and every consumer already know from the relay.
 */

/**
 * A refusal of the tunnel, with its protocol code (`CloudErrorCode`). The status follows the code
 * (`CLOUD_ERROR_STATUS`), so the relay and every consumer read the core's refusals the way they
 * read the relay's own. The message is English, for logs and developers, and never carries a
 * credential or a payload.
 */
export class CloudTunnelError extends Error {
    readonly code: CloudErrorCode;
    readonly status: number;
    /** Sent as `Retry-After`, in whole seconds. */
    readonly retryAfterSeconds?: number;

    constructor(code: CloudErrorCode, message: string, retryAfterSeconds?: number) {
        super(message);
        this.name = 'CloudTunnelError';
        this.code = code;
        this.status = CLOUD_ERROR_STATUS[code];
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public toBody(): ICloudErrorBody {
        return { code: this.code, message: this.message };
    }

    /** The headers that go with the body. */
    public headers(): Record<'content-type', string> & Partial<Record<'retry-after', string>> {
        return {
            'content-type': 'application/json; charset=utf-8',
            ...(this.retryAfterSeconds !== undefined ? { 'retry-after': String(this.retryAfterSeconds) } : {}),
        };
    }

    /** The refusal as the ack of envelope `id`. */
    public toResponse(id: string): ICloudResponse {
        return { id, status: this.status, headers: this.headers(), body: Buffer.from(JSON.stringify(this.toBody()), 'utf8') };
    }
}
