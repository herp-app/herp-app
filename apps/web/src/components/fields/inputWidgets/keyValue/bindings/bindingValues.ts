import type { IBindingsPickerScope, IDataInputScope } from "herp-types";
import { parse, stringify } from "herp-expressions";
import { isDebugFallback } from "../../../../../app/dataContext/unresolvedContext";

/**
 * @file Reading and writing a bindings map and the scope of its picker. A keyValue update merges
 * with the stored map, so a binding removed or retargeted goes out as `null` (the api drops it);
 * the picker's diagnostic placeholder (`defaultValue:Could not resolve …`, recognised by the
 * data context's shared `isDebugFallback`) never becomes a bound value; the widget's configured
 * scope narrows the form's `dataInputScope` instead of replacing it.
 */

/** One binding as the widget edits it. */
export interface IBindingRowValue {
    target: string;
    expression: string;
}

/**
 * The update for the bindings field: every key the current map knows starts as removed (`null`),
 * the complete rows overwrite theirs. `null` when there is nothing to write at all.
 */
export function bindingsUpdate(previous: unknown, rows: Array<IBindingRowValue>): Record<string, string | null> | null {
    const out: Record<string, string | null> = {};
    if (typeof previous === "object" && previous !== null && !Array.isArray(previous)) {
        for (const key of Object.keys(previous)) if (key !== "_hid") out[key] = null;
    }
    for (const row of rows) {
        if (row.target && row.expression.trim() !== "") out[row.target] = row.expression;
    }
    return Object.keys(out).length > 0 ? out : null;
}

// `{{context(<key>:<path>;<fallback>[;<transform>])}}` — a context pill with a fallback; whether
// the fallback is the picker's diagnostic placeholder (DataNode's "debug" mode) is decided by the
// shared `isDebugFallback`.
const CONTEXT_WITH_FALLBACK = /\{\{context\(([^:;)]+):([^;)]*);([^;)]*)(?:;([^)]*))?\)\}\}/g;

/**
 * The expression without the picker's diagnostic placeholders: a bound value replaces a typed
 * field, so "Could not resolve …" must never stand in for a missing value — the pill resolves to
 * nothing instead and the consumer reports it. A fallback the user chose stays.
 */
export function withoutDebugFallbacks(expression: string): string {
    return expression.replace(CONTEXT_WITH_FALLBACK, (match: string, contextKey: string, path: string, fallback: string, transform?: string) => {
        if (!isDebugFallback(fallback)) return match;
        return transform ? `{{context(${contextKey}:${path};;${transform})}}` : `{{context(${contextKey}:${path};)}}`;
    });
}

/** Whether two expressions mean the same (the editor writes `;)` where a stored pill may have none). */
export function sameExpression(a: string, b: string): boolean {
    if (a === b) return true;
    return stringify(parse(a)) === stringify(parse(b));
}

function exactly(name: string): RegExp {
    return new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
}

function namesOf(list: Array<string> | undefined): Array<string> {
    return (list ?? []).map((name) => name.trim()).filter((name) => name.length > 0);
}

// Matches no key: a scope whose allowed keys came out empty must offer none, while an empty
// `contextKeys` list means "no restriction" to the picker.
const NO_KEY = /(?!)/;

/**
 * The scope the expression picker gets: the form's scope, narrowed by the widget's configuration.
 * Context keys must pass both, hidden keys add up, pill types must be allowed by both.
 */
export function pickerScopeOf(formScope: IDataInputScope | undefined, widgetScope: IBindingsPickerScope | undefined): IDataInputScope {
    const base = formScope ?? {};
    const keys = namesOf(widgetScope?.contextKeys);
    const excluded = namesOf(widgetScope?.excludeContextKeys);
    const pillTypes = widgetScope?.pillTypes?.filter((type) => typeof type === "string" && type.length > 0) ?? [];
    if (keys.length === 0 && excluded.length === 0 && pillTypes.length === 0) return base;

    const scope: IDataInputScope = { ...base };
    if (keys.length > 0) {
        const formKeys = base.contextKeys ?? [];
        const allowed = formKeys.length > 0 ? keys.filter((key) => formKeys.some((re) => re.test(key))) : keys;
        scope.contextKeys = allowed.length > 0 ? allowed.map(exactly) : [NO_KEY];
    }
    if (excluded.length > 0) scope.excludeContextKeys = [...(base.excludeContextKeys ?? []), ...excluded.map(exactly)];
    if (pillTypes.length > 0) scope.pillTypes = base.pillTypes ? base.pillTypes.filter((type) => pillTypes.includes(type)) : pillTypes;
    return scope;
}
