import type { CloudConnectTunnelState, ICloudConnectStatus } from "herp-core";
import type { IValues } from "herp-types";
import { CLOUD_CLAIM_LABEL_MAX_LENGTH } from "herp-core/cloud";

/**
 * @file The card's view of `GET /api/cloud/status`: the query key, how often it asks again, the
 * public address of a paired instance, and the readable labels of the tunnel's and the entitlement's
 * states, kept apart from the card so the render spec can drive them.
 */

/** The query key of `GET /api/cloud/status`, shared by the card and whatever answers its actions. */
export const CLOUD_STATUS_QUERY = "/cloud/status";

/**
 * The domain the public addresses live under (`<slug>.cloud.herp.app`). The status carries only the
 * slug and the anchor names no public domain, so the card assumes herp Cloud's own; a development
 * relay serves under a domain of its own, and the status says that a development anchor is in use.
 */
export const CLOUD_PUBLIC_DOMAIN = "cloud.herp.app";

/** While the tunnel is on its way somewhere, the card looks again soon; otherwise once a minute. */
const MOVING_TUNNEL_STATES: ReadonlyArray<CloudConnectTunnelState> = ["connecting", "backoff", "disconnecting"];

/** Tunnel states in which an operator's "reconnect now" can change anything. */
const RECONNECTABLE_TUNNEL_STATES: ReadonlyArray<CloudConnectTunnelState> = ["idle", "backoff", "stopped"];

/** The pairing as the card names it: the tunnel's `never` reasons decide between the three paired ones. */
export type CloudPairingState = "not-paired" | "paired" | "unknown" | "revoked";

/** What the viewer can do on the card right now. */
export interface ICloudCardActions {
    pair: boolean;
    reconnect: boolean;
    disconnect: boolean;
    /** The switch whether the instance is reachable from outside (`PUT /api/cloud/tunnel`). */
    tunnel: boolean;
}

/** A tenant as far as the card reads it. */
export interface ICloudCardTenant extends IValues {
    title?: string;
    createdAt?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The status, or null when the answer is none. With `cloud.enabled` off the route does not exist,
 * and in production the static plugin answers an unknown /api path with the web app's index.html
 * (200, text). Only an object with the status's own parts counts as an answer.
 */
export function cloudStatusOf(answer: unknown): ICloudConnectStatus | null {
    if (!isRecord(answer) || typeof answer.available !== "boolean" || !Array.isArray(answer.problems)) {
        return null;
    }
    if (!isRecord(answer.tunnel) || !isRecord(answer.entitlement)) {
        return null;
    }
    return answer as unknown as ICloudConnectStatus;
}

/** How often the card asks again: soon while the tunnel moves, rarely while it rests, never without Cloud Connect. */
export function cloudStatusRefetchInterval(status: ICloudConnectStatus | null | undefined): number | false {
    if (!status) {
        return false;
    }
    return MOVING_TUNNEL_STATES.includes(status.tunnel.state) ? 10_000 : 60_000;
}

export function cloudPairingStateOf(status: ICloudConnectStatus): CloudPairingState {
    if (!status.pairing) {
        return "not-paired";
    }
    if (status.tunnel.reason === "instance-unknown") {
        return "unknown";
    }
    if (status.tunnel.reason === "instance-revoked") {
        return "revoked";
    }
    return "paired";
}

/**
 * The actions that can work in this state, for a viewer who manages Cloud Connect:
 * - pair: not paired, and the core can take part;
 * - reconnect: paired with a usable key while the tunnel is not up or on its way up;
 * - disconnect: paired and not disconnecting already. Without the key the pairing is only forgotten
 *   locally, which works whatever else is missing; with a foreign key in its place, it cannot.
 * - tunnel: paired and not disconnecting; the core only stores the switch, so nothing else stops it.
 */
export function cloudCardActionsOf(status: ICloudConnectStatus): ICloudCardActions {
    const paired = !!status.pairing;
    if (!status.canManage) {
        return { pair: false, reconnect: false, disconnect: false, tunnel: false };
    }
    return {
        pair: !paired && status.available,
        reconnect: paired && status.available && status.identity === "ready" && RECONNECTABLE_TUNNEL_STATES.includes(status.tunnel.state),
        disconnect: paired && status.tunnel.state !== "disconnecting" && (status.identity === "key-missing" || status.available),
        tunnel: paired && status.tunnel.state !== "disconnecting",
    };
}

/**
 * Cuts to the label limit. The api counts code points and the form's length check UTF-16 units, so
 * the cut keeps within the stricter of the two, and never splits a character.
 */
function withinLabelLimit(value: string): string {
    let cut = "";
    for (const character of value) {
        if (cut.length + character.length > CLOUD_CLAIM_LABEL_MAX_LENGTH) {
            break;
        }
        cut += character;
    }
    return cut.trim();
}

/** Creation time in ms; a tenant without one sorts last, so it never passes for the oldest. */
function createdAtOf(tenant: ICloudCardTenant): number {
    const time = tenant.createdAt ? Date.parse(tenant.createdAt) : NaN;
    return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

/**
 * The instance name the pairing form suggests: the default tenant's title — the oldest tenant, the
 * one the api falls back to for a request that names none — or else the host name. The tenant list
 * comes sorted by its last change, so the oldest is looked for here.
 */
export function suggestedInstanceName(tenants: ReadonlyArray<ICloudCardTenant> | undefined, hostname: string): string {
    const oldest = [...(tenants ?? [])].sort((a, b) => {
        const left = createdAtOf(a);
        const right = createdAtOf(b);
        return left === right ? 0 : left < right ? -1 : 1;
    })[0];
    const title = typeof oldest?.title === "string" ? oldest.title.trim() : "";
    return withinLabelLimit(title || hostname.trim());
}
