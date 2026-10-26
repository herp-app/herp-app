import type { IValues } from "../fields/BaseCollection.js";
import type Field from "../fields/Field.js";
import type SchemaBase from "../schemas/SchemaBase.js";
import type { IFieldWithSubFields } from "../schemas/ISchema.js";
import _ from "lodash";
import { hidType, isHid } from "herp-types";
import { StorageTypes } from "../../adapters/MongoAdapter.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import { isOfType } from "../utils/helper.js";

/**
 * @file Turns a stored content record into the values of a NEW record of the same entity: the
 * identity, audit and read-decoration keys and everything the create path assigns itself are
 * dropped, references stay references (shallow), and the ids of embedded sub-records are
 * regenerated — together with every reference to them inside the record — so two records never
 * share a nested hid. Used by the workflow Clone node; schema-driven, never domain-specific.
 */

/**
 * Top-level keys a clone never carries over besides the `_`-prefixed ones (`_hid`, `_id`, `_can`,
 * `_label`, …): the audit fields and the soft-delete flag ContentSchema injects into every entity
 * (createContent stamps the audit fields for the acting user anyway; a copy of a deleted record
 * must not be born deleted). `tenant` is deliberately NOT listed — the copy keeps the source's
 * tenant, and the Create node honours an explicit tenant.
 */
export const CLONE_DROPPED_SYSTEM_FIELDS: readonly string[] = ["createdBy", "createdAt", "updatedBy", "updatedAt", "deleted"];

/** The type prefix of a stored content record's hid (`Content__<bundle>__<entity>`). */
const CONTENT_HID_PREFIX = "Content__";

/** `.<24 hex>` — the id part of a hid; the type in front of it is checked per match. */
const HID_ID_PART = /\.([0-9a-f]{24})/g;

/** Fields with an embedded sub-schema (document, block, measure, multiple, keyValue). */
function subSchemaOf(field: Field): SchemaBase | undefined {
    return isOfType<IFieldWithSubFields>(field, "getSubSchema") ? field.getSubSchema() : undefined;
}

/** True for values the create path assigns itself when they are absent: a generated hid
 *  (the record's own `_hid` and any non-optional hid field) and a non-optional serial with a
 *  format (counters, generated codes). Carrying them over would duplicate the original's
 *  identity or number. */
function assignedOnCreate(field: Field): boolean {
    const { fieldType, format } = field.values as { fieldType?: unknown; format?: unknown };
    if (field.optional === true) return false;
    if (fieldType === "hid") return true;
    return fieldType === "serial" && typeof format === "string" && format.length > 0;
}

/** Values a new record's payload never carries at any depth: virtual fields (backwards
 *  references are resolved at read time, never stored) and create-assigned values. */
function isDroppedField(field: Field): boolean {
    return field.storageType === StorageTypes.Virtual || assignedOnCreate(field);
}

/** Top-level keys that can never be part of a new record's payload. */
function isDroppedTopLevelKey(key: string, field: Field | undefined): boolean {
    if (key.startsWith("_") || CLONE_DROPPED_SYSTEM_FIELDS.includes(key)) return true;
    // Keys outside the schema (stale data) cannot be written.
    return !field || isDroppedField(field);
}

/**
 * The fields a clone may be altered on (Clone node `set` / `unset`): the entity's stored fields
 * plus the injected `tenant`, without identity, audit and virtual fields.
 */
export function cloneableFieldNames(schema: SchemaBase): Set<string> {
    const names = new Set<string>();
    for (const [name, field] of Object.entries(schema.fields)) {
        if (name.startsWith("_") || CLONE_DROPPED_SYSTEM_FIELDS.includes(name)) continue;
        if (field.storageType === StorageTypes.Virtual) continue;
        names.add(name);
    }
    return names;
}

/** A sub-record id the clone regenerates: a hid that is NOT a stored content record's. An embedded
 *  `_hid` naming a content record (an item built from a fetched record, a stored snapshot of one)
 *  is that record's identity, not the sub-record's — it stays, and so does every reference to that
 *  record elsewhere in the clone. */
function isSubRecordHid(value: unknown): value is string {
    return isHid(value) && !hidType(value).startsWith(CONTENT_HID_PREFIX);
}

/**
 * Walk ONE embedded sub-record (a document, block or multiple/keyValue item) along its schema:
 * collect its `_hid` (when it is a sub-record id, see isSubRecordHid) and descend into its
 * sub-structures; virtual fields and the serials and generated hids the create path assigns are
 * removed in place. Keys without a schema field and leaf types (references, `unknown` blobs,
 * dynamic documents) are kept verbatim and not descended — only positions the schema declares as
 * embedded records carry sub-record ids.
 */
function walkEmbedded(values: Record<string, unknown>, schema: SchemaBase, nestedHids: Set<string>): void {
    for (const [key, value] of Object.entries(values)) {
        const field = schema.fields[key];
        if (!field) continue;
        if (key === "_hid") {
            if (isSubRecordHid(value)) nestedHids.add(value);
            continue;
        }
        if (isDroppedField(field)) {
            delete values[key];
            continue;
        }
        walkValue(value, field, nestedHids);
    }
}

/** Descend into the value of one field: lists and key/value maps per entry, keyed sub-records
 *  (document, block, measure) as one embedded record. */
function walkValue(value: unknown, field: Field, nestedHids: Set<string>): void {
    if (value === null || typeof value !== "object") return;
    const sub = subSchemaOf(field);
    if (!sub) return;
    const { fieldType } = field.values as { fieldType?: unknown };
    if (fieldType === "multiple" || fieldType === "keyValue") {
        const items = sub.fields.items;
        if (!items) return;
        for (const entry of Array.isArray(value) ? value : Object.values(value)) {
            walkValue(entry, items, nestedHids);
        }
        return;
    }
    if (Array.isArray(value)) return;
    walkEmbedded(value as Record<string, unknown>, sub, nestedHids);
}

/** Replace every occurrence of a remapped hid in strings AND object keys (e.g. bindings keyed
 *  `<item hid>/<field path>`) — sub-record ids are random 24-hex values, so an occurrence always
 *  means that sub-record. */
function remapHids(value: unknown, replace: (text: string) => string): unknown {
    if (typeof value === "string") return replace(value);
    if (Array.isArray(value)) return value.map((entry) => remapHids(entry, replace));
    // lodash's check is realm-independent (structuredClone output may come from another realm);
    // Dates and other class instances are kept as they are.
    if (!_.isPlainObject(value)) return value;
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        out[replace(key)] = remapHids(entry, replace);
    }
    return out;
}

/**
 * The values of a new record cloned from `record` (a read result of the entity `schema`
 * describes). Never mutates `record`.
 *
 * - Dropped: `_`-prefixed keys (identity, read decorations), the audit fields and `deleted`,
 *   keys outside the schema, virtual fields, and values the create path assigns itself
 *   (generated hids, non-optional serials) at every depth.
 * - Kept: every other field, `tenant` included; references stay the plain hids they are stored
 *   as — referenced records are not cloned.
 * - Embedded sub-records that carry their own `_hid` (stable multiple items, documents, blocks)
 *   get a fresh hid of the same type, and every reference to the old id inside the clone follows
 *   it — two records never share a nested hid, intra-record bindings stay intact. An embedded
 *   `_hid` that is a content record's hid is that record's identity and stays (isSubRecordHid).
 */
export function cloneContentValues(schema: SchemaBase, record: IValues): IValues {
    const clone: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) {
        const field = schema.fields[key];
        if (isDroppedTopLevelKey(key, field) || value === undefined) continue;
        clone[key] = structuredClone(value);
    }

    const nestedHids = new Set<string>();
    for (const [key, value] of Object.entries(clone)) {
        walkValue(value, schema.fields[key], nestedHids);
    }
    if (nestedHids.size === 0) return clone as IValues;

    // Old id part → its type and the fresh id part (same type). One linear pass per string: every
    // `.<24 hex>` is looked up and replaced when the old hid's type stands right in front of it —
    // a regex alternating all remapped hids would grow with the record and stall the event loop
    // for seconds on records with thousands of items.
    const remapped = new Map<string, { type: string; next: string }>();
    for (const hid of nestedHids) {
        const type = hidType(hid);
        remapped.set(hid.slice(type.length + 1), { type, next: new HerpId(type).toString().slice(type.length + 1) });
    }
    const replace = (text: string): string => text.includes(".")
        ? text.replace(HID_ID_PART, (match: string, id: string, offset: number) => {
            const entry = remapped.get(id);
            return entry && offset >= entry.type.length && text.startsWith(entry.type, offset - entry.type.length)
                ? `.${entry.next}`
                : match;
        })
        : text;
    return remapHids(clone, replace) as IValues;
}
