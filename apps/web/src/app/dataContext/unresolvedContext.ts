import type { FieldPath, IValues } from "herp-types";
import { parse } from "herp-expressions";
import { cloneDeep, has, set } from "lodash";

/**
 * @file Context expressions that found no value: the pill's diagnostic placeholder fallback, how a
 * resolved template reports such leaves, and the helpers callers use to keep them out of requests
 * and seeded values.
 */

/** The placeholder text a context pill falls back to when its author chose no fallback:
 *  `Could not resolve <key>:<path> ` (written by the pill picker, see PillContextDataSelect). */
const DEBUG_FALLBACK_TEXT_RE = /^Could not resolve [^:]+:[^ ]* ?$/;

/** True for the pill's diagnostic placeholder text (the part after `defaultValue:`). */
export function isDebugFallbackText(text: string): boolean {
    return DEBUG_FALLBACK_TEXT_RE.test(text);
}

/** True for a context expression's fallback that is the diagnostic placeholder — the author chose
 *  no fallback, so the text stands for "no value", never for a value. */
export function isDebugFallback(fallback: string): boolean {
    return fallback.startsWith("defaultValue:") && isDebugFallbackText(fallback.slice("defaultValue:".length));
}

/**
 * A context expression that found no value in the data context and fell back to the diagnostic
 * placeholder. Its leaf carries the placeholder text, which is fine to display but is no value:
 * a request or a seeded value must never carry it.
 */
export interface IUnresolvedContextExpression {
    /** The leaf inside the resolved values that holds the expression. */
    path: FieldPath;
    contextKey: string;
    /** The expression's path inside the context key, as written (e.g. `/currentUser`). */
    contextPath: string;
}

/**
 * The context expressions of `template` that are unresolved: their lookup found nothing (`missed`
 * holds `<contextKey>:<path>` of every lookup without a value) and their fallback is the diagnostic
 * placeholder. Explicit fallbacks (a literal `defaultValue:`, the empty fallback, `error:`) are the
 * author's choice and do not count.
 */
export function unresolvedExpressionsOf(template: string, missed: ReadonlySet<string>, path: FieldPath): IUnresolvedContextExpression[] {
    const out: IUnresolvedContextExpression[] = [];
    for (const expression of parse(template)) {
        if (expression.type !== "context") continue;
        if (!isDebugFallback(expression.fallback)) continue;
        if (!missed.has(`${expression.contextKey}:${expression.path}`)) continue;
        out.push({ path, contextKey: expression.contextKey, contextPath: expression.path });
    }
    return out;
}

/** What the unresolved expressions wait for, once each: `currentUser:/currentUser`. */
export function describeUnresolved(unresolved: IUnresolvedContextExpression[] | undefined): string[] {
    const out: string[] = [];
    for (const entry of unresolved ?? []) {
        const label = `${entry.contextKey}:${entry.contextPath}`;
        if (!out.includes(label)) out.push(label);
    }
    return out;
}

/**
 * A copy of `values` whose unresolved leaves are `undefined` — for values that seed something
 * (form defaults, a create form's prefill), where a missing value is simply no value. Never use it
 * for a filter: dropping a condition widens the result.
 */
export function withoutUnresolved<T extends IValues>(values: T | undefined, unresolved: IUnresolvedContextExpression[] | undefined): T | undefined {
    if (!values || !unresolved || unresolved.length === 0) return values;
    const copy = cloneDeep(values);
    for (const entry of unresolved) {
        if (entry.path.length > 0 && has(copy, entry.path)) set(copy, entry.path, undefined);
    }
    return copy;
}
