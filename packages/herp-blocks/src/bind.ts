import type { ResolverContext } from "herp-expressions";
import type { Bound, Fallback, Inline, ISlotOverrides, ValueFormat } from "./types.js";
import { hasExpressions, resolve } from "herp-expressions";
import { formatValue, type IDateFormatting } from "./format.js";

/**
 * @file Turns a block document's bound strings into values — shared by every
 * renderer, so a binding reads the same in a PDF, an e-mail and on a website.
 * The data never comes from here: the caller hands it in (in a workflow, the
 * fetch node loaded the record with the job's permissions), so the renderers
 * hold no domain knowledge.
 *
 * Scopes (`{{context(<scope>:/path;)}}`):
 *   record       the document the workflow fetched
 *   item         the current row inside a table's repeat
 *   currentUser  the user the job runs as
 *   tenant       the tenant record
 *   <name>       any further source the workflow hands in (`scopes`), e.g.
 *                `totals` — the positions with the prices they show
 */

/** The data one binding reads — the scopes above, plus the repeat's row. */
export interface IBindScope {
    /** Further named sources; the four above cannot be shadowed by them. */
    scopes?: Record<string, unknown>;
    record?: unknown;
    item?: unknown;
    currentUser?: unknown;
    tenant?: unknown;
    /** Row index inside a repeat, 0-based. */
    index?: number;
    /** Key prefix of the slots of the current row (see {@link slotKey}). */
    slotPrefix?: string;
}

/** Walk a `/a/b/c` path — the shape herp-expressions hands the resolver. */
function atPath(source: unknown, path: string): unknown {
    const segments = path.split("/").filter((segment) => segment.length > 0);
    let current: unknown = source;
    for (const segment of segments) {
        if (current === null || current === undefined) return undefined;
        if (Array.isArray(current)) {
            const index = Number(segment);
            current = Number.isInteger(index) ? current[index] : undefined;
            continue;
        }
        if (typeof current !== "object") return undefined;
        current = (current as Record<string, unknown>)[segment];
    }
    return current;
}

/** The expression context of one binding scope. */
export function resolverContext(scope: IBindScope): ResolverContext {
    const sources: Record<string, unknown> = {
        ...scope.scopes,
        record: scope.record,
        item: scope.item,
        currentUser: scope.currentUser,
        tenant: scope.tenant,
    };
    return {
        currentDate: new Date(),
        ...(scope.index !== undefined ? { indices: { row: scope.index } } : {}),
        resolvePath: (contextKey, path) => atPath(sources[contextKey], path),
    };
}

/**
 * The value of a bound string: expressions resolved, everything else taken as
 * literal text. A resolved `undefined`/`null` becomes an empty string —
 * "Kundennummer: " with nothing behind it beats "undefined" on an offer.
 */
export function bind(value: Bound | undefined, scope: IBindScope): string {
    if (value === undefined || value === null) return "";
    if (!hasExpressions(value)) return value;
    const resolved = resolve(value, resolverContext(scope));
    if (resolved === undefined || resolved === null) return "";
    return typeof resolved === "string" ? resolved : String(resolved);
}

/** Where formatted values are printed for (locale, default currency) and how dates read. */
export interface IFormatting extends IDateFormatting {
    locale: string;
    currency: string;
}

/**
 * A bound value in its printed form. Formatting needs the RAW value (a
 * number, a measure, a date), so it applies when the bound string is a single
 * expression; mixed text stays text. A value that does not fit its format is
 * printed as it is — a misbinding has to be visible on the page.
 */
export function bindFormatted(
    value: Bound | undefined,
    scope: IBindScope,
    format: ValueFormat | undefined,
    formatting: IFormatting,
): string {
    if (!format) return bind(value, scope);
    const raw = bindValue(value, scope);
    if (raw === undefined || raw === null || raw === "") return "";
    return formatValue(raw, format, formatting.locale, formatting.currency, formatting) ?? bind(value, scope);
}

/**
 * An inline text in its printed form. A string is a plain bound value (with
 * `format` when it is a single expression); parts are joined, and when every
 * bound part is empty the line is empty.
 */
export function bindInline(
    value: Inline | undefined,
    scope: IBindScope,
    format: ValueFormat | undefined,
    formatting: IFormatting,
): string {
    if (!Array.isArray(value)) return bindFormatted(value, scope, format, formatting);
    let anyBound = false;
    let anyBoundFilled = false;
    const printed = value.map((part) => {
        const text = bindFormatted(part.text, scope, part.format, formatting);
        if (typeof part.text === "string" && hasExpressions(part.text)) {
            anyBound = true;
            if (text.trim().length > 0) anyBoundFilled = true;
        }
        return text;
    }).join("");
    return anyBound && !anyBoundFilled ? "" : printed;
}

/** The raw resolved value, types preserved — for a repeat's array. */
export function bindValue(value: Bound | undefined, scope: IBindScope): unknown {
    if (value === undefined || value === null) return undefined;
    if (!hasExpressions(value)) return value;
    return resolve(value, resolverContext(scope));
}

/**
 * The key a slot's edited text is stored under. Inside a repeat the row has to
 * be part of it, and the row's hid is the stable half: reordering positions
 * must not move an edited text to another row, which a plain index would do.
 */
export function slotKey(slot: string, scope: IBindScope): string {
    return scope.slotPrefix ? `${scope.slotPrefix}.${slot}` : slot;
}

/** Prefix identifying the current row of a repeat. */
export function rowPrefix(item: unknown, index: number): string {
    if (item && typeof item === "object") {
        const hid = (item as { _hid?: unknown })._hid;
        if (typeof hid === "string" && hid.length > 0) return hid;
    }
    return String(index);
}

/** The alternatives of a fallback, in order. */
export function fallbacksOf(fallback: Fallback | undefined): Bound[] {
    if (fallback === undefined) return [];
    return Array.isArray(fallback) ? fallback : [fallback];
}

/** A slot's text: what an editor put there wins over the binding (and is
 *  taken as typed — an edited text is never reformatted or relabelled). */
export function boundOrOverride(
    value: Inline | undefined,
    slot: string | undefined,
    scope: IBindScope,
    overrides: ISlotOverrides,
    format: ValueFormat | undefined,
    formatting: IFormatting,
    fallback?: Fallback,
    labels?: Record<string, string>,
): { text: string; slotKey?: string } {
    const bound = () => {
        let text = bindInline(value, scope, format, formatting);
        for (const alternative of fallbacksOf(fallback)) {
            if (text.trim().length > 0) break;
            text = bindFormatted(alternative, scope, format, formatting);
        }
        return labels && Object.prototype.hasOwnProperty.call(labels, text) ? labels[text] ?? "" : text;
    };
    if (slot === undefined) return { text: bound() };
    const key = slotKey(slot, scope);
    const override = overrides[key];
    return { text: override !== undefined ? override : bound(), slotKey: key };
}

/** The rows of a table: a non-array repeat yields nothing rather than an
 *  accidental single row — an unbound repeat is an authoring mistake, and a
 *  document with one garbled row hides it. */
export function rowsOf(repeat: Bound | undefined, scope: IBindScope): unknown[] {
    const resolved = bindValue(repeat, scope);
    return Array.isArray(resolved) ? resolved : [];
}
