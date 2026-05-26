/**
 * Loads the runtime-extracted schema metadata and exposes lookup helpers for
 * the completion, diagnostics and snippet providers.
 *
 * `schemas.generated.json` is produced by running `apps/api/src/scripts/dumpSchemas.ts`,
 * which constructs every Schema class and calls `getDefinition()` on it. That
 * captures the full ISchema tree including FieldBlock-nested fields, references,
 * lists and reference targets without us having to reverse-engineer each
 * schema's construction style.
 *
 * The hand-curated rules in `references.ts` and `requiredFields.ts` remain as
 * fallbacks for YAML positions outside the runtime schemas (e.g. layout
 * `slots[].element`).
 */
import generated from "./schemas.generated.json";
import { fieldTypeExtras } from "./fallbackSchemas";

export interface FieldDef {
    key: string;
    optional: boolean;
    references?: string[];
    fieldType?: string;
    label?: string;
    description?: string;
    nested?: FieldDef[];
    isList?: boolean;
}

export interface SchemaDef {
    schemaName: string;
    yamlType: string;
    sourceFile: string;
    fields: FieldDef[];
}

const SCHEMAS: Record<string, SchemaDef> = generated as Record<string, SchemaDef>;

export function getSchema(yamlType: string): SchemaDef | undefined {
    return SCHEMAS[yamlType];
}

export function listConfigTypes(): string[] {
    return Object.keys(SCHEMAS);
}

/**
 * Returns the names of fields that the schema declares as required (`optional !== true`).
 */
export function requiredFieldsFromSchema(yamlType: string): string[] {
    const s = getSchema(yamlType);
    if (!s) return [];
    return s.fields.filter((f) => !f.optional).map((f) => f.key);
}

/**
 * Looks up the reference target type(s) declared at `<key>` of a top-level config
 * of `yamlType`, including FieldBlock-nested keys via dotted paths like `action.link`.
 *
 * Returns the list of accepted target type prefixes, or undefined if the key
 * isn't declared with a reference in the extracted schema.
 */
export function referenceTargetsFor(yamlType: string, key: string): string[] | undefined {
    const s = getSchema(yamlType);
    if (!s) return undefined;
    const top = s.fields.find((f) => f.key === key);
    if (top?.references?.length) return top.references;
    // Search nested (depth-first so e.g. menu.action.link / view.viewType.kanban.cardDisplay are found).
    const visit = (defs: FieldDef[]): string[] | undefined => {
        for (const f of defs) {
            if (f.key === key && f.references?.length) return f.references;
            if (f.nested) {
                const found = visit(f.nested);
                if (found) return found;
            }
        }
        return undefined;
    };
    return visit(s.fields);
}

/**
 * Walks the schema tree along `path` and returns the field definitions available
 * directly at that location. The path is a sequence of yaml keys. List items
 * pass through automatically — e.g. `["viewType", "table", "columns", "items"]`
 * lands on the column entry's fields.
 *
 * Examples (yamlType=view):
 *   []                                    → top-level: type, bundle, name, label, ...
 *   ["viewType"]                          → table, kanban
 *   ["viewType", "table"]                 → columns, rowActions
 *   ["viewType", "table", "columns"]      → items     (the multiple's items)
 *   ["viewType", "table", "columns", "items"] → sortable, field
 */
export function fieldsAt(yamlType: string, path: string[], context?: { fieldType?: string }): FieldDef[] | undefined {
    const s = getSchema(yamlType);
    if (!s) return undefined;
    let cursor: FieldDef[] | undefined = s.fields;
    if (path.length === 0 && yamlType === "field" && context?.fieldType) {
        // Surface fieldType-specific extras (fields/items/reference/references) at top-level.
        const extras = fieldTypeExtras(context.fieldType);
        if (extras.length) cursor = [...cursor, ...extras];
    }
    for (const seg of path) {
        if (!cursor) return undefined;
        const match: FieldDef | undefined = cursor.find((f) => f.key === seg);
        if (!match) return undefined;
        cursor = match.nested;
    }
    return cursor;
}

/**
 * Resolves a single field definition at the given path.
 */
export function fieldAt(yamlType: string, path: string[]): FieldDef | undefined {
    if (path.length === 0) return undefined;
    const parent = fieldsAt(yamlType, path.slice(0, -1));
    if (!parent) return undefined;
    return parent.find((f) => f.key === path[path.length - 1]);
}
