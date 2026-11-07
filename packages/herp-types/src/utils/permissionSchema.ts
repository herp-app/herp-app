import type { FieldPosition } from "../general.js";
import { typeFamilyOf } from "../hid/index.js";

/**
 * @file Shared rules for the `schema` of role permissions, used alike by the core's permission
 * checker and the role editor: which schemas a grant covers, the `Special` flags, the
 * administrator, identity and Cloud Connect entries, the own actions, and what an app acting as a
 * user may still be granted.
 */

/** A grant schema written as plain name segments, without any pattern syntax. */
const PLAIN_GRANT_SCHEMA = /^[A-Za-z0-9_-]+$/;

/**
 * Whether a role entry's `schema` covers a checked schema: the schema it names and everything
 * below it by whole `__` segments. `Content` covers every `Content__…`, `Content__ordermanagement`
 * the entities of that bundle, and `Content__ordermanagement__calculation` that entity alone —
 * never `Content__ordermanagement__calculationResult`, which merely begins with the same letters,
 * just as `Form` never covers `FormCollaboration` and `Asset` never `AssetType`. A grant ending in
 * `__` covers what follows it. The execute chain of workflows
 * (`Workflow__<bundle>__<name>[__<trigger>]`) and the module hierarchies (`Version`, `Comment`) are
 * read the same way.
 *
 * A schema written as a regular expression (the role editor accepts one, e.g. `Content__his.*`) is
 * anchored alike: it has to match from the start of the checked schema to the end of one of its
 * segments, and reaches into a segment only where it says so (`.*`). A pattern that is no regular
 * expression throws, as `new RegExp` does.
 *
 * `Special` entries are no patterns: callers compare them by `specialFlagSchema` before.
 */
export function grantSchemaCovers(grantSchema: string, checkedSchema: string): boolean {
    if (PLAIN_GRANT_SCHEMA.test(grantSchema)) {
        return checkedSchema === grantSchema
            || checkedSchema.startsWith(grantSchema.endsWith("__") ? grantSchema : `${grantSchema}__`);
    }
    // Compiled on its own first, so a pattern can never close the group it is wrapped in.
    const pattern = new RegExp(grantSchema);
    return new RegExp(`^(?:${pattern.source})(?:$|__|(?<=__))`).test(checkedSchema);
}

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
 * Whether an entry names `manage` on exactly `schema`, allowed or denied: the schema compared as a
 * string, and the action `manage` or `all`. The shared rule of the permissions that only an
 * explicit grant may give.
 */
function namesManageExactly(entry: { schema?: unknown; actions?: unknown }, schema: string): boolean {
    return entry.schema === schema
        && Array.isArray(entry.actions)
        && entry.actions.some((action: unknown) => action === "manage" || action === "all");
}

/**
 * Whether an entry names identity management, allowed or denied: an entry on exactly
 * `System__identity` with the action `manage` or `all`. Matched exactly, unlike the permission
 * check, whose schema is a pattern: a broad `System: all` or `System: manage` entry, or any pattern
 * that merely matches, does not name it. The permission names no fields and no records, so an entry
 * narrowed to either still names it.
 */
export function isIdentityEntry(entry: { schema?: unknown; actions?: unknown }): boolean {
    return namesManageExactly(entry, IDENTITY_PERMISSION_SCHEMA);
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
 * The schema of herp Cloud Connect: `read` shows its state and is implied by a `System` read grant
 * like any other System permission; `manage` pairs, disconnects and reconnects the instance and is
 * granted only explicitly (`isCloudManageGrant`).
 */
export const CLOUD_PERMISSION_SCHEMA = "System__cloud";

/**
 * Whether an entry names Cloud Connect management, allowed or denied: an entry on exactly
 * `System__cloud` with the action `manage` or `all`, matched like `isIdentityEntry`, so a broad
 * `System: all` entry or a pattern that merely matches does not name it.
 */
export function isCloudManageEntry(entry: { schema?: unknown; actions?: unknown }): boolean {
    return namesManageExactly(entry, CLOUD_PERMISSION_SCHEMA);
}

/**
 * Whether an entry grants Cloud Connect management explicitly: the entry set to `allow`. Pairing
 * makes the installation reachable from the internet under an account outside it, so that must
 * never come along with a grant made for something else. A role holds it when it has such an entry
 * and no `disallow` entry that `isCloudManageEntry` recognises; administrators always do.
 */
export function isCloudManageGrant(entry: { type?: unknown; schema?: unknown; actions?: unknown }): boolean {
    return entry.type === "allow" && isCloudManageEntry(entry);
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

/**
 * What an app acting as a user (a delegated request: the user's token forwarded by the core and
 * signed by the app) may still be granted, by the root of the checked schema (its first `__`
 * segment): every action on the user's data and the reads of the configuration that shapes it.
 * Everything else is administration — identities, the instance (`System…`, `Configuration`,
 * `SearchIndex`), apps, the `Special` grants, every configuration write and the curation of
 * vocabularies — and is never granted to such a request, whatever its roles hold. Fail-closed: a
 * root or action not listed is administration. Own actions count as their base action.
 */
export const ACTING_APP_ACTIONS: Readonly<Record<string, ReadonlyArray<string>>> = {
    Content: ["read", "create", "update", "delete", "bulkOperations"],
    Asset: ["read", "create", "update", "delete"],
    Comment: ["read", "create", "update", "delete"],
    Version: ["read", "reconstruct"],
    Notification: ["read", "create", "update", "delete"],
    WorkflowTask: ["read", "update"],
    FormCollaboration: ["read", "join", "change"],
    Context: ["use"],
    Vocabulary: ["extend"],
    Workflow: ["read", "execute"],
    Timeline: ["read"],
    Bundle: ["read"], Entity: ["read"], Field: ["read"], FieldWidget: ["read"], FieldWidgetType: ["read"], AssetType: ["read"],
    Form: ["read"], View: ["read"], Display: ["read"], Layout: ["read"], LayoutEmbedded: ["read"], Dashboard: ["read"],
    Menu: ["read"], Persona: ["read"],
};

/** The actions ACTING_APP_ACTIONS lists for a root, or undefined for a root it does not list (own keys only). */
function actingAppActionsOf(root: string): ReadonlyArray<string> | undefined {
    return Object.prototype.hasOwnProperty.call(ACTING_APP_ACTIONS, root) ? ACTING_APP_ACTIONS[root] : undefined;
}

/** The root of a schema: its type family (`Content` of `Content__crm__notes`), or the whole schema when it has none (`Form`). */
function rootOf(schema: string): string {
    return typeFamilyOf(schema) ?? schema;
}

/** Whether an app acting as a user may pass a check of `actions` on `schema` (see ACTING_APP_ACTIONS). A check naming no action, and every `Special` flag, is refused. */
export function isActingAppCheck(schema: string, actions: ReadonlyArray<string>): boolean {
    const allowed = actingAppActionsOf(rootOf(schema));
    return allowed !== undefined && actions.length > 0
        && actions.every((action) => allowed.includes(isOwnAction(action) ? OWN_ACTIONS[action] : action));
}

/** Whether a role entry can grant an acting app anything: a plain schema whose root ACTING_APP_ACTIONS lists, or a pattern (judged check by check). `Special` (the administrator included), `System` (identity, Cloud Connect), `App`, … cannot. */
export function isActingAppEntry(entry: { schema?: unknown }): boolean {
    if (typeof entry.schema !== "string") {
        return false;
    }
    return !PLAIN_GRANT_SCHEMA.test(entry.schema) || actingAppActionsOf(rootOf(entry.schema)) !== undefined;
}
