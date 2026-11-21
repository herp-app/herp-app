/**
 * @file What an entitlement grants an instance: the cloud feature keys, the usage report a core
 * sends with each refresh, and the grant cloud-api answers with.
 */

/** The feature key of one app, `apps:<appHid>`. Reserved for paid marketplace apps. */
export type CloudAppFeature = `apps:${string}`;

/**
 * What an entitlement grants. cloud-api copies it from the subscribed plan. The code knows no plan
 * names and tests only the keys it acts on. An absent key is not granted. An older core ignores a
 * key that a newer cloud adds.
 */
export interface ICloudFeatures {
    /** The tunnel and the public API under `<slug>.cloud.herp.app`. */
    relay?: boolean;
    /** Requests per UTC day the relay passes on; absent means no daily cap, only the relay's abuse limits. */
    'relay.requestsPerDay'?: number;
    /** Transfers open at once (transfer.ts); 0 switches the transfer channel off. */
    'relay.transfersAtOnce'?: number;
    /** The largest file one transfer moves, in MiB. */
    'relay.transferMaxMiB'?: number;
    /** The longest one transfer may take, in minutes. */
    'relay.transferMaxMinutes'?: number;
    /** Remote UI. Reserved, not built yet. */
    remoteUi?: boolean;
    /** Billable users the subscription covers. For now the count is only compared and never blocks. */
    seats?: number;
    /** One flag per paid marketplace app; reserved until the first one. */
    [app: CloudAppFeature]: boolean | undefined;
}

export function cloudAppFeature(appHid: string): CloudAppFeature {
    return `apps:${appHid}`;
}

/**
 * Query of `GET /v1/instances/me/entitlements` (instance token, `aud: api`): the core reports its
 * billable users with every refresh. When it cannot count, it omits the report, and cloud-api
 * keeps the last value it stored.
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
