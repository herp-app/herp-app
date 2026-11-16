import type { ICloudRequest, ICloudResponse } from './envelope.js';
import type { CloudErrorCode } from './errors.js';
import type { CloudCapability, CloudTransferOpenAnswer, ICloudTransferOpen } from './transfer.js';

/**
 * @file The tunnel's socket.io contract: event names, the handshake's `auth`, the relay's notices,
 * the heartbeat, and the typed event maps of both ends.
 */

/**
 * socket.io event names on the relay namespace, kebab-case like the core's own socket events. A peer
 * ignores events it does not know, so new ones are additive. The relay keeps socket.io's connection
 * state recovery off on this namespace: a replayed `request` would run a second time after the relay
 * already answered `instance-timeout`.
 */
export const CLOUD_SOCKET_EVENTS = {
    /** relay to core: an envelope; the core answers through the ack. */
    request: 'request',
    /**
     * relay to core: a transfer to open (transfer.ts); the core acks whether it dials the transfer
     * socket. Sent only to a core whose handshake names the capability `transfer`.
     */
    transfer: 'transfer',
    /** relay to core: the entitlement changed; fetch it now instead of at the next hourly refresh. */
    entitlementChanged: 'entitlement-changed',
    /** relay to core, right before the relay closes the socket: why, and whether to come back. */
    closing: 'closing',
    /** core to relay: liveness, load and clock. */
    heartbeat: 'heartbeat',
} as const;

/**
 * The handshake's `auth`. Pass a function (`auth: (callback) => callback(...)`) so every reconnect
 * mints a fresh token; a five-minute token outlives no backoff.
 */
export interface ICloudSocketAuth {
    /** An instance token, `aud: relay`, minted by the core for itself. */
    token: string;
    /** `CLOUD_PROTOCOL_VERSION` of the core. */
    protocol: number;
    /** What the core can do beyond the envelope (`CLOUD_CAPABILITIES`); an older core sends none. */
    capabilities?: ReadonlyArray<CloudCapability>;
}

/** Why the relay refuses a handshake or closes a tunnel. */
export type CloudSocketNoticeCode =
    | Extract<CloudErrorCode, 'token-invalid' | 'token-expired' | 'instance-revoked' | 'instance-unknown' | 'protocol-unsupported' | 'rate-limited'>
    // a newer handshake with the same identity took over the tunnel (newer: a higher token `iat`)
    | 'replaced'
    // the relay is shutting down (rolling update)
    | 'relay-shutdown';

/**
 * The relay's word on a refused handshake (`connect_error`'s `data`) or an imminent close
 * (`closing`). socket.io-client reconnects by itself after neither, so the relay says what comes next
 * and the core follows `reconnect` instead of a table of its own:
 *
 * - `token-expired`, `rate-limited`, `replaced` (with `retryAfterSeconds` 60) and `relay-shutdown`
 *   come with `backoff`. On `relay-shutdown` the core keeps answering the requests in flight on the
 *   old socket and connects anew in parallel (make before break).
 * - `token-invalid`, `instance-revoked`, `instance-unknown` and `protocol-unsupported` come with `never`.
 *
 * A notice concerns the socket it arrives on. Once make before break has given the core a new socket,
 * a notice on the old one (typically `replaced`, when the new socket registers) only closes the old
 * socket, and its `reconnect` is ignored. Only a notice on the current socket starts the backoff or
 * stops the tunnel.
 *
 * Of two handshakes with the same identity, the newer is the one whose token carries the higher
 * `iat`, and it holds the tunnel; the older hears `replaced`. A core therefore never lets the `iat` of
 * its next handshake fall below that of its last one that connected, or its own reconnect would
 * count as the older one.
 */
export interface ICloudSocketNotice {
    code: CloudSocketNoticeCode;
    /** English, for the log. */
    message: string;
    /**
     * `backoff`: reconnect with the jittered backoff. `never`: stay down until the operator acts.
     * A value the core does not know means `backoff`.
     */
    reconnect: 'backoff' | 'never';
    /** The earliest reconnect, in seconds. */
    retryAfterSeconds?: number;
    /**
     * The relay's clock, ISO 8601, on every notice: a core refused with `token-expired` corrects its
     * minting clock before the next attempt.
     */
    serverTime?: string;
}

export interface ICloudHeartbeat {
    /** The core's clock, ISO 8601; lets the relay see and report an instance's drift. */
    sentAt: string;
    /** Envelopes the core has open right now. */
    inFlight: number;
}

export interface ICloudHeartbeatAck {
    /** The relay's clock, ISO 8601; the core keeps its token-minting clock offset current with it. */
    serverTime: string;
}

/**
 * Events the relay emits and the core listens to: `Namespace<ICloudInstanceEvents, ICloudRelayEvents>`
 * on the relay, `Socket<ICloudRelayEvents, ICloudInstanceEvents>` in the core. The computed keys tie
 * the names to `CLOUD_SOCKET_EVENTS`.
 */
export interface ICloudRelayEvents {
    [CLOUD_SOCKET_EVENTS.request]: (request: ICloudRequest, ack: (response: ICloudResponse) => void) => void;
    [CLOUD_SOCKET_EVENTS.transfer]: (open: ICloudTransferOpen, ack: (answer: CloudTransferOpenAnswer) => void) => void;
    [CLOUD_SOCKET_EVENTS.entitlementChanged]: () => void;
    /** No ack: engine.io flushes queued packets before it closes, so the notice arrives before the disconnect. */
    [CLOUD_SOCKET_EVENTS.closing]: (notice: ICloudSocketNotice) => void;
}

/** Events the core emits and the relay listens to. */
export interface ICloudInstanceEvents {
    [CLOUD_SOCKET_EVENTS.heartbeat]: (heartbeat: ICloudHeartbeat, ack: (reply: ICloudHeartbeatAck) => void) => void;
}
