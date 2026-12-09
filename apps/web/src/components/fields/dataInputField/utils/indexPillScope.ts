import type { IndexScopeEntry } from "herp-expressions";
import { parseIndexScope } from "herp-expressions";

/**
 * @file The scope of an index pill (`{{index(name;length;scope:record:/a,record:/b)}}`): the pill
 * edits it as one text of `record:/path` entries and shows the paths in its label. The scope picks
 * one counter per value combination, for example one running number per product.
 */

/** The scope as the pill's text param: `record:/a,record:/b`, empty without a scope. */
export function indexScopeParam(scope?: ReadonlyArray<IndexScopeEntry>): string {
    return (scope ?? []).map((entry) => `${entry.contextKey}:${entry.path}`).join(",");
}

/** The scope a pill's text param holds; undefined when it is empty or cannot be read. */
export function indexScopeFromParam(text: string): Array<IndexScopeEntry> | undefined {
    return text.trim() ? parseIndexScope(`scope:${text}`) : undefined;
}

/** The pill's label: `name;length`, and the scope paths after `· per` when it has a scope. */
export function indexPillLabel(indexName: string, length: number, scope?: ReadonlyArray<IndexScopeEntry>): string {
    const base = `${indexName};${length}`;
    if (!scope?.length) return base;
    return `${base} · per ${scope.map((entry) => entry.path.replace(/^\//, "")).join(", ")}`;
}
