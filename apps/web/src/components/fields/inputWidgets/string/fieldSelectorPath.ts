import type { IEntity, IField } from "herp-types";
import { FIELD_TYPE_ROOT, hidType, typeFamilyOf, typeMemberOf } from "herp-types";

/**
 * @file What the field selector widgets offer: where they read the entity reference (as a form
 * field state key, the full path joined with "."), and the fields of that entity. `entityField` is
 * a sibling's name (in the same document as the edited field), a path from the form root with a
 * leading slash (`/targetEntity`, for an app whose field lists sit deeper than the entity
 * reference), or a dotted path, which is read from the root as well. The multiple selector can also
 * take typed paths (`customer._label`); selectedKeysOf decides which of them become keys. The record
 * keys `_label` and `_hid` count as a path of their own, since every record has them. With the
 * widget option `fieldTypes` only fields of these types are offered, so a list never holds a field
 * its consumer cannot use.
 */

/** One field of the entity as a selector offers it. */
export interface IFieldOption {
    key: string;
    label: string;
}
export function entityPathOf(entityField: string, fieldPath: ReadonlyArray<string>): string {
    if (entityField.startsWith("/")) return entityField.slice(1);
    if (entityField.includes(".")) return entityField;
    return [...fieldPath.slice(0, -1), entityField].join(".");
}

/**
 * The type of a field of an entity: from its definition when the entity holds one, from its hid
 * when it holds the bare hid (`Field__string.<hex>` is a string). None for anything else.
 */
function fieldTypeOf(field: unknown): string | undefined {
    if (typeof field === "string") {
        const type = hidType(field);
        return typeFamilyOf(type) === FIELD_TYPE_ROOT ? typeMemberOf(type) : undefined;
    }
    const fieldType = typeof field === "object" && field !== null ? (field as IField).fieldType : undefined;
    return typeof fieldType === "string" ? fieldType : undefined;
}

/**
 * The top-level fields of an entity by key, labelled with their label (or their key without one).
 * With a non-empty list of field types only the fields of these types.
 */
export function fieldOptionsOf(entity: IEntity | undefined, fieldTypes?: ReadonlyArray<string>): IFieldOption[] {
    if (!entity?.fields) return [];
    const wanted = fieldTypes && fieldTypes.length > 0 ? fieldTypes : undefined;
    return Object.entries(entity.fields)
        .filter(([, field]) => {
            if (!wanted) return true;
            const type = fieldTypeOf(field);
            return type !== undefined && wanted.includes(type);
        })
        .map(([key, field]) => {
            const label = typeof field === "object" && field !== null ? (field as IField).label : undefined;
            return { key, label: label || key };
        });
}

/**
 * What a multiple selection changed: the keys to add (in the order of `next`) and the indexes of
 * the items to remove from `previous`, highest first, so removing one never shifts the next.
 */
export function selectionChanges(previous: ReadonlyArray<string>, next: ReadonlyArray<string>): { added: string[]; removedIndexes: number[] } {
    const added = next.filter((key) => !previous.includes(key));
    const removedIndexes = previous
        .map((key, index) => (next.includes(key) ? -1 : index))
        .filter((index) => index >= 0)
        .reverse();
    return { added, removedIndexes };
}

/** A typed path: segments of letters, digits, "_" and "-", joined with dots. */
const PATH_PATTERN = /^[\w-]+(\.[\w-]+)*$/;

/** Names that must never be a path segment: they reach into the prototype of an object. */
const RESERVED_SEGMENTS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype", ...Object.getOwnPropertyNames(Object.prototype)]);

/** Keys every record has next to its fields: its display label and its hid. Each is a whole path, nothing lies below it. */
const RECORD_KEYS: ReadonlySet<string> = new Set(["_label", "_hid"]);

/**
 * True for a typed path the selector takes: a record key, or a well formed path that starts at a
 * field of the entity and has no reserved segment.
 */
function isSelectablePath(path: string, options: ReadonlyArray<IFieldOption>): boolean {
    if (RECORD_KEYS.has(path)) return true;
    if (!PATH_PATTERN.test(path)) return false;
    const segments = path.split(".");
    if (segments.some((segment) => RESERVED_SEGMENTS.has(segment))) return false;
    return options.some((option) => option.key === segments[0]);
}

/**
 * The keys of a multiple selection. A picked option gives its key. A typed value (a string, which
 * the list hands over only in its free entry mode) becomes a key when `paths` is on and it is a
 * path into a field of the entity or a record key; any other typed value is dropped without a word. Typed values
 * are trimmed, and no key is given twice.
 */
export function selectedKeysOf(entries: ReadonlyArray<IFieldOption | string>, options: ReadonlyArray<IFieldOption>, paths: boolean): string[] {
    const keys: string[] = [];
    for (const entry of entries) {
        let key: string;
        if (typeof entry === "string") {
            key = entry.trim();
            if (!paths || !isSelectablePath(key, options)) continue;
        } else {
            key = entry.key;
        }
        if (key !== "" && !keys.includes(key)) keys.push(key);
    }
    return keys;
}
