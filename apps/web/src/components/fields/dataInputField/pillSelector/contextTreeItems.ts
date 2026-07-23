import type { IField, ISchema } from "herp-types";
import { isDataCompatible } from "../../../../utils/schemasUtils";

/**
 * Pure derivation of the pill picker's context tree — schema in, render-ready
 * entries out (label, technical caption, compatibility). Kept React-free so
 * the walk/filter logic is testable without mounting the TreeView.
 */

export interface ContextTreeEntry {
    /** Dot path inside the context — becomes the pill's insert path. */
    path: string;
    /** Technical field name (the last path segment). */
    name: string;
    /** Human row label — the field's label, falling back to the name. */
    label: string;
    /** Technical name shown as caption when the label hides it. */
    caption?: string;
    /** Incompatible with the picker's accept target — not insertable, but
     *  children may still be (a document can hold compatible leaves). */
    disabled: boolean;
    reason?: string;
    fieldType?: string;
    children: ContextTreeEntry[];
}

export function describeIncompatibility(source: IField | undefined, target: ISchema | IField | undefined): string {
    const targetType = (target as IField | undefined)?.fieldType;
    const sourceType = source?.fieldType;
    if (!sourceType || !targetType) {
        return "Source or target field type missing";
    }
    return `Source ${sourceType} not assignable to target ${targetType}`;
}

function labelOf(field: IField, name: string): string {
    return typeof field.label === "string" && field.label.trim() !== "" ? field.label : name;
}

/** Child entries of a field: documents/blocks expose `fields`; a multiple's
 *  item contributes ITS children directly (no extra path segment — mirrors
 *  eachFieldDeep, the runtime value indexes into the list). */
function childrenOf(field: IField, path: string[], acceptData: ISchema | IField): ContextTreeEntry[] {
    const sub = (field as IField & { fields?: ISchema }).fields;
    if (sub && typeof sub === "object") {
        return schemaEntries(sub, path, acceptData);
    }
    const items = (field as IField & { items?: IField }).items;
    if (items && typeof items === "object") {
        return childrenOf(items, path, acceptData);
    }
    return [];
}

function schemaEntries(schema: ISchema, prefix: string[], acceptData: ISchema | IField): ContextTreeEntry[] {
    const entries: ContextTreeEntry[] = [];
    for (const [name, field] of Object.entries(schema)) {
        if (!field || typeof field !== "object") continue;
        const path = [...prefix, name];
        const disabled = !isDataCompatible(field, acceptData);
        const label = labelOf(field, name);
        entries.push({
            path: path.join("."),
            name,
            label,
            caption: label === name ? undefined : name,
            disabled,
            reason: disabled ? describeIncompatibility(field, acceptData) : undefined,
            fieldType: field.fieldType,
            children: childrenOf(field, path, acceptData),
        });
    }
    return entries;
}

/** The nested picker tree of one context's schema. */
export function contextSchemaTree(schema: ISchema, acceptData: ISchema | IField): ContextTreeEntry[] {
    return schemaEntries(schema, [], acceptData);
}

/** Depth-first flat view of a tree — the query-mode result list. */
export function flattenContextTree(entries: ContextTreeEntry[]): ContextTreeEntry[] {
    const out: ContextTreeEntry[] = [];
    const walk = (list: ContextTreeEntry[]) => {
        for (const entry of list) {
            out.push(entry);
            walk(entry.children);
        }
    };
    walk(entries);
    return out;
}

/** Query matches on the technical full path (`<contextKey>:<path>`) and the
 *  field name — same matching the flat picker always had. */
export function matchesQuery(entry: ContextTreeEntry, contextKey: string, queryLower: string): boolean {
    if (!queryLower) return true;
    const fullPath = `${contextKey}:${entry.path}`.toLowerCase();
    return fullPath.includes(queryLower) || entry.name.toLowerCase().includes(queryLower);
}
