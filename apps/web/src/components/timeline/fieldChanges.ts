import type { IField, IFieldChange, IFieldDocument, IFieldMultiple, ISchema, IVersion } from "herp-types";
import { isEqual } from "lodash";

/** Keys every stored value carries — never part of a change or a summary. */
const SYSTEM_KEYS = new Set(["_hid", "type"]);
/** A path segment addressing a list entry by position. */
const LIST_ITEM_SEGMENT = /^\d+$/;
const MAX_SUMMARY_ITEMS = 3;
const MAX_SUMMARY_FIELDS = 4;

/** Parse a version record's JSON-encoded `changes` into IFieldChange[], split
 *  down to the actually changed leaves. */
export function parseChanges(version: Pick<IVersion, "changes">): IFieldChange[] {
    if (!version?.changes) return [];
    try {
        const parsed = JSON.parse(version.changes as unknown as string);
        return Array.isArray(parsed) ? (parsed as IFieldChange[]).flatMap(splitFieldChange) : [];
    } catch {
        return [];
    }
}

export type ChangeKind = "changed" | "set" | "cleared" | "hidden";

/** Classify a change for phrasing: set (new), cleared (removed), changed, or
 *  hidden (the change is recorded without its values, see `IFieldChange.redacted`). */
export function changeKind(change: IFieldChange): ChangeKind {
    if (change.redacted === true) return "hidden";
    const hasBefore = change.before !== undefined && change.before !== null;
    const hasAfter = change.after !== undefined && change.after !== null;
    if (!hasBefore && hasAfter) return "set";
    if (hasBefore && !hasAfter) return "cleared";
    return "changed";
}

/** Render a value to a short display string for a change line. */
export function changeValueToString(value: unknown): string {
    if (value === undefined || value === null) return "";
    if (typeof value === "object") {
        try { return JSON.stringify(value); } catch { return String(value); }
    }
    return String(value);
}

// ── Leaf split ────────────────────────────────────────────────────────

/**
 * A version record stores the raw first-level delta: a changed embedded
 * document — or a whole list of them — arrives as ONE entry carrying the
 * complete container in `before`/`after`. Rendering that prints the entire
 * document, so the entry is split into one change per actually changed leaf
 * (`positions.2.amount`). Leaf changes pass through untouched.
 *
 * Splitting here rather than at write time keeps the stored delta complete, so
 * this interpretation stays changeable later — retroactively for every entry
 * already written.
 */
export function splitFieldChange(change: IFieldChange): IFieldChange[] {
    if (!isDocumentValue(change.before) && !isDocumentValue(change.after)) return [change];
    const leaves: IFieldChange[] = [];
    walk(change.before, change.after, change.path, leaves);
    return leaves.length > 0 ? leaves : [change];
}

/** An embedded sub-document, as opposed to a populated reference (identified by
 *  its hid), a list, or a scalar. */
function isSubDocument(value: unknown): value is Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const hid = (value as { _hid?: unknown })._hid;
    // Embedded block/document values carry INSTANCE hids (`Field_block_…`);
    // any other hid marks a populated reference.
    return hid === undefined || hid === null || hid === "" || String(hid).startsWith("Field_");
}

/** True when the value is an embedded document or a list of them. */
export function isDocumentValue(value: unknown): boolean {
    return Array.isArray(value) ? value.some(isSubDocument) : isSubDocument(value);
}

/** Only lists of embedded documents get a per-entry diff. Scalar and reference
 *  lists stay one leaf, so their display widget keeps rendering the whole list
 *  (chips, resolved references). */
function isSubDocumentList(before: unknown[], after: unknown[]): boolean {
    const entries = [...before, ...after];
    return entries.length > 0 && entries.every(isSubDocument);
}

function unionKeys(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
    const keys = Object.keys(before).filter((key) => !SYSTEM_KEYS.has(key));
    for (const key of Object.keys(after)) {
        if (!SYSTEM_KEYS.has(key) && !keys.includes(key)) keys.push(key);
    }
    return keys;
}

/** Omits `before`/`after` when that side is absent, so {@link changeKind} can
 *  tell set / cleared / changed apart — same shape the backend writes. */
function makeChange(path: string, before: unknown, after: unknown): IFieldChange {
    const change: IFieldChange = { path };
    if (before !== undefined && before !== null) change.before = before;
    if (after !== undefined && after !== null) change.after = after;
    return change;
}

function walk(before: unknown, after: unknown, path: string, out: IFieldChange[]): void {
    // Descend only while BOTH sides are containers of the same kind; a document
    // replacing a scalar (or vice versa) is a leaf change of its own.
    if (isSubDocument(before) && isSubDocument(after)) {
        for (const key of unionKeys(before, after)) {
            walk(before[key], after[key], `${path}.${key}`, out);
        }
        return;
    }
    if (Array.isArray(before) && Array.isArray(after) && isSubDocumentList(before, after)) {
        walkList(before, after, path, out);
        return;
    }
    if (isEqual(before, after)) return;
    out.push(makeChange(path, before, after));
}

function walkList(before: unknown[], after: unknown[], path: string, out: IFieldChange[]): void {
    // Trim the equal head and tail first: inserting or removing one entry
    // shifts every following one, which would otherwise be reported as changed.
    let start = 0;
    const shortest = Math.min(before.length, after.length);
    while (start < shortest && isEqual(before[start], after[start])) start++;

    let lastBefore = before.length - 1;
    let lastAfter = after.length - 1;
    while (lastBefore >= start && lastAfter >= start && isEqual(before[lastBefore], after[lastAfter])) {
        lastBefore--;
        lastAfter--;
    }

    // What remains is the genuinely touched window; entries only one side still
    // has are an added or removed list entry.
    const countBefore = lastBefore - start + 1;
    const countAfter = lastAfter - start + 1;
    for (let offset = 0; offset < Math.max(countBefore, countAfter); offset++) {
        walk(
            offset < countBefore ? before[start + offset] : undefined,
            offset < countAfter ? after[start + offset] : undefined,
            `${path}.${start + offset}`,
            out,
        );
    }
}

// ── Path resolution ───────────────────────────────────────────────────

/** A change path resolved against the target entity schema. */
export interface IResolvedChangeField {
    /** Definition of the changed leaf — selects the display widget. */
    field?: IField;
    /** Readable path to it, e.g. "Positions → #3 → Amount". */
    label: string;
}

/** Resolves a change's field path against the target entity schema. */
export type ResolveChangeField = (path: string) => IResolvedChangeField;

/** Sub-schema a field opens up (document / block); undefined for leaves and for
 *  shallow-populated fields still carrying a hid string. */
function subSchema(field?: IField): ISchema | undefined {
    const fields = field ? (field as IFieldDocument).fields : undefined;
    return fields && typeof fields === "object" ? fields : undefined;
}

/** Item definition of a multiple field; undefined for everything else. */
function itemField(field?: IField): IField | undefined {
    if (field?.fieldType !== "multiple") return undefined;
    const items = (field as IFieldMultiple).items;
    return items && typeof items === "object" ? items : undefined;
}

/**
 * Walk a (possibly deep) change path through the schema — `fields` for
 * documents, `items` for lists — collecting a readable label per segment and
 * returning the leaf field the value should be rendered with.
 *
 * List entries carry no schema name of their own, so they show as their
 * position. Deriving something more telling from the entry (a configurable
 * item label on the multiple field) can be added here later and applies to all
 * stored entries at once, because the version records keep the raw values.
 */
export function resolveChangeField(
    schema: ISchema | undefined,
    path: string,
    translate: (label: string) => string,
): IResolvedChangeField {
    const labels: string[] = [];
    let field: IField | undefined;
    let currentSchema = schema;

    for (const segment of path.split(".")) {
        const items = LIST_ITEM_SEGMENT.test(segment) ? itemField(field) : undefined;
        if (items) {
            labels.push(`#${Number(segment) + 1}`);
            field = items;
            currentSchema = subSchema(items);
            continue;
        }
        field = currentSchema?.[segment];
        labels.push(field?.label ? translate(field.label) : segment);
        currentSchema = subSchema(field);
    }

    return { field, label: labels.join(" → ") };
}

/**
 * Short stand-in for a whole embedded document (or a list of them). Reached
 * only where a container genuinely IS the change — an added or removed list
 * entry — since rendering it through its display widget would print the
 * document's full layout into the timeline.
 */
export function compactChangeText(value: unknown): string {
    if (Array.isArray(value)) {
        const items = value.slice(0, MAX_SUMMARY_ITEMS).map(compactChangeText).filter(Boolean);
        return value.length > MAX_SUMMARY_ITEMS ? `${items.join(" · ")} …` : items.join(" · ");
    }
    if (isSubDocument(value)) {
        return Object.entries(value)
            .filter(([key, entry]) => !SYSTEM_KEYS.has(key)
                && entry !== null && entry !== undefined && entry !== ""
                && typeof entry !== "object")
            .slice(0, MAX_SUMMARY_FIELDS)
            .map(([, entry]) => String(entry))
            .join(" ");
    }
    return changeValueToString(value);
}
