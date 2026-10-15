import type { FieldPosition } from "../general.js";

/**
 * The flat schema a `Special` grant stands for: `Special` followed by its fields, every level joined
 * with `__`. A role stores the override for created fields as `{ schema: "Special", fields:
 * ["content", "createdFields"] }`, sometimes with the dotted field `content.createdFields`, while app
 * manifests declare the literal `Special__content__createdFields`; all three name the same flag.
 *
 * The permission checker and the role editor compare a non-admin `Special` grant by this name, so it
 * covers exactly its own flag and is never matched as a pattern against other schemas. The
 * administrator grant (`fields: ["admin"]`) is the one `Special` grant that covers everything; it is
 * no flag and never compared by this name.
 */
export function specialFlagSchema(fields?: ReadonlyArray<FieldPosition>): string {
    return ["Special", ...(fields ?? []).flatMap((field) => String(field).split("."))].join("__");
}

/**
 * Whether an entry is the administrator entry by its shape, allowed or denied: the `Special` schema
 * whose first field is `admin`. The permission checker uses it to keep the entry out of the flags (a
 * denied administrator entry names no flag and denies nothing), the role editor to recognise the
 * administrator row and the permissions that name it. Whether the entry grants anything is
 * `isAdministratorGrant`.
 */
export function isAdministratorEntry(entry: { schema?: unknown; fields?: unknown }): boolean {
    return entry.schema === "Special" && Array.isArray(entry.fields) && entry.fields[0] === "admin";
}

/**
 * Whether an entry makes its holder an administrator: the administrator entry set to `allow`, the
 * grant the installation seeds on its Admin role and the one `Special` grant that covers every
 * check. Matched exactly, so no other `Special` entry and no pattern counts; set to `disallow` the
 * entry grants nothing, and an entry without a `type` (a row of the role editor) is never a grant.
 */
export function isAdministratorGrant(entry: { type?: unknown; schema?: unknown; fields?: unknown }): boolean {
    return entry.type === "allow" && isAdministratorEntry(entry);
}

/** The schema of the delegable permission to manage users, roles and tenants. */
export const IDENTITY_PERMISSION_SCHEMA = "System__identity";

/**
 * Whether an entry names identity management, allowed or denied: an entry on exactly
 * `System__identity` with the action `manage` or `all`. Matched exactly, unlike the permission
 * check, whose schema is a pattern: a broad `System: all` or `System: manage` entry, or any pattern
 * that merely matches, does not name it. The permission names no fields and no records, so an entry
 * narrowed to either still names it.
 */
export function isIdentityEntry(entry: { schema?: unknown; actions?: unknown }): boolean {
    return entry.schema === IDENTITY_PERMISSION_SCHEMA
        && Array.isArray(entry.actions)
        && entry.actions.some((action: unknown) => action === "manage" || action === "all");
}

/**
 * Whether an entry grants identity management explicitly: the identity entry set to `allow`. An
 * identity manager writes roles and can therefore give themselves the Admin role, so that must
 * never come along with a grant made for something else.
 */
export function isIdentityGrant(entry: { type?: unknown; schema?: unknown; actions?: unknown }): boolean {
    return entry.type === "allow" && isIdentityEntry(entry);
}

/**
 * The actions that grant a base action on the user's own records only: `readOwn` reads, `updateOwn`
 * updates and `deleteOwn` deletes the records the user owns. The core judges an own grant like its
 * base action narrowed to the rows whose owner field names the user (on most content `createdBy`,
 * on a user record the record itself). They are offered on Content schemas and as `allow` only;
 * `all` and the base action include them.
 */
export const OWN_ACTIONS = { readOwn: "read", updateOwn: "update", deleteOwn: "delete" } as const;

/** An action limited to the user's own records (see `OWN_ACTIONS`). */
export type OwnAction = keyof typeof OWN_ACTIONS;

/** Whether an action is limited to the user's own records (see `OWN_ACTIONS`). */
export function isOwnAction(action: unknown): action is OwnAction {
    return typeof action === "string" && Object.prototype.hasOwnProperty.call(OWN_ACTIONS, action);
}

/** The own variant of a base action (`read` gives `readOwn`), or undefined when it has none. */
export function ownActionOf(action: string): OwnAction | undefined {
    return (Object.keys(OWN_ACTIONS) as OwnAction[]).find((own) => OWN_ACTIONS[own] === action);
}
