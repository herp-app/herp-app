import type { IRevealOnce } from "herp-types";
import { isDefaultUserRole } from "herp-types";
import type BaseCollection from "../fields/BaseCollection.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { Populate } from "../schemas/Population.js";
import type Permission from "./Permission.js";
import type PermissionChecker from "./PermissionChecker.js";
import type Role from "../user/Role.js";
import type User from "../user/User.js";
import type SchemaBase from "../schemas/SchemaBase.js";
import type { GuardedType, OwnerField } from "./guardedTypes.js";
import _ from "lodash";
import { contentTypeOf, hidType, REVEAL_ONCE_KEY } from "herp-types";
import { IDENTITY_PERMISSION_SCHEMA, isIdentityEntry, isIdentityGrant } from "herp-types/utils";
import { hidOf } from "../utils/helper.js";
import { sensitivePaths } from "../utils/sensitiveValues.js";
import { holdsRecord, isWalkable, MAX_VALUE_DEPTH } from "../utils/valuePaths.js";
import ValidationError from "../schemas/ValidationError.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import PermissionError from "./PermissionError.js";
import PermissionService from "./PermissionService.js";
import { GUARDED_OWNER_FIELDS, isGuardedType } from "./guardedTypes.js";

/**
 * @file The rules of the guarded system entities. They say who may write such a record, which rows
 * a viewer sees and which fields stay with privileged users. The content resolver applies them on
 * every content path. An app acting as the user may write none of them, and the outbound
 * projection leaves out a populated record nested deeper than it walks. Nobody deletes the default
 * user role.
 */

/**
 * The guarded system entities: the records that carry credentials, permissions or the data
 * partition of an installation (users, roles, api keys, device sessions and tenants).
 *
 * A role grant such as `Content: all` matches these types like any other content, so the
 * entity-level create/read/update/delete permission cannot tell "edit my profile" from "give
 * myself the Admin role". This registry adds the policy the role model cannot express — who may
 * write, which rows a viewer sees and which fields stay with the privileged — and the content
 * resolver applies it on every content-API path. It holds platform rules about core entities
 * only; values that must never leave the server at all (password hashes, api-key secrets,
 * refresh tokens) are declared on the fields themselves with the `sensitive` flag.
 *
 * Privileged are administrators (an `allow` Special/admin grant) and — for users, roles and
 * tenants — holders of the delegable `System__identity: manage` permission, granted explicitly
 * (see `isIdentityGrant`). Api keys and device sessions stay with administrators: issuing a key
 * for someone is acting as them.
 *
 * Under delegation (an app acting as the user) every guarded write is refused, owner writes included.
 *
 * The outbound projection walks a read down to MAX_VALUE_DEPTH; a part nested deeper that holds a
 * populated record is left out of the answer, never passed on unprojected, and a part with no
 * record in it is kept as it is (see projectOutbound).
 *
 * A filter, a sort or a search path may not reach a value the viewer cannot read, also through a
 * list index (`rows.0.secret`) or a keyValue key (see unqueryablePaths and touchesBlocked).
 */

/** The content-API writes the registry rules on. */
export type GuardedAction = "create" | "update" | "delete";

/**
 * Who besides a privileged viewer may perform a write:
 * - `privileged`: nobody else;
 * - `owner`: also the owner of the row (a create makes the creator its owner);
 * - `nobody`: not even the privileged — the system writes these rows itself.
 */
type WritePolicy = "privileged" | "owner" | "nobody";

export interface IGuardRule {
    /** The guarded content type, `Content__system__<entity>`. */
    readonly type: GuardedType;
    /** A readable name of the rows, for refusal messages. */
    readonly label: string;
    /**
     * Where a row's owner is read from: the row is the user itself (`_hid`), or its creator
     * (`createdBy`). Taken from GUARDED_OWNER_FIELDS, which the permission checker reads for own
     * grants too; undefined means the type has no owned rows.
     */
    readonly ownerField?: OwnerField;
    /** `own`: a viewer who is not privileged lists and reads only the rows they own. */
    readonly rows: "all" | "own";
    /** Holders of `System__identity: manage` count as privileged for this type. */
    readonly identityManaged: boolean;
    /** Fields a viewer who is not privileged never receives on a row they do not own. */
    readonly readRestrictedFields: ReadonlyArray<string>;
    /** Per action, who besides the privileged may write. */
    readonly write: Readonly<Record<GuardedAction, WritePolicy>>;
    /**
     * The only fields an owner who is not privileged may change on their own row; every other
     * key of the payload is dropped. Undefined leaves the payload as it is.
     */
    readonly ownerWritableFields?: ReadonlyArray<string>;
    /**
     * Fields only the privileged write, on any row, the own included: a create by anyone else that
     * sets one is refused (see `assertPrivilegedCreate`), an update drops it, and a form shows it
     * read-only. For settings that widen what a row grants, which its owner must not grant itself.
     */
    readonly privilegedFields?: ReadonlyArray<string>;
    /** Fields whose generated value the creator receives once, in the response of the create. */
    readonly revealOnCreate?: ReadonlyArray<string>;
}

/**
 * The rule of every guarded type (see GUARDED_TYPES). Typed by that list, so the compiler refuses a
 * guarded type without a rule, a rule for a type that is not listed, and a `type` other than its key.
 */
const RULES: { readonly [K in GuardedType]: IGuardRule & { readonly type: K } } = {
    // The user directory stays readable for everyone (pickers, mentions, displays). The roles of
    // other users are the privileged's business; on their own record a user edits only the
    // profile (name, password, language, time zone, avatar) — roles, userType, email (the login
    // key) and username (the personal-role title) are written by the privileged only.
    "Content__system__users": {
        type: "Content__system__users",
        label: "users",
        ownerField: GUARDED_OWNER_FIELDS["Content__system__users"],
        rows: "all",
        identityManaged: true,
        readRestrictedFields: ["roles"],
        write: { create: "privileged", update: "owner", delete: "privileged" },
        ownerWritableFields: ["realName", "password", "language", "timezone", "avatar"],
    },
    "Content__system__roles": {
        type: "Content__system__roles",
        label: "roles",
        rows: "all",
        identityManaged: true,
        readRestrictedFields: ["permissions"],
        write: { create: "privileged", update: "privileged", delete: "privileged" },
    },
    "Content__system__tenants": {
        type: "Content__system__tenants",
        label: "tenants",
        rows: "all",
        identityManaged: true,
        readRestrictedFields: [],
        write: { create: "privileged", update: "privileged", delete: "privileged" },
    },
    // A user manages their own keys: creates them (the secret is shown once), renames and
    // revokes them. Administrators see every key row and may issue one for another user. Whether
    // a key may be used through the herp Cloud tunnel, from the internet, is theirs alone to say.
    "Content__system__userApiKeys": {
        type: "Content__system__userApiKeys",
        label: "api keys",
        ownerField: GUARDED_OWNER_FIELDS["Content__system__userApiKeys"],
        rows: "own",
        identityManaged: false,
        readRestrictedFields: [],
        write: { create: "owner", update: "owner", delete: "owner" },
        ownerWritableFields: ["label"],
        privilegedFields: ["cloudAccess"],
        revealOnCreate: ["secret"],
    },
    // Device sessions come from login and refresh; through the content API they can only be
    // revoked (deleted), by their owner or an administrator.
    "Content__system__userDevicesLoggedIn": {
        type: "Content__system__userDevicesLoggedIn",
        label: "device sessions",
        ownerField: GUARDED_OWNER_FIELDS["Content__system__userDevicesLoggedIn"],
        rows: "own",
        identityManaged: false,
        readRestrictedFields: [],
        write: { create: "nobody", update: "nobody", delete: "owner" },
    },
};

/** Who is looking at, or writing, a guarded entity. */
export interface IGuardViewer {
    readonly userHid: string;
    readonly isAdmin: boolean;
    /** Holds `System__identity: manage` explicitly (see `isIdentityGrant`); administrators always do. */
    readonly canManageIdentity: boolean;
    /** An app acting as the user (delegated request): every guarded write is refused, the owner's own included. */
    readonly delegated?: boolean;
}

/** The rule of a content type, by bundle and entity name. */
export function ruleFor(bundleName: string, entity: string): IGuardRule | undefined {
    const type = contentTypeOf(bundleName, entity);
    return isGuardedType(type) ? RULES[type] : undefined;
}

/** The rule of the type a hid names, if that type is guarded. */
export function ruleForHid(hid: string): IGuardRule | undefined {
    const type = hidType(hid);
    return isGuardedType(type) ? RULES[type] : undefined;
}

/** The delegable permission to manage users, roles and tenants. It is seeded on no role. */
export function identityManagePermission(): Permission {
    return PermissionService.getInstance().createPermission({
        label: "Manage users, roles and tenants",
        type: "allow",
        schema: IDENTITY_PERMISSION_SCHEMA,
        actions: ["manage"],
    });
}

/**
 * Whether a role makes its holder an identity manager: it holds an explicit grant (see
 * `isIdentityGrant`) and no `disallow` entry on exactly `System__identity` for `manage` or `all`
 * takes it back. Judged on the exact entries of the one role alone, like the grant itself: the
 * permission check would let a broad grant (`System: all`, here or in another role) stand in for
 * a grant the role denies. The permission names no fields and no records, so a deny narrowed to
 * either still counts as a deny.
 */
function roleManagesIdentity(role: Role): boolean {
    const entries = role?.permissions ?? [];
    return entries.some(isIdentityGrant) && !entries.some((entry) => entry.type === "disallow" && isIdentityEntry(entry));
}

/** Whether the roles make their holder an identity manager: an administrator, or a role that does (see `roleManagesIdentity`). */
function managesIdentity(roles: ReadonlyArray<Role>, isAdmin: boolean): boolean {
    return isAdmin || roles.some(roleManagesIdentity);
}

/** The viewer a user with the given roles is. */
export function viewerOf(user: User, roles: ReadonlyArray<Role>): IGuardViewer {
    const isAdmin = PermissionService.getInstance().isAdministrator(roles);
    return {
        userHid: user._hid.toString(),
        isAdmin,
        canManageIdentity: managesIdentity(roles, isAdmin),
        ...(user.actingApp !== undefined ? { delegated: true } : {}),
    };
}

/** Whether the viewer stands above the rule: an administrator, or an identity manager where the rule allows it. */
export function isPrivileged(rule: IGuardRule, viewer: IGuardViewer): boolean {
    return viewer.isAdmin || (rule.identityManaged && viewer.canManageIdentity);
}

function ownerOf(rule: IGuardRule, values: IValues | Record<string, unknown>): string {
    if (!rule.ownerField) {
        return "";
    }
    return hidOf(values[rule.ownerField]);
}

/** Whether the viewer owns the row. A rule without owners has no owned rows. */
function ownsRow(rule: IGuardRule, viewer: IGuardViewer, values: IValues | Record<string, unknown>): boolean {
    const owner = ownerOf(rule, values);
    return owner !== "" && owner === viewer.userHid;
}

/** Whether the viewer may see the row at all. */
export function canSeeRow(rule: IGuardRule, viewer: IGuardViewer, values: IValues | Record<string, unknown>): boolean {
    return rule.rows === "all" || isPrivileged(rule, viewer) || ownsRow(rule, viewer, values);
}

/**
 * The filter addition that keeps a list to the rows the viewer may see: the owner condition on
 * owner-scoped types for a viewer who is not privileged, nothing otherwise. Merge it LAST into
 * the list filter so a client condition on the owner field can only narrow it.
 */
export function rowScope(rule: IGuardRule | undefined, viewer: IGuardViewer): Record<string, { $eq: string }> {
    if (!rule || rule.rows !== "own" || !rule.ownerField || isPrivileged(rule, viewer)) {
        return {};
    }
    return { [rule.ownerField]: { $eq: viewer.userHid } };
}

function refusal(rule: IGuardRule, action: GuardedAction): PermissionError {
    const verb = action === "create" ? "Create" : action === "update" ? "Change" : "Delete";
    return new PermissionError(PermissionService.getInstance().createPermission({
        label: `${verb} ${rule.label}`,
        type: "allow",
        schema: rule.type,
        actions: [action],
    }));
}

/**
 * Whether the viewer may perform the write: the privileged always (except where nobody may), an
 * owner where the rule lets owners write. `stored` is the persisted row of an update or delete; a
 * create makes its creator the owner (see `assertOwnCreate`). Unguarded types are not judged here.
 */
export function mayWrite(rule: IGuardRule | undefined, viewer: IGuardViewer, action: GuardedAction, stored?: IValues | Record<string, unknown>): boolean {
    if (!rule) {
        return true;
    }
    // actingAppMayCheck already refuses these writes at the permission check; this keeps the guard
    // closed on its own.
    if (viewer.delegated) {
        return false;
    }
    const policy = rule.write[action];
    if (policy === "nobody") {
        return false;
    }
    // The default user role is the same role on every instance (DEFAULT_USER_ROLE_HID): apps grant
    // their users access through it, so nobody deletes it. Its permissions stay the privileged's.
    if (action === "delete" && rule.type === "Content__system__roles" && isDefaultUserRole(stored)) {
        return false;
    }
    if (isPrivileged(rule, viewer)) {
        return true;
    }
    return policy === "owner" && (action === "create" || (stored !== undefined && ownsRow(rule, viewer, stored)));
}

/** Throws a PermissionError unless the viewer may perform the write (see `mayWrite`). */
export function assertWrite(rule: IGuardRule | undefined, viewer: IGuardViewer, action: GuardedAction, stored?: IValues | Record<string, unknown>): void {
    if (rule && !mayWrite(rule, viewer, action, stored)) {
        throw refusal(rule, action);
    }
}

/**
 * A creator who is not privileged owns what they create. A payload that names another owner is
 * refused (400) rather than silently re-owned, so a client never believes it created a key for
 * someone else. The owner field is then left to the resolver's audit stamping (the acting user).
 */
export function assertOwnCreate<T extends Record<string, unknown>>(rule: IGuardRule | undefined, viewer: IGuardViewer, payload: T): T {
    if (!rule || rule.rows !== "own" || rule.ownerField !== "createdBy" || isPrivileged(rule, viewer)) {
        return payload;
    }
    const named = hidOf(payload.createdBy);
    if (named && named !== viewer.userHid) {
        throw new ValidationError({
            path: ["createdBy"],
            message: `You can only create ${rule.label} for yourself`,
            errorText: `You can only create ${rule.label} for yourself`,
            schemaName: rule.type,
        });
    }
    return _.omit(payload, ["createdBy"]) as T;
}

/** Whether a payload value sets a field: anything but nothing, `false`, an empty string or list. */
function setsField(value: unknown): boolean {
    return value !== undefined && value !== null && value !== false && value !== "" && !(Array.isArray(value) && value.length === 0);
}

/**
 * A creator who is not privileged leaves the rule's privileged fields to their default. A payload
 * that sets one is refused (400) rather than silently changed, like a payload naming another owner:
 * a client must never believe it created, say, a key the internet may use. An unset value is
 * dropped, so a form that sends its defaults keeps saving.
 */
export function assertPrivilegedCreate<T extends Record<string, unknown>>(rule: IGuardRule | undefined, viewer: IGuardViewer, payload: T): T {
    if (!rule?.privilegedFields?.length || isPrivileged(rule, viewer)) {
        return payload;
    }
    const field = rule.privilegedFields.find((name) => setsField(payload[name]));
    if (field !== undefined) {
        throw new ValidationError({
            path: [field],
            message: `Only an administrator can set ${field} on ${rule.label}`,
            errorText: `Only an administrator can set ${field} on ${rule.label}`,
            schemaName: rule.type,
        });
    }
    return _.omit(payload, rule.privilegedFields) as T;
}

/**
 * The payload an owner who is not privileged may write on their own row: only the rule's
 * owner-writable fields (and the row's `_hid`), never its privileged fields. Everything else — on
 * users the roles, the type, the email and the username — is dropped silently, so the profile form
 * keeps saving.
 */
export function ownerWritablePayload<T extends Record<string, unknown>>(rule: IGuardRule | undefined, viewer: IGuardViewer, payload: T): T {
    if (!rule || isPrivileged(rule, viewer)) {
        return payload;
    }
    const owned = rule.ownerWritableFields ? _.pick(payload, ["_hid", ...rule.ownerWritableFields]) as T : payload;
    return rule.privilegedFields?.length ? _.omit(owned, rule.privilegedFields) as T : owned;
}

/**
 * The fields of a stored row the viewer may read but not change, out of `fieldNames` (the
 * type's top-level fields): every one where the viewer may not update the row at all (another
 * user's record, a role for a viewer who is not privileged), the ones outside the rule's
 * owner-writable fields and its privileged fields on an owner's own row, none for the privileged
 * or on unguarded types.
 * Judged by the same rule data as `assertWrite` and `ownerWritablePayload`, so a form shows
 * exactly those fields read-only whose change a save would refuse or drop.
 */
export function readOnlyFields(rule: IGuardRule | undefined, viewer: IGuardViewer, stored: IValues | Record<string, unknown>, fieldNames: ReadonlyArray<string>): string[] {
    if (!rule) {
        return [];
    }
    const fields = fieldNames.filter((field) => field !== "_hid");
    if (!mayWrite(rule, viewer, "update", stored)) {
        return fields;
    }
    if (isPrivileged(rule, viewer)) {
        return [];
    }
    const writable = rule.ownerWritableFields;
    const privileged = rule.privilegedFields ?? [];
    return fields.filter((field) => privileged.includes(field) || (writable !== undefined && !writable.includes(field)));
}

function restrictedFieldsFor(rule: IGuardRule, viewer: IGuardViewer, record: Record<string, unknown>): ReadonlyArray<string> {
    if (rule.readRestrictedFields.length === 0 || isPrivileged(rule, viewer) || ownsRow(rule, viewer, record)) {
        return [];
    }
    return rule.readRestrictedFields;
}

/**
 * What projectNode answers for a value that must not leave: a document or list below the depth the
 * projection walks (MAX_VALUE_DEPTH) that holds a populated record, or a list holding one.
 * Unwalked, it could carry fields the viewer may not read, so it fails closed: its parent drops it.
 */
const OMITTED: unique symbol = Symbol("omitted");

/**
 * What projectNode answers for a value below the depth the projection walks, unwalked: left out
 * (OMITTED) when it holds a populated record (a document with a `_hid`, see holdsRecord); else the
 * value as it is. A part with no record in it is the record's own value: it is kept, since populate
 * places no record below the depth (see populateByLevel).
 */
function belowDepth(value: unknown): unknown {
    return isWalkable(value) && holdsRecord(value) ? OMITTED : value;
}

function projectNode(node: unknown, viewer: IGuardViewer, depth: number, root: boolean): unknown {
    if (Array.isArray(node)) {
        let changed = false;
        const next: unknown[] = [];
        for (const item of node) {
            // An item alone cannot go (that would leave a hole and move the rows after it): the list goes.
            const projected = depth + 1 > MAX_VALUE_DEPTH ? belowDepth(item) : projectNode(item, viewer, depth + 1, false);
            if (projected === OMITTED) {
                return OMITTED;
            }
            changed = changed || projected !== item;
            next.push(projected);
        }
        return changed ? next : node;
    }
    if (!_.isPlainObject(node)) {
        return node;
    }
    const record = node as Record<string, unknown>;
    const hid = hidOf(record._hid);
    const rule = hid ? ruleForHid(hid) : undefined;
    // A populated row the viewer may not see (another user's key or session) shrinks to its hid,
    // like a reference the viewer cannot resolve.
    if (rule && !root && !canSeeRow(rule, viewer, record)) {
        return hid;
    }
    const restricted = rule ? restrictedFieldsFor(rule, viewer, record) : [];
    let out: Record<string, unknown> | undefined;
    for (const [key, value] of Object.entries(record)) {
        if (restricted.includes(key)) {
            out = out ?? { ...record };
            delete out[key];
            continue;
        }
        const projected = depth + 1 > MAX_VALUE_DEPTH ? belowDepth(value) : projectNode(value, viewer, depth + 1, false);
        if (projected === OMITTED) {
            out = out ?? { ...record };
            delete out[key];
            continue;
        }
        if (projected !== value) {
            out = out ?? { ...record };
            out[key] = projected;
        }
    }
    return out ?? record;
}

/**
 * The outbound shape of content for a viewer, judged by type at every depth: each document whose
 * `_hid` names a guarded type loses the fields the viewer may not read (other users' roles, the
 * permissions of roles), and a populated row the viewer may not see collapses to its bare hid.
 * The root document itself is never collapsed — callers scope rows before (`rowScope`,
 * `canSeeRow`). A document or list below the depth the projection walks (MAX_VALUE_DEPTH) that
 * holds a populated record is left out, and so is a list with such an item down there: unwalked,
 * it could carry what the viewer may not read (a populateLevel of 33 placed other users' roles
 * there before populate stopped at the depth). A part down there with no record in it is kept as
 * it is. Copy-on-write: the input is never mutated, and comes back as is when nothing applies. A
 * content read applies it through `readView`, together with the role field mask.
 */
export function projectOutbound<T extends IValues>(values: T, viewer: IGuardViewer): T {
    // An administrator is privileged for every rule: nothing to project.
    if (viewer.isAdmin || !values) {
        return values;
    }
    const projected = projectNode(values, viewer, 0, true);
    // The top is at depth 0 and its items at 1, far above the depth: it is never left out itself.
    return (projected === OMITTED ? {} : projected) as T;
}

/**
 * What a viewer reads of a content record: the field mask of their roles, credentials included
 * (PermissionChecker.applyPermissionOnContent), then the guarded-entity projection
 * (`projectOutbound`). Content reads answer through this, so no read applies the one without the
 * other. Rows the viewer may not see at all are scoped out before (`rowScope`, `canSeeRow`).
 *
 * @param reader the read checker of the record's type for the viewer's roles
 * @param viewer the viewer (see `viewerOf`)
 * @param content the loaded record, as values or as an instance
 * @param args the population of the read, passed on to the field mask
 */
export function readView(reader: PermissionChecker, viewer: IGuardViewer, content: IValues | BaseCollection, args?: { populate: Populate }): IValues {
    return projectOutbound(reader.applyPermissionOnContent(content, args), viewer);
}

/**
 * The field paths (dotted) a viewer may not query on a type, neither as a filter condition nor as a
 * sort key: a value the viewer cannot read must not be learnable from which rows match or how they
 * are ordered. These are the rule's read-restricted fields for a viewer who is not privileged — on
 * every row, their own included, since a query spans all rows — and the fields the schema flags
 * `sensitive`, for everyone (administrators read those neither); a sensitive field below a
 * keyValue's items blocks the keyValue as a whole, since its keys come first (see sensitivePaths).
 * Judged by the queried type only: a field of the same name on another type (a variant's `roles`)
 * stays queryable.
 */
export function unqueryablePaths(rule: IGuardRule | undefined, viewer: IGuardViewer, schema: SchemaBase | undefined): ReadonlyArray<string> {
    const restricted = rule && !isPrivileged(rule, viewer) ? rule.readRestrictedFields : [];
    const sensitive = schema ? sensitivePaths(schema).map((path) => path.join(".")) : [];
    return [...restricted, ...sensitive];
}

/**
 * Whether a query key reaches a blocked path: the path itself, a path below it, or a document above
 * it. A blocked path names no list index, so the key is also taken without its number parts: a
 * key through a list index (`rows.0.secret`) reaches the path of the field in every item
 * (`rows.secret`).
 */
function touchesBlocked(key: string, blocked: ReadonlyArray<string>): boolean {
    const withoutIndexes = key.split(".").filter((part) => !/^\d+$/.test(part)).join(".");
    return [key, withoutIndexes].some((candidate) =>
        blocked.some((path) => candidate === path || candidate.startsWith(`${path}.`) || path.startsWith(`${candidate}.`)));
}

/** Whether a dotted path may be filtered or sorted by, given the viewer's `unqueryablePaths`. */
export function isQueryablePath(path: string, blocked: ReadonlyArray<string>): boolean {
    return !touchesBlocked(path, blocked);
}

const LOGICAL_KEYS: ReadonlyArray<string> = ["$and", "$or", "$nor"];

function blockedConditionKey(fields: unknown, blocked: ReadonlyArray<string>, depth: number): string | undefined {
    if (!_.isPlainObject(fields) || depth > MAX_VALUE_DEPTH) {
        return undefined;
    }
    for (const [key, value] of Object.entries(fields as Record<string, unknown>)) {
        if (LOGICAL_KEYS.includes(key)) {
            for (const branch of Array.isArray(value) ? value : [value]) {
                const found = blockedConditionKey(branch, blocked, depth + 1);
                if (found !== undefined) {
                    return found;
                }
            }
            continue;
        }
        if (touchesBlocked(key, blocked)) {
            return key;
        }
    }
    return undefined;
}

/**
 * Refuses (400) a client filter that has a condition on a path the viewer may not query (see
 * `unqueryablePaths`), at any `$and`/`$or` depth. Refused rather than dropped: without the
 * condition the list would answer a different question than the one asked.
 */
export function assertQueryableFilter(fields: unknown, blocked: ReadonlyArray<string>, schemaName: string): void {
    if (blocked.length === 0) {
        return;
    }
    const key = blockedConditionKey(fields, blocked, 0);
    if (key !== undefined) {
        throw new ValidationError({
            path: ["filter", "fields", key],
            message: `You cannot filter by ${key}`,
            errorText: `You cannot filter by ${key}`,
            schemaName,
        });
    }
}

/**
 * The sort without its keys on paths the viewer may not query (see `unqueryablePaths`). A sort only
 * orders the rows, so such a key is dropped and the list still answers; with no key left the sort
 * is undefined, so the store's default order applies.
 */
export function queryableSort<S extends Record<string, unknown>>(sort: S | undefined, blocked: ReadonlyArray<string>): S | undefined {
    if (!sort || blocked.length === 0) {
        return sort;
    }
    const dropped = Object.keys(sort).filter((key) => touchesBlocked(key, blocked));
    if (dropped.length === 0) {
        return sort;
    }
    const kept = _.omit(sort, dropped) as S;
    return Object.keys(kept).length > 0 ? kept : undefined;
}

/**
 * The field names a guarded row keeps from the viewer wherever such a row is nested in another
 * document (a populated author, an inlined user of a search index document): the credentials of
 * every guarded type (fields flagged `sensitive`), for everyone, and the read-restricted fields
 * (roles, permissions) for a viewer who is not privileged. `schemaOf` finds a guarded type's schema.
 */
export function nestedHiddenFieldNames(viewer: IGuardViewer, schemaOf: (type: string) => SchemaBase | undefined): ReadonlySet<string> {
    const names = new Set<string>();
    for (const rule of Object.values(RULES)) {
        const schema = schemaOf(rule.type);
        for (const path of schema ? sensitivePaths(schema) : []) {
            names.add(path[0]);
        }
        if (!isPrivileged(rule, viewer)) {
            rule.readRestrictedFields.forEach((field) => names.add(field));
        }
    }
    return names;
}

/**
 * The presentation paths of a search (highlight, facets, sort) the viewer may use: none that
 * touches a path the viewer may not query on a searched type (`unqueryablePaths`), and none that
 * names, below its first segment, a field a nested guarded row keeps from the viewer
 * (`nestedHiddenFieldNames`) — an index document written before the credential strip may still
 * inline a populated user. Dropped rather than refused: they shape the answer, not the hits.
 */
export function presentablePaths(paths: ReadonlyArray<string> | undefined, blocked: ReadonlyArray<string>, nestedHidden: ReadonlySet<string>): string[] | undefined {
    if (!paths) {
        return undefined;
    }
    return paths.filter((path) => !touchesBlocked(path, blocked) && !path.split(".").slice(1).some((segment) => nestedHidden.has(segment)));
}

/**
 * The fields of a guarded row the viewer may not read, judged by the row's hid alone: for shapes
 * other than the row itself, such as the change entries of its history, where the row is not at
 * hand. Exact for users (the owner is the row itself) and roles (no owner); the owner-scoped types
 * restrict no field — whether such a row may be seen at all is `canSeeRow`'s question.
 */
export function hiddenFieldsByHid(hid: string, viewer: IGuardViewer): ReadonlyArray<string> {
    const rule = ruleForHid(hid);
    return rule ? restrictedFieldsFor(rule, viewer, { _hid: hid }) : [];
}

/** Nobody in particular: the viewer a shared copy (a search index document) is shaped for. */
const NOBODY: IGuardViewer = { userHid: "", isAdmin: false, canManageIdentity: false };

/**
 * `values` as every viewer may see it: the read-restricted fields of each nested guarded document
 * removed and rows of owner-scoped types collapsed to their hid (see `projectOutbound`). For copies
 * that serve every viewer alike, such as the documents of a search index.
 */
export function projectForEveryone<T extends IValues>(values: T): T {
    return projectOutbound(values, NOBODY);
}

/**
 * The create response of a row with generated credentials: the masked output plus, this one
 * time, the generated values of the rule's `revealOnCreate` fields, read from the created row.
 * `_revealOnce` lists the revealed field names, so a client knows to show them now and that no
 * later read returns them.
 */
export function revealOnce(rule: IGuardRule | undefined, output: IValues, created: IValues | Record<string, unknown>): IValues & IRevealOnce {
    if (!rule?.revealOnCreate?.length || !output) {
        return output;
    }
    const revealed: IValues & IRevealOnce = { ...output };
    const fields: string[] = [];
    for (const field of rule.revealOnCreate) {
        const value = created[field];
        if (value === undefined || value === null || value === "") {
            continue;
        }
        revealed[field] = value;
        fields.push(field);
    }
    if (fields.length > 0) {
        revealed[REVEAL_ONCE_KEY] = fields;
    }
    return revealed;
}

/**
 * Records in the system log that a privileged viewer created an owner-scoped row (an api key)
 * for another user — the one way to obtain credentials that act as someone else.
 */
export function logIssuedForAnother(rule: IGuardRule | undefined, viewer: IGuardViewer, created: IValues | Record<string, unknown>): void {
    if (!rule || rule.rows !== "own") {
        return;
    }
    const owner = ownerOf(rule, created);
    if (!owner || owner === viewer.userHid) {
        return;
    }
    SystemLogMessageService.getInstance().log({
        message: `${viewer.userHid} issued ${hidOf(created._hid)} (${rule.label}) for ${owner}`,
        variant: "info",
        source: "server",
        category: "permission",
        readableOnUi: false,
    });
}
