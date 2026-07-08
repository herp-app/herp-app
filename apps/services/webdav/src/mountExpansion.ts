import { resolveContextValue, type ContextData } from "herp-context";
import type { IMountChild } from "./types.js";

/**
 * `{{context(list:/path)}}` — ONLY the list context. Other expressions
 * (`record:`, `currentUser:`) are runtime concerns and must survive the
 * static expansion verbatim. An optional `;…` argument tail is ignored.
 */
const LIST_EXPRESSION = /\{\{\s*context\(\s*list:(\/[^);]*)(?:;[^)]*)?\)\s*\}\}/g;

/**
 * Expand every loop node (`list` + template `children`) of a mount tree
 * into plain static/entity nodes — once, at config load. Items are strings
 * (context path `/item`) or objects (paths address their properties).
 * Loops nest: inner templates see the merged values of all enclosing
 * loops, the innermost wins on conflicts (string items always shadow
 * `/item`).
 */
export function expandListNodes(
    nodes: Array<IMountChild>,
    inheritedValues: Record<string, unknown> = {},
): Array<IMountChild> {
    const expanded: Array<IMountChild> = [];
    for (const node of nodes) {
        if (node.list) {
            for (const item of node.list) {
                const itemValues = (item && typeof item === "object" ? item : { item }) as Record<string, unknown>;
                const values = { ...inheritedValues, ...itemValues };
                for (const template of node.children ?? []) {
                    expanded.push(...expandListNodes([resolveListTemplate(template, values)], values));
                }
            }
            continue;
        }
        expanded.push(node.children ? { ...node, children: expandListNodes(node.children, inheritedValues) } : node);
    }
    return expanded;
}

/**
 * Deep-clone a template node, replacing list expressions in its strings.
 * Node-aware: children that are THEMSELVES loop nodes keep their template
 * subtree untouched — it belongs to the inner loop's scope and is
 * resolved when that loop expands (with merged values).
 */
function resolveListTemplate(node: IMountChild, values: Record<string, unknown>): IMountChild {
    const data = { list: { values } } as unknown as ContextData;

    const resolveValue = (value: unknown): unknown => {
        if (typeof value === "string") {
            return value.replace(LIST_EXPRESSION, (_match, path: string) => {
                const resolved = resolveContextValue(data, "list", path);
                return resolved === undefined || resolved === null ? "" : String(resolved);
            });
        }
        if (Array.isArray(value)) return value.map(resolveValue);
        if (value && typeof value === "object") {
            const resolved: Record<string, unknown> = {};
            for (const [key, entry] of Object.entries(value)) {
                resolved[key] = resolveValue(entry);
            }
            return resolved;
        }
        return value;
    };

    const resolvedNode: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
        if (key === "children") continue;
        resolvedNode[key] = resolveValue(value);
    }
    if (node.children) {
        resolvedNode.children = node.children.map((child) =>
            child.list
                ? { ...child, list: resolveValue(child.list) as IMountChild["list"], children: child.children }
                : resolveListTemplate(child, values),
        );
    }
    return resolvedNode as IMountChild;
}
