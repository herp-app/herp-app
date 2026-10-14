/**
 * The guarded system entities by type: the records that carry credentials, permissions or the data
 * partition of an installation (users, roles, tenants, api keys and device sessions). Their policy
 * is in guardedEntities, keyed by this list; the Resolver keeps their records out of request-staged
 * values and the security review reports on them. This module has no imports, so the Resolver can
 * use it without depending on the permission services.
 */
export const GUARDED_TYPES = [
    "Content__system__users",
    "Content__system__roles",
    "Content__system__tenants",
    "Content__system__userApiKeys",
    "Content__system__userDevicesLoggedIn",
] as const;

/** A guarded content type, `Content__system__<entity>`. */
export type GuardedType = (typeof GUARDED_TYPES)[number];

const GUARDED: ReadonlySet<string> = new Set(GUARDED_TYPES);

/** Whether a type (`Content__<bundle>__<entity>`) is guarded. */
export function isGuardedType(type: string): type is GuardedType {
    return GUARDED.has(type);
}

/** Whether a hid or a type name names a guarded type: the type is the part before the first dot. */
export function namesGuardedType(hidOrType: string): boolean {
    return GUARDED.has(hidOrType.split(".")[0]);
}
