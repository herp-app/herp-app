import type { CloudErrorCode, CloudInstanceId, CloudSocketNoticeCode, ICloudFeatures } from './cloud/index.js';

/**
 * @file Cloud Connect's REST surface: what the core and the web exchange over `/api/cloud/*` for the
 * System card.
 *
 * The wire protocol between a core and the cloud lives in the `herp-types/cloud` subpath; this file
 * only borrows its types, through a type-only import, so the root barrel gains no runtime value from
 * it. Paying customers are `account`s. All dates are ISO 8601 strings.
 */

/**
 * The installation's cloud identity:
 * - `none`: never paired.
 * - `ready`: the identity record and its key file agree.
 * - `key-missing`: the key file is unreadable. The key lives outside the backed-up data
 *   (`cloud.keyPath`), so a restored or copied installation lands here and never connects. After the
 *   operator disconnected the instance in herp Cloud, `DELETE /api/cloud/claim` forgets the
 *   pairing locally, and a new pairing code pairs it again under the same instance id with a new key.
 * - `key-mismatch`: the key file holds another key than the record names.
 */
export type CloudConnectIdentityState = 'none' | 'ready' | 'key-missing' | 'key-mismatch';

/**
 * The entitlement:
 * - `none`: nothing granted yet.
 * - `valid`: verified, and refreshed within the last two hours.
 * - `grace`: refreshes fail but `exp` has not passed; cloud functions go on.
 * - `expired`: cloud functions stop; the installation runs on.
 * - `invalid`: the grant held no longer verifies, or the cloud revoked the instance. A fresh grant
 *   that does not verify is refused (`lastError`) and leaves the one held in force.
 */
export type CloudConnectEntitlementState = 'none' | 'valid' | 'grace' | 'expired' | 'invalid';

/**
 * The tunnel:
 * - `idle`: not started, or stopped with the process.
 * - `connecting`, `online`.
 * - `backoff`: waiting until `reconnectAt`.
 * - `disconnecting`: the operator disconnects the instance. The tunnel closes before the cloud is
 *   told, and notices arriving meanwhile are ignored.
 * - `stopped`: the relay answered `never`, or the core refuses to dial. After `token-invalid` and
 *   `instance-revoked` the tunnel comes back with the next successful entitlement refresh. For
 *   `protocol-unsupported`, `identity` and `debug-logging` it stays down until the operator acts.
 *   After `instance-unknown` (the cloud no longer knows the instance) the pairing is kept; it is
 *   forgotten when the operator disconnects, or when the cloud repeats the answer over a day.
 *   With reason `disabled` the operator switched the tunnel off: the pairing and the entitlement go
 *   on, but nothing of the instance is reachable from outside until it is switched on again.
 */
export type CloudConnectTunnelState = 'idle' | 'connecting' | 'online' | 'backoff' | 'disconnecting' | 'stopped';

/** Why the tunnel is not online: the relay's notice code, or one of the core's own reasons. */
export type CloudConnectTunnelReason = CloudSocketNoticeCode | 'transport' | 'heartbeat-timeout' | 'identity' | 'debug-logging' | 'disabled';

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
    /** The operator's switch (`PUT /api/cloud/tunnel`); on unless switched off. */
    enabled: boolean;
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
    /**
     * Readable sentences for the operator: why the core cannot take part (the cloud anchor, an
     * unreadable core version), and what is off while it does (a development anchor, a cloud clock
     * beyond `CLOUD_MAX_CLOCK_OFFSET_MS`).
     */
    problems: Array<string>;
    /**
     * Whether the viewer may pair, disconnect and reconnect: an administrator, or a role granting
     * `System__cloud: manage` explicitly (`isCloudManageGrant`) that no deny takes back.
     */
    canManage: boolean;
    identity: CloudConnectIdentityState;
    instanceId?: CloudInstanceId;
    /** Absent while not paired. */
    pairing?: ICloudConnectPairing;
    entitlement: ICloudConnectEntitlement;
    tunnel: ICloudConnectTunnel;
    /** The billable users the last refresh reported; absent when counting failed. */
    activeUsers?: number;
    /** How far this core's clock is off from cloud-api's and the relay's; tokens are minted on the corrected clock. */
    clockOffsetMs: { api?: number; relay?: number };
}

/**
 * `POST /api/cloud/claim`: pair this instance with a code from the console. Both values are trimmed
 * and then need 1 to `CLOUD_PAIRING_CODE_MAX_LENGTH` and `CLOUD_CLAIM_LABEL_MAX_LENGTH` characters.
 */
export interface ICloudConnectClaimRequest {
    /** The pairing code, as the operator copied it. */
    code: string;
    /** The operator's name for the instance, shown in the console. */
    label: string;
}

/** `PUT /api/cloud/tunnel`: whether the instance opens its tunnel, so it is reachable from outside. */
export interface ICloudConnectTunnelRequest {
    enabled: boolean;
}

/**
 * Why a Cloud Connect action was refused: herp Cloud's own code, passed on from its answer, or one of
 * the core's:
 * - `input-invalid`: the code or label is empty or too long;
 * - `unavailable`: the core cannot take part (`ICloudConnectStatus.problems` says why);
 * - `already-paired`, `not-paired`: the action does not fit the pairing as it is;
 * - `identity`: the instance key is missing or another key lies in its place;
 * - `busy`: another pairing, disconnect or reconnect is under way;
 * - `cloud-unreachable`: herp Cloud did not answer;
 * - `answer-invalid`: herp Cloud answered with something that is no answer to the call.
 */
export type CloudConnectErrorCode =
    | CloudErrorCode
    | 'input-invalid'
    | 'unavailable'
    | 'already-paired'
    | 'not-paired'
    | 'identity'
    | 'busy'
    | 'cloud-unreachable'
    | 'answer-invalid';

/**
 * The body of a refused Cloud Connect action. `readableOnUi` is false: the System card shows the
 * message in place rather than in the message bar. A 429 or 503 carries `Retry-After`.
 */
export interface ICloudConnectErrorBody {
    message: string;
    code: CloudConnectErrorCode;
    readableOnUi: false;
}
