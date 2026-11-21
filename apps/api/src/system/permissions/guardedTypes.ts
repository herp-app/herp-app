import { CONTENT_TYPE_ROOT, typeFamilyOf, typeOfHidOrType } from "herp-types";

/**
 * @file The guarded system entities by type. They are the records that hold credentials, rights or
 * the data partition of an installation. These are users, roles, tenants, api keys and device
 * sessions. Their policy is in guardedEntities, keyed by this list. The Resolver keeps their
 * records out of request-staged values, and the security review reports on them. This module
 * imports only the hid helpers of herp-types. So the Resolver and the permission checker can use
 * it without depending on the permission services.
 */

/** The guarded content types. */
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
    return GUARDED.has(typeOfHidOrType(hidOrType));
}

/** Where the owner of a record is read from: the record itself (a user owns their user record) or its creator. */
export type OwnerField = "_hid" | "createdBy";

/**
 * The owner field of the guarded types that have owners; roles and tenants have none. The guard
 * rules (guardedEntities) take their `ownerField` from here and the permission checker reads it for
 * own grants (readOwn, updateOwn, deleteOwn), so the two never disagree on who owns a record.
 */
export const GUARDED_OWNER_FIELDS: { readonly [K in GuardedType]?: OwnerField } = {
    "Content__system__users": "_hid",
    "Content__system__userApiKeys": "createdBy",
    "Content__system__userDevicesLoggedIn": "createdBy",
};

/**
 * The field naming the owner of a record of a type, for own grants: the owner field of a guarded
 * type, `createdBy` on every other content type (and on the guarded types without owners, whose
 * writes the guard keeps with the privileged anyway), none outside content.
 */
export function ownerFieldOf(type: string): OwnerField | undefined {
    if (typeFamilyOf(type) !== CONTENT_TYPE_ROOT) {
        return undefined;
    }
    return (isGuardedType(type) ? GUARDED_OWNER_FIELDS[type] : undefined) ?? "createdBy";
}
