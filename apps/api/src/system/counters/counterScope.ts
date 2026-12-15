import type { ContextExpression, Expression } from "herp-expressions";
import { indexDrawKey, parseIndexScope, resolveExpressionDetailed } from "herp-expressions";

/**
 * @file The scope of a counter: `{{index(name;length;scope:record:/a,record:/b)}}` draws from one
 * counter per combination of the scope values, named `<name>:<value>:<value>`, so every product
 * (or type, year, tenant, …) counts on its own. What the scope is, is configuration; the core only
 * builds the counter name. A scoped counter takes the definition of its base name (CounterService).
 *
 * A scope value is what the format prints for that path: when the format prints the same path
 * with a `defaultValue:`, a missing value counts as that default, so the counter follows the
 * printed prefix. A path the format does not print takes its value as it is. A value that stays
 * missing (or is no text or number) draws nothing: the format is incomplete.
 */

/** Separates the base name and the scope values in the name of a scoped counter. Reserved in counter names. */
export const COUNTER_SCOPE_SEPARATOR = ":";

/** One counter a format draws from: the key the resolver looks the value up under, and the counter. */
export interface ICounterDrawRequest {
    /** `indexDrawKey` of the expression — the key in `ResolverContext.indices`. */
    key: string;
    counterName: string;
}

/** Reads the value of a scope path (`contextKey`, `path` as written in the scope). */
export type ScopeValueReader = (contextKey: string, path: string) => unknown;

/**
 * Where a scope is allowed: nowhere (`refuse`, a number field's default), with any context key
 * (`any`, a workflow node reads the job's context), or only with the listed context keys (a serial
 * field resolves `record` paths before it draws).
 */
export type IndexScopeRule = "refuse" | "any" | { contextKeys: ReadonlyArray<string> };

/** The parser's own pattern of an expression, so the checks see the same `index` expressions it does. */
const EXPRESSION_PATTERN = /\{\{(\w+)\((.*?)\)\}\}/g;

/** A scope value inside a counter name: `%` and `:` escaped, so values never run into each other. */
function escapeScopeValue(value: string): string {
    return value.replace(/%/g, "%25").replace(/:/g, "%3A");
}

/** The name of the counter a scoped index draws from: `productSku:10:00`. */
export function scopedCounterName(base: string, values: ReadonlyArray<string>): string {
    return [base, ...values.map(escapeScopeValue)].join(COUNTER_SCOPE_SEPARATOR);
}

/** The base name of a counter: the part before the first `:` (the whole name of an unscoped counter). */
export function counterBaseName(name: string): string {
    const separator = name.indexOf(COUNTER_SCOPE_SEPARATOR);
    return separator === -1 ? name : name.slice(0, separator);
}

/** A scope value as text: a text trimmed, a finite number as it reads; anything else is missing. */
function scopeText(value: unknown): string | undefined {
    if (typeof value === "string") { return value.trim(); }
    if (typeof value === "number" && Number.isFinite(value)) { return String(value); }
    return undefined;
}

/**
 * The counters a parsed format draws from, one request per draw key. A scoped index reads its
 * scope values with `scopeValue`. Undefined when a scope value is missing, or the format has a
 * scope and no reader is given: then nothing may be drawn.
 */
export function counterDrawsOf(expressions: ReadonlyArray<Expression>, scopeValue?: ScopeValueReader): Array<ICounterDrawRequest> | undefined {
    const requests = new Map<string, string>();
    for (const expression of expressions) {
        if (expression.type !== "index" || expression.indexName.length === 0) { continue; }
        const key = indexDrawKey(expression);
        if (requests.has(key)) { continue; }
        if (!expression.scope?.length) {
            requests.set(key, expression.indexName);
            continue;
        }
        if (!scopeValue) { return undefined; }
        const values: Array<string> = [];
        for (const entry of expression.scope) {
            const value = scopeText(scopeValue(entry.contextKey, entry.path));
            if (value === undefined) { return undefined; }
            values.push(value);
        }
        requests.set(key, scopedCounterName(expression.indexName, values));
    }
    return [...requests].map(([key, counterName]) => ({ key, counterName }));
}

/**
 * Reads a scope path as the format prints it: through the format's first context expression for
 * the same path (its fallback and transform included), else the value `resolvePath` gives. An
 * authored `error:` fallback leaves the value missing.
 */
export function printedScopeValue(expressions: ReadonlyArray<Expression>, resolvePath?: ScopeValueReader): ScopeValueReader {
    const read: ScopeValueReader = resolvePath ?? (() => undefined);
    return (contextKey, path) => {
        const printed = expressions.find((expression): expression is ContextExpression =>
            expression.type === "context" && expression.contextKey === contextKey && expression.path === path);
        if (!printed) { return read(contextKey, path); }
        try {
            return resolveExpressionDetailed(printed, { resolvePath: read }).value;
        } catch {
            return undefined;
        }
    };
}

/**
 * What is wrong with the `index` expressions of a format, as readable sentences (empty = fine):
 * a `:` in a counter name, a third parameter that is no readable scope, a scope where `rule`
 * allows none or with a context key it does not allow, and one counter with two different scopes
 * (an unscoped use counts as a scope of its own).
 */
export function indexFormatProblems(format: string, rule: IndexScopeRule): Array<string> {
    const problems: Array<string> = [];
    const scopesByName = new Map<string, Set<string>>();
    for (const match of format.matchAll(EXPRESSION_PATTERN)) {
        if (match[1] !== "index") { continue; }
        const [name = "", , written] = match[2].split(";");
        if (name.includes(COUNTER_SCOPE_SEPARATOR)) {
            problems.push(`The counter name "${name}" contains ":", which separates the values of a scoped counter.`);
            continue;
        }
        const scope = parseIndexScope(written);
        if (written !== undefined && written.trim().length > 0 && !scope) {
            problems.push(`The scope "${written}" of counter "${name}" cannot be read. Write it as scope:record:/path or scope:record:/path,record:/other.`);
            continue;
        }
        if (scope && rule === "refuse") {
            problems.push(`Counter "${name}" has a scope, and a scope is not supported here.`);
            continue;
        }
        if (scope && typeof rule === "object") {
            const refused = scope.filter((entry) => !rule.contextKeys.includes(entry.contextKey));
            if (refused.length > 0) {
                const allowed = rule.contextKeys.map((key) => `${key}:/…`).join(", ");
                problems.push(`The scope of counter "${name}" reads ${refused.map((entry) => `${entry.contextKey}:${entry.path}`).join(", ")}, and only ${allowed} can be read here.`);
                continue;
            }
        }
        const signature = scope ? scope.map((entry) => `${entry.contextKey}:${entry.path}`).join(",") : "";
        const scopes = scopesByName.get(name) ?? new Set<string>();
        scopes.add(signature);
        scopesByName.set(name, scopes);
    }
    for (const [name, scopes] of scopesByName) {
        if (scopes.size > 1) {
            problems.push(`Counter "${name}" is used with different scopes in one format. Use one scope per counter, or another counter name.`);
        }
    }
    return problems;
}
