import type { IValues } from "../fields/BaseCollection.js";
import type { IField } from "../fields/Field.js";
import type { FieldPath } from "../schemas/ISchema.js";
import type SchemaBase from "../schemas/SchemaBase.js";
import { CONTENT_TYPE_ROOT, hidType, typeFamilyOf } from "herp-types";
import SchemaService from "../schemas/SchemaService.js";
import { expandPath, holdsRecord, isWalkable, MAX_VALUE_DEPTH, withoutPaths } from "./valuePaths.js";
import _ from "lodash";

/**
 * @file Credentials never leave the core.
 *
 * A field flagged `sensitive` (a password hash, an api-key secret, a refresh-token digest) is stored
 * and set as usual, but no outbound copy carries it: not a read, not a list, not a populated
 * reference, not the content bus, not a version diff, and not for administrators either. The flag
 * alone decides what is stripped. The only field names listed here are the core's own credential
 * fields (`CORE_CREDENTIAL_FIELDS`), which the boot check requires to carry the flag — update that
 * list when such a field is renamed or a core credential entity is added. The user projections for
 * presence and `/api/users/info` live in user/userProjections.
 *
 * The read mask (PermissionChecker.getNotPermittedFieldPaths) strips these values on every content
 * read. The helpers below serve the exits that do not pass through that mask. The internal loads
 * that need the raw value (signature checks, login, an update's `dataBeforeUpdate`) read the store
 * directly and are untouched. The walk goes down to MAX_VALUE_DEPTH: in a content record, a
 * part nested deeper that holds a populated record is dropped as a whole, its credentials with it,
 * not passed on unwalked; a part with no record in it (the record's own deep value) is kept as it
 * is (see collect). A sensitive field below a keyValue's items, and a sensitive items field of a
 * list or a keyValue, is found in every item and every entry, also when keyValues and lists nest
 * in each other (see sensitiveFields).
 */

/** A sensitive field of a schema: where it sits and whether the core generates its value itself. */
interface ISensitiveField {
    /** The names of the fields on the way; a list's or a keyValue's items field adds no name. */
    path: FieldPath;
    /** `path` with ENTRY after each keyValue on the way: the step into every entry of it. */
    valuePath: FieldPath;
    /** A serial with a format: the core generates the value, so a client never supplies it. */
    generated: boolean;
}

/** The value path step into every entry of a keyValue (see ISensitiveField.valuePath). */
const ENTRY = "\u0000entry";

/** Per schema instance, so a configuration reload (new schema instances) is picked up by itself. */
const sensitiveFieldCache = new WeakMap<SchemaBase, ReadonlyArray<ISensitiveField>>();

function sensitiveFields(schema: SchemaBase): ReadonlyArray<ISensitiveField> {
    const cached = sensitiveFieldCache.get(schema);
    if (cached) {
        return cached;
    }
    const fields: ISensitiveField[] = [];
    // A walk of the schema's definition: the sub-fields of a document or a block by their names,
    // and the items field of a list or a keyValue, which is reported too when it is flagged (a
    // keyValue of secrets holds one in every entry).
    const visit = (field: unknown, path: FieldPath, valuePath: FieldPath): void => {
        if (!isWalkable(field) || Array.isArray(field)) {
            return;
        }
        const definition = field as IField & { format?: string; fields?: unknown; items?: unknown };
        // A secret is always sensitive. Its own definition says so only at the top level. Inside a
        // document the raw definition has no flag, so the field type decides there.
        if (definition.sensitive === true || definition.fieldType === "secret") {
            fields.push({ path, valuePath, generated: definition.fieldType === "serial" && !!definition.format });
        }
        if (isWalkable(definition.fields) && !Array.isArray(definition.fields)) {
            for (const [name, child] of Object.entries(definition.fields)) {
                visit(child, [...path, name], [...valuePath, name]);
            }
        }
        visit(definition.items, path, definition.fieldType === "keyValue" ? [...valuePath, ENTRY] : valuePath);
    };
    for (const [name, field] of Object.entries(schema.getDefinition())) {
        visit(field, [name], [name]);
    }
    sensitiveFieldCache.set(schema, fields);
    return fields;
}

/**
 * The paths a filter, a sort or a bulk operation names the sensitive values by: the path of every
 * field flagged `sensitive`, nested document fields included, up to the first keyValue on the way.
 * Below a keyValue its keys come first, so the keyValue holds the secret as a whole. A list's or a
 * keyValue's flagged items field is named by the list or the keyValue. Paths into a `multiple`
 * carry no index; {@link sensitiveValuePaths} expands them against actual values.
 */
export function sensitivePaths(schema: SchemaBase): FieldPath[] {
    const paths = sensitiveFields(schema).map((field) => {
        const entry = field.valuePath.indexOf(ENTRY);
        return entry < 0 ? [...field.valuePath] : field.valuePath.slice(0, entry);
    });
    return _.uniqBy(paths, (path) => path.join("\u0000"));
}

/**
 * expandPath with ENTRY (see ISensitiveField.valuePath): ENTRY steps into every own key of a
 * keyValue, a list on the way by its index as expandPath does.
 */
function expandValuePath(node: unknown, path: FieldPath, prefix: FieldPath, out: FieldPath[]): void {
    const at = path.indexOf(ENTRY);
    if (at < 0) {
        expandPath(node, path, prefix, out);
        return;
    }
    if (at > 0) {
        const keyValues: FieldPath[] = [];
        expandPath(node, path.slice(0, at), prefix, keyValues);
        for (const keyValuePath of keyValues) {
            expandValuePath(_.get(node, keyValuePath.slice(prefix.length)), path.slice(at), keyValuePath, out);
        }
        return;
    }
    if (!isWalkable(node)) {
        return;
    }
    if (Array.isArray(node)) {
        node.forEach((item, index) => expandValuePath(item, path, [...prefix, String(index)], out));
        return;
    }
    for (const key of Object.keys(node)) {
        if (path.length === 1) {
            out.push([...prefix, key]);
        } else {
            expandValuePath(node[key], path.slice(1), [...prefix, key], out);
        }
    }
}

/** One walk over a value tree (see `collect`). */
interface IWalk {
    readonly out: FieldPath[];
    readonly onlyGenerated: boolean;
    /** The schemas looked up by type name during this walk: sibling documents mostly share a type. */
    readonly schemas: Map<string, SchemaBase | undefined>;
    /** The path of the node being walked, extended and restored in place; copied only on a hit. */
    readonly path: string[];
    /** A content record's walk: a part below the depth that holds a record is dropped (see collect). */
    readonly failClosed: boolean;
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

/**
 * `node` is walkable (see `isWalkable`): the callers check before they descend. The walk goes down to
 * MAX_VALUE_DEPTH. A document or list below it is not walked, so its credentials are not found. In
 * a content record's walk it fails closed when it holds a populated record (a document with a
 * `_hid`, see holdsRecord): its path goes to `out` as a whole, so the callers drop it with the
 * credentials it may hold. An item of a list cannot go alone (the callers leave no hole in a list),
 * so a list with such an item down there answers true and goes as a whole, from the document that
 * holds it. A part with no record in it is the record's own value: it is kept unwalked, since
 * populate places no record below the depth (see populateByLevel). A configuration's walk keeps
 * every deep part: populate places no record below the depth there either, but the own values of
 * the config records it places above the depth nest further, to 47 in the his configuration, and
 * those parts are not cut.
 *
 * @returns true when `node` is a list that must go as a whole
 */
function collect(node: Record<string, unknown> | unknown[], schema: SchemaBase | undefined, depth: number, walk: IWalk): boolean {
    if (Array.isArray(node)) {
        // Leaves are skipped before the path grows: a list read walks every node of every row.
        for (let index = 0; index < node.length; index++) {
            const item: unknown = node[index];
            if (isWalkable(item)) {
                if (depth + 1 > MAX_VALUE_DEPTH) {
                    if (beyondDepthDropped(item, walk)) {
                        return true;
                    }
                    continue;
                }
                walk.path.push(String(index));
                const whole = collect(item, undefined, depth + 1, walk);
                walk.path.pop();
                if (whole) {
                    return true;
                }
            }
        }
        return false;
    }
    const nodeSchema = schema ?? schemaOfDocument(node, walk);
    if (nodeSchema) {
        for (const field of sensitiveFields(nodeSchema)) {
            if (!walk.onlyGenerated || field.generated) {
                expandValuePath(node, field.valuePath, [...walk.path], walk.out);
            }
        }
    }
    if (walk.onlyGenerated) {
        // A create payload is the document itself; populated documents are not part of it.
        return false;
    }
    // Populated references are documents of their own type: a populated author, a picked user in
    // a multiple reference. Each is stripped by its own schema, found through its `_hid`.
    for (const key of Object.keys(node)) {
        const value = node[key];
        if (isWalkable(value)) {
            walk.path.push(key);
            if (depth + 1 > MAX_VALUE_DEPTH ? beyondDepthDropped(value, walk) : collect(value, undefined, depth + 1, walk)) {
                walk.out.push([...walk.path]);
            }
            walk.path.pop();
        }
    }
    return false;
}

/** Whether a part below the depth goes (see collect): in a content record's walk, when a record is in it. */
function beyondDepthDropped(value: Record<string, unknown> | unknown[], walk: IWalk): boolean {
    return walk.failClosed && holdsRecord(value);
}

/**
 * A walk over `values` (see IWalk). It fails closed below the depth when the values are a content
 * record: the type its schema or its own `_hid` names is a `Content__` type.
 */
function walkFor(onlyGenerated: boolean, schema: SchemaBase | undefined, values: unknown): IWalk {
    const own = isWalkable(values) && !Array.isArray(values) && values._hid !== undefined && values._hid !== null ? String(values._hid) : "";
    const type = schema?.name ?? (hidType(own) || own);
    return { out: [], onlyGenerated, schemas: new Map(), path: [], failClosed: typeFamilyOf(type) === CONTENT_TYPE_ROOT };
}

/**
 * The concrete paths of every sensitive value present in `values`: the schema's own sensitive
 * fields (array items expanded by index) plus those of any populated document nested in it, each
 * judged by the schema its `_hid` names, plus, in a content record, the path of each part nested
 * deeper than the walk goes that holds a populated record (see collect). Duplicates are harmless
 * to the callers (`_.omit`, unset).
 */
export function sensitiveValuePaths(schema: SchemaBase | undefined, values: IValues): FieldPath[] {
    const walk = walkFor(false, schema, values);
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
        expandValuePath(before, field.valuePath, [], paths);
        expandValuePath(after, field.valuePath, [], paths);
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
    const walk = walkFor(true, schema, payload);
    collect(payload as Record<string, unknown>, schema, 0, walk);
    return walk.out.length === 0 ? payload : withoutPaths(payload, walk.out);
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
