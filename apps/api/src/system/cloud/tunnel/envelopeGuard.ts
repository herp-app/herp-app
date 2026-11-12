import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { CloudErrorCode } from 'herp-types/cloud';

/**
 * @file The envelope guard: tells the requests the tunnel injected from every other request, so the
 * REST stack applies the tunnel's rules (api/rest/plugins/cloudEnvelope.ts) to exactly these. A
 * ticket per envelope and a random per-process marker; a forged or stale mark is refused, never
 * served as an ordinary request.
 */

/**
 * The header that marks a request the tunnel injected. Not in `CLOUD_REQUEST_HEADERS`, so no
 * envelope can carry it; the guard strips it from every request before any other hook runs.
 */
export const CLOUD_ENVELOPE_HEADER = 'x-herp-cloud-envelope';

/**
 * The remote address of every injected request: TEST-NET-1 (RFC 5737), which no real peer has.
 * Tunnel traffic so never looks local, and a request from it without a valid mark is refused.
 */
export const CLOUD_TUNNEL_REMOTE_ADDRESS = '192.0.2.1';

/** One envelope on its way through the REST stack. */
export interface ICloudEnvelopeContext {
    /** The relay's correlation id. */
    readonly id: string;
    /** The api key the Bearer bridge signed with. */
    readonly keyId: string;
    /** The central service the envelope comes from; absent for a consumer's request. */
    readonly via?: string;
    /**
     * The app (its safe name) a public prefix routed the envelope to; only that app's api proxy
     * route may answer it. Absent for an envelope to the core's own routes.
     */
    readonly app?: string;
    /** The caller, once the guard let it through to the route. */
    userHid?: string;
    /** The guard's own refusal, when it answered in place of the route. */
    refusal?: CloudErrorCode;
}

/** An open envelope: the header its injected request carries, until `close`. */
export interface ICloudEnvelopeTicket {
    readonly header: string;
    readonly context: ICloudEnvelopeContext;
    close(): void;
}

/** How the guard reads a request: an ordinary one, a tunnelled one, or one to refuse. */
export type CloudEnvelopeAdmission =
    | { readonly kind: 'local' }
    | { readonly kind: 'tunnel'; readonly context: ICloudEnvelopeContext }
    | { readonly kind: 'refused' };

const LOCAL: CloudEnvelopeAdmission = { kind: 'local' };
const REFUSED: CloudEnvelopeAdmission = { kind: 'refused' };

/**
 * Tells the requests the tunnel injected from every other request, for the REST stack's envelope
 * guard (api/rest/plugins/cloudEnvelope.ts).
 *
 * The envelope handler opens a ticket per envelope; its injected request carries
 * `<process marker>.<ticket>` in `CLOUD_ENVELOPE_HEADER`. The marker is random per process and never
 * leaves it. Knowing it would only add restrictions, but the guard fails closed all the same: a
 * request that carries the header with anything but an open ticket, or comes from the tunnel's
 * address without one, is refused rather than served as an ordinary request.
 */
class CloudEnvelopeGuard {
    private static instance: CloudEnvelopeGuard;

    private readonly _marker = Buffer.from(randomBytes(32).toString('base64url'), 'ascii');
    private readonly _open = new Map<string, ICloudEnvelopeContext>();

    public static getInstance(): CloudEnvelopeGuard {
        if (!CloudEnvelopeGuard.instance) {
            CloudEnvelopeGuard.instance = new CloudEnvelopeGuard();
        }
        return CloudEnvelopeGuard.instance;
    }

    /** Envelopes open right now. */
    public get openCount(): number {
        return this._open.size;
    }

    /** Opens a ticket for one envelope; close it once its injected request has settled. */
    public open(context: ICloudEnvelopeContext): ICloudEnvelopeTicket {
        const ticket = randomUUID();
        this._open.set(ticket, context);
        return {
            header: `${this._marker.toString('ascii')}.${ticket}`,
            context,
            close: () => {
                this._open.delete(ticket);
            },
        };
    }

    /**
     * Reads a request's mark. `header` is the raw value of `CLOUD_ENVELOPE_HEADER`, `remoteAddress`
     * the peer's address. The marker is compared in constant time, and only after its length,
     * since `timingSafeEqual` throws on buffers of different lengths.
     */
    public admit(header: string | Array<string> | undefined, remoteAddress: string | undefined): CloudEnvelopeAdmission {
        if (header === undefined) {
            return remoteAddress === CLOUD_TUNNEL_REMOTE_ADDRESS ? REFUSED : LOCAL;
        }
        if (typeof header !== 'string' || remoteAddress !== CLOUD_TUNNEL_REMOTE_ADDRESS) {
            return REFUSED;
        }
        const dot = header.indexOf('.');
        if (dot < 0) {
            return REFUSED;
        }
        const marker = Buffer.from(header.slice(0, dot), 'utf8');
        if (marker.length !== this._marker.length || !timingSafeEqual(marker, this._marker)) {
            return REFUSED;
        }
        const context = this._open.get(header.slice(dot + 1));
        return context ? { kind: 'tunnel', context } : REFUSED;
    }
}

export default CloudEnvelopeGuard;
