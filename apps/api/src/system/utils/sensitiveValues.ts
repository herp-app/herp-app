import type { IValues } from "../fields/BaseCollection.js";
import type { IField } from "../fields/Field.js";
import type { FieldPath } from "../schemas/ISchema.js";
import type SchemaBase from "../schemas/SchemaBase.js";
import type User from "../user/User.js";
import type { IPresentUser } from "herp-types";
import { hidType } from "herp-types";
import SchemaService from "../schemas/SchemaService.js";
import { eachFieldDeep } from "../schemas/SchemaUtils.js";
import { expandPath, isWalkable, MAX_VALUE_DEPTH, withoutPaths } from "./valuePaths.js";
import _ from "lodash";

/**
 * Credentials never leave the core.
 *
 * A field flagged `sensitive` (a password hash, an api-key secret, a refresh-token digest) is stored
 * and set as usual, but no outbound copy carries it: not a read, not a list, not a populated
 * reference, not the content bus, not a version diff, and not for administrators either. The flag
 * alone decides what is stripped. The only field names listed here are the core's own credential
 * fields (`CORE_CREDENTIAL_FIELDS`), which the boot check requires to carry the flag — update that
 * list when such a field is renamed or a core credential entity is added — and the allowlist of the
 * user projections at the end.
 *
 * The read mask (PermissionChecker.getNotPermittedFieldPaths) strips these values on every content
 * read. The helpers below serve the exits that do not pass through that mask. The internal loads
 * that need the raw value (signature checks, login, an update's `dataBeforeUpdate`) read the store
 * directly and are untouched.
 */

/** A sensitive field of a schema: where it sits and whether the core generates its value itself. */
interface ISensitiveField {
    path: FieldPath;
    /** A serial with a format: the core generates the value, so a client never supplies it. */
    generated: boolean;
}

/** Per schema instance, so a configuration reload (new schema instances) is picked up by itself. */
const sensitiveFieldCache = new WeakMap<SchemaBase, ReadonlyArray<ISensitiveField>>();

function sensitiveFields(schema: SchemaBase): ReadonlyArray<ISensitiveField> {
    const cached = sensitiveFieldCache.get(schema);
    if (cached) {
        return cached;
    }
    const fields: ISensitiveField[] = [];
    eachFieldDeep(schema, (path, _fieldName, field: IField & { format?: string }) => {
        if (field.sensitive === true) {
            fields.push({ path, generated: field.fieldType === "serial" && !!field.format });
        }
    });
    sensitiveFieldCache.set(schema, fields);
    return fields;
}

/**
 * The schema paths of every field flagged `sensitive`, nested document fields included. Paths into
 * a `multiple` carry no index; {@link sensitiveValuePaths} expands them against actual values.
 */
export function sensitivePaths(schema: SchemaBase): FieldPath[] {
    return sensitiveFields(schema).map((field) => [...field.path]);
}

/** One walk over a value tree (see `collect`). */
interface IWalk {
    readonly out: FieldPath[];
    readonly onlyGenerated: boolean;
    /** The schemas looked up by type name during this walk: sibling documents mostly share a type. */
    readonly schemas: Map<string, SchemaBase | undefined>;
    /** The path of the node being walked, extended and restored in place; copied only on a hit. */
    readonly path: string[];
}

/**
 * The schema a populated document belongs to, from the type prefix of its `_hid`. A `_hid` without
 * an id part is taken as the type name itself, so its credentials are still found.
 */
function schemaOfDocument(node: Record<string, unknown>, walk: IWalk): SchemaBase | undefined {
    const hid = node._hid;
    if (hid === undefined || hid === null) {
        return undefined;
    }
    const text = String(hid);
    const type = hidType(text) || text;
    if (!type) {
        return undefined;
    }
    if (walk.schemas.has(type)) {
        return walk.schemas.get(type);
    }
    let schema: SchemaBase | undefined;
    try {
        schema = SchemaService.getInstance().getSchemaGeneric(type);
    } catch {
        schema = undefined;
    }
    walk.schemas.set(type, schema);
    return schema;
}

/** `node` is walkable (see `isWalkable`): the callers check before they descend. */
function collect(node: Record<string, unknown> | unknown[], schema: SchemaBase | undefined, depth: number, walk: IWalk): void {
    if (depth > MAX_VALUE_DEPTH) {
        return;
    }
    if (Array.isArray(node)) {
        // Leaves are skipped before the path grows: a list read walks every node of every row.
        for (let index = 0; index < node.length; index++) {
            const item: unknown = node[index];
            if (isWalkable(item)) {
                walk.path.push(String(index));
                collect(item, undefined, depth + 1, walk);
                walk.path.pop();
            }
        }
        return;
    }
    const nodeSchema = schema ?? schemaOfDocument(node, walk);
    if (nodeSchema) {
        for (const field of sensitiveFields(nodeSchema)) {
            if (!walk.onlyGenerated || field.generated) {
                expandPath(node, field.path, [...walk.path], walk.out);
            }
        }
    }
    if (walk.onlyGenerated) {
        // A create payload is the document itself; populated documents are not part of it.
        return;
    }
    // Populated references are documents of their own type: a populated author, a picked user in
    // a multiple reference. Each is stripped by its own schema, found through its `_hid`.
    for (const key of Object.keys(node)) {
        const value = node[key];
        if (isWalkable(value)) {
            walk.path.push(key);
            collect(value, undefined, depth + 1, walk);
            walk.path.pop();
        }
    }
}

function walkFor(onlyGenerated: boolean): IWalk {
    return { out: [], onlyGenerated, schemas: new Map(), path: [] };
}

/**
 * The concrete paths of every sensitive value present in `values`: the schema's own sensitive
 * fields (array items expanded by index) plus those of any populated document nested in it, each
 * judged by the schema its `_hid` names. Duplicates are harmless to the callers (`_.omit`, unset).
 */
export function sensitiveValuePaths(schema: SchemaBase | undefined, values: IValues): FieldPath[] {
    const walk = walkFor(false);
    if (isWalkable(values)) {
        collect(values, schema, 0, walk);
    }
    return walk.out;
}

/**
 * The dotted paths of the record's own sensitive values (array items by index) that differ between
 * `before` and `after`: what a write changed of its credentials, by name only. Populated documents
 * of other records are not part of the record's change, so only the record's own schema counts.
 */
export function changedSensitivePaths(schema: SchemaBase | undefined, before: IValues | undefined, after: IValues | undefined): string[] {
    if (!schema) {
        return [];
    }
    const paths: FieldPath[] = [];
    for (const field of sensitiveFields(schema)) {
        expandPath(before, field.path, [], paths);
        expandPath(after, field.path, [], paths);
    }
    const changed = paths.filter((path) => !_.isEqual(_.get(before, path), _.get(after, path)));
    return _.uniq(changed.map((path) => path.join(".")));
}

/**
 * `values` without any sensitive value, for the exits that skip the read mask: the content bus (and
 * so the version diffs fed from it), bulk-operation dry-run previews, timeline plug-in entries and
 * search index documents. The input is never mutated; when nothing is sensitive the same object
 * comes back. `schema` may be omitted when the values carry their own `_hid`.
 */
export function stripSensitive<T extends IValues>(schema: SchemaBase | undefined, values: T): T {
    if (!isWalkable(values)) {
        return values;
    }
    const paths = sensitiveValuePaths(schema, values);
    return paths.length === 0 ? values : withoutPaths(values, paths);
}

/**
 * A create payload without the sensitive values the core generates itself (a serial with a format,
 * such as an api-key secret). Such a value is always server-generated: a client cannot pick its own
 * secret. Meant for the content API's create path; system-level creates (an app install that sets
 * the secret of its app user's key) do not pass through it.
 */
export function omitGeneratedSensitive<T extends IValues>(schema: SchemaBase, payload: T): T {
    if (!isWalkable(payload)) {
        return payload;
    }
    const walk = walkFor(true);
    collect(payload as Record<string, unknown>, schema, 0, walk);
    return walk.out.length === 0 ? payload : withoutPaths(payload, walk.out);
}

/**
 * The user fields shown to other users outside the content API (presence, form collaborators: the
 * shared contract IPresentUser) and, with the roles added, to the caller in `/api/users/info`: a
 * fixed allowlist of identity and display fields. What the content API answers about user rows is
 * decided by the guarded-entity rules (guardedEntities: every row, the roles restricted) and the
 * `sensitive` flag.
 */
const PUBLIC_USER_KEYS = ["_hid", "realName", "username", "email", "avatar", "userType", "language"] as const satisfies ReadonlyArray<keyof IPresentUser>;

type PublicUserKey = typeof PUBLIC_USER_KEYS[number];

export type IPublicUserValues = Partial<Record<PublicUserKey, unknown>>;

export interface ISelfUserValues extends IPublicUserValues {
    /** The caller's role hids in stored order: the personal role comes first. */
    roles?: unknown;
}

function userValues(user: User | IValues): IValues {
    return typeof (user as User).cloneValues === "function" ? (user as User).cloneValues() : { ...(user as IValues) };
}

function pickPublic(values: IValues): IPublicUserValues {
    const output: IPublicUserValues = {};
    for (const key of PUBLIC_USER_KEYS) {
        if (values[key] !== undefined) {
            output[key] = values[key];
        }
    }
    return output;
}

/**
 * A participant as every other participant of a live document sees them (presence, form
 * collaborators): the directory view of the user — identity, display and language fields — with
 * the plain hid string. No roles, no credentials.
 */
export function presentUserValues(user: User): IPresentUser {
    return { ..._.pick(user.cloneValues(), PUBLIC_USER_KEYS), _hid: user._hid.toString() };
}

/**
 * The caller's own view of themselves, for `/api/users/info` only: the public fields plus `roles` in
 * stored order (the personal role first; notifications, tasks and WebDAV rely on that). Never a
 * credential.
 */
export function selfUserValues(user: User | IValues): ISelfUserValues {
    const values = userValues(user);
    const output: ISelfUserValues = pickPublic(values);
    if (values.roles !== undefined) {
        output.roles = values.roles;
    }
    return output;
}

/** The credential fields the core itself defines; each must carry the flag. */
const CORE_CREDENTIAL_FIELDS: ReadonlyArray<{ schema: string; field: string }> = [
    { schema: "Content__system__users", field: "password" },
    { schema: "Content__system__userApiKeys", field: "secret" },
    { schema: "Content__system__userDevicesLoggedIn", field: "refreshToken" },
];

/**
 * Boot check: the core's own credential fields are flagged `sensitive`. A configuration that
 * overrode one of them without the flag would put the value back on every read, so this fails loud
 * instead. Call it once the configurations are loaded.
 */
export function assertCoreCredentialsSensitive(): void {
    const missing: string[] = [];
    for (const { schema: schemaName, field } of CORE_CREDENTIAL_FIELDS) {
        const schema = SchemaService.getInstance().getSchemaGeneric(schemaName);
        const flagged = !!schema && sensitiveFields(schema).some((entry) => entry.path.length === 1 && entry.path[0] === field);
        if (!flagged) {
            missing.push(`${schemaName}.${field}`);
        }
    }
    if (missing.length > 0) {
        throw new Error(`Credential fields must be flagged sensitive: ${missing.join(", ")}`);
    }
}
