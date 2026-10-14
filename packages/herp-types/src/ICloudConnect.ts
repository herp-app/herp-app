import type { CloudInstanceId, CloudSocketNoticeCode, ICloudFeatures } from './cloud/index.js';

/**
 * @file Cloud Connect's REST surface: what the core and the web exchange over `/api/cloud/*` for the
 * System card.
 *
 * The wire protocol between a core and the cloud lives in the `herp-types/cloud` subpath; this file
 * only borrows its types, through a type-only import, so the root barrel gains no runtime value from
 * it. Paying customers are `account`s (plan §2). All dates are ISO 8601 strings.
 */

/**
 * The installation's cloud identity:
 * - `none`: never paired.
 * - `ready`: the identity record and its key file agree.
 * - `key-missing`: the key file is unreadable, typically a database copied without `data/` or another
 *   process's volume. Such a process never connects.
 * - `key-mismatch`: the key file holds another key than the record names.
 */
export type CloudConnectIdentityState = 'none' | 'ready' | 'key-missing' | 'key-mismatch';

/**
 * The entitlement:
 * - `none`: nothing granted yet.
 * - `valid`: verified, and refreshed within the last two hours.
 * - `grace`: refreshes fail but `exp` has not passed; cloud functions go on.
 * - `expired`: cloud functions stop; the installation runs on.
 * - `invalid`: what the cloud sent does not verify, or the cloud revoked the instance.
 */
export type CloudConnectEntitlementState = 'none' | 'valid' | 'grace' | 'expired' | 'invalid';

/**
 * The tunnel:
 * - `idle`: not started, or stopped with the process.
 * - `connecting`, `online`.
 * - `backoff`: waiting until `reconnectAt`.
 * - `stopped`: the relay answered `never`; the tunnel stays down until the next successful
 *   entitlement refresh or `POST /api/cloud/reconnect`. The reasons `identity` and `debug-logging`
 *   need the operator instead.
 */
export type CloudConnectTunnelState = 'idle' | 'connecting' | 'online' | 'backoff' | 'stopped';

/** Why the tunnel is not online: the relay's notice code, or one of the core's own reasons. */
export type CloudConnectTunnelReason = CloudSocketNoticeCode | 'transport' | 'heartbeat-timeout' | 'identity' | 'debug-logging';

/** Which api process of this installation runs the tunnel; several processes on one database elect one. */
export type CloudConnectOwner = 'this-process' | 'other-process' | 'none';

/** The pairing as the claim answered it, plus the operator's label. */
export interface ICloudConnectPairing {
    /** The public address `<slug>.cloud.herp.app`. */
    slug: string;
    accountId: string;
    accountName: string;
    /** The operator's name for the instance, shown in the console. */
    label: string;
    pairedAt: string;
}

export interface ICloudConnectEntitlement {
    state: CloudConnectEntitlementState;
    /** The verified features; absent while nothing verified is held. */
    features?: ICloudFeatures;
    /** The token's `exp`: cloud functions stop at this point unless a refresh succeeds. */
    validUntil?: string;
    /** The last successful refresh. */
    refreshedAt?: string;
    /** The last refresh attempt, successful or not. */
    lastAttemptAt?: string;
    /** Why the last attempt failed, for the operator. */
    lastError?: string;
}

export interface ICloudConnectTunnel {
    state: CloudConnectTunnelState;
    /** When the tunnel entered `state`. */
    since: string;
    /** In `backoff`: the next attempt. */
    reconnectAt?: string;
    reason?: CloudConnectTunnelReason;
    /** The relay's or the core's English explanation of `reason`. */
    message?: string;
    /** Envelopes being answered right now. */
    inFlight: number;
}

/** `GET /api/cloud/status`: everything the System card shows. */
export interface ICloudConnectStatus {
    /** Whether this core can take part at all; `false` refuses the claim, and nothing dials out. */
    available: boolean;
    /** Why it cannot, in readable sentences (the cloud anchor, an unreadable core version). */
    problems: Array<string>;
    identity: CloudConnectIdentityState;
    instanceId?: CloudInstanceId;
    /** Absent while not paired. */
    pairing?: ICloudConnectPairing;
    entitlement: ICloudConnectEntitlement;
    tunnel: ICloudConnectTunnel;
    owner: CloudConnectOwner;
    /** The billable users the last refresh reported; absent when counting failed. */
    activeUsers?: number;
    /** How far this core's clock is off from cloud-api's and the relay's; tokens are minted on the corrected clock. */
    clockOffsetMs: { api?: number; relay?: number };
}

/** `POST /api/cloud/claim`: pair this instance with a code from the console. */
export interface ICloudConnectClaimRequest {
    /** The pairing code, as the operator copied it. */
    code: string;
    /** The operator's name for the instance. */
    label: string;
}
