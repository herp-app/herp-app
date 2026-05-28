import type { IField, IValues, IViewTable } from "herp-types";

/** Props handed to a custom table-cell component. `field` is the
 *  column's resolved field descriptor for replace-overrides, and
 *  undefined for synthetic columns that have no backing entity field. */
export type ViewColumnComponentProps = {
    row: IValues;
    value: unknown;
    field?: IField;
};

/**
 * A custom column renderer for ViewTable. One unified array handles two
 * cases:
 *   - **Replace**: `match` resolves to an existing data column (by the
 *     column's entity field name) → that column's cell is rendered by
 *     `component` instead of the default FieldDisplay.
 *   - **Synthetic**: the entry does not resolve to an existing column
 *     (no `match`, or `match` matches nothing) → it becomes an extra
 *     column inserted at `position`. Synthetic columns need `id` (React
 *     key) and `header` (column title).
 */
export type ViewColumnComponent = {
    match?: string | RegExp;
    id?: string;
    header?: string;
    position?: "start" | "end";
    component: React.ComponentType<ViewColumnComponentProps>;
};

type Column = IViewTable["columns"][number];

function matchesFieldName(override: ViewColumnComponent, fieldName: string): boolean {
    if (override.match === undefined) return false;
    if (typeof override.match === "string") return override.match === fieldName;
    return override.match.test(fieldName);
}

/** The override (if any) that replaces the cell of the given data column. */
export function getReplaceOverride(
    overrides: ViewColumnComponent[] | undefined,
    column: Column,
): ViewColumnComponent | undefined {
    const fieldName = column.field?.name;
    if (!overrides || !fieldName) return undefined;
    return overrides.find(o => matchesFieldName(o, fieldName));
}

/** Synthetic columns for a given side. An override is synthetic when it
 *  doesn't resolve to any existing data column. */
export function getSyntheticColumns(
    overrides: ViewColumnComponent[] | undefined,
    columns: Column[],
    position: "start" | "end",
): ViewColumnComponent[] {
    if (!overrides) return [];
    const fieldNames = columns
        .map(c => c.field?.name)
        .filter((n): n is string => typeof n === "string");

    return overrides.filter(o => {
        const resolvesToColumn = o.match !== undefined && fieldNames.some(n => matchesFieldName(o, n));
        if (resolvesToColumn) return false;
        return (o.position ?? "end") === position;
    });
}

/** Total extra column count (start + end synthetic) — used for skeleton
 *  rows and the empty-state colSpan. */
export function countSyntheticColumns(
    overrides: ViewColumnComponent[] | undefined,
    columns: Column[],
): number {
    return getSyntheticColumns(overrides, columns, "start").length
        + getSyntheticColumns(overrides, columns, "end").length;
}
