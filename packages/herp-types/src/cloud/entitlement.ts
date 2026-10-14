/** The feature key of one app, `apps:<appHid>`; reserved for paid marketplace apps (plan §8.6). */
export type CloudAppFeature = `apps:${string}`;

/**
 * What an entitlement grants. cloud-api copies it from the subscribed plan: the code knows no plan
 * (plan §3.4) and tests only the keys it acts on. An absent key is not granted; a key a newer cloud
 * adds is ignored by an older core.
 */
export interface ICloudFeatures {
    /** The tunnel and the public API under `<slug>.cloud.herp.app`. */
    relay?: boolean;
    /** Requests per UTC day the relay passes on; absent means no daily cap, only the relay's abuse limits. */
    'relay.requestsPerDay'?: number;
    /** Remote UI (phase 2); reserved. */
    remoteUi?: boolean;
    /** Billable users the subscription covers. Release 1 compares, never blocks. */
    seats?: number;
    /** One flag per paid marketplace app; reserved until the first one. */
    [app: CloudAppFeature]: boolean | undefined;
}

export function cloudAppFeature(appHid: string): CloudAppFeature {
    return `apps:${appHid}`;
}

/**
 * Query of `GET /v1/instances/me/entitlements` (instance token, `aud: api`): the core reports its
 * billable users with every refresh (plan §8.1, §14). When it cannot count, it omits the report, and
 * cloud-api keeps the last value it stored.
 */
export interface ICloudUsageReport {
    /** Active human users, counted once per instance; app and service users excluded. */
    activeUsers: number;
}

/**
 * cloud-api's answer to a refresh: the signed token only. Features are read from it after
 * verification, never from a field beside it.
 */
export interface ICloudEntitlementGrant {
    token: string;
}
