import type { IFilter, IFilterFields } from "herp-types";
import { FILTER_STARTS_WITH_OPERATOR, buildStartsWithRegex, parseStartsWithRegexPrefix } from "herp-types";
import { hasExpressions } from "herp-expressions";
import { createCondition, createGroup, isFilterCondition, isFilterGroup, type FilterCondition, type FilterGroup, type FilterNode } from "./types";

/**
 * @file Converts between the stored IFilter and the state tree of the filter widget. Nested paths
 * are stored with dots (range.start). Loading maps them back to the schema key (range/start)
 * when the caller gives the schema's path lookup.
 */

/** Maps a stored field path to the key the filter schema uses for it. */
type SchemaPathOf = (fieldPath: string) => string;

const keepPath: SchemaPathOf = fieldPath => fieldPath;

/**
 * The stored wire shape of a virtual "starts with" condition: the portable
 * anchored `{ $regex: "^…" }`. Literal prefixes are regex-escaped so the input
 * matches literally; a prefix carrying a `{{…}}` data-input expression is
 * stored UNESCAPED (escaping the braces would break pill resolution — regex
 * metacharacters around/inside the resolved value then behave exactly like
 * they do in a contains condition today). No `$options`, consistent with the
 * builder's contains: case behavior follows each backend's `$regex` handling.
 */
function startsWithOperatorValue(value: unknown): { $regex: string } {
    const prefix = String(value);
    return { $regex: hasExpressions(prefix) ? `^${prefix}` : buildStartsWithRegex(prefix) };
}

/**
 * Inverse mapping for LOADING stored filters: the "starts with" prefix when an
 * anchored `$regex` pattern is a pure escaped literal (unescaped) or a `{{…}}`
 * expression remainder (verbatim); undefined for every other pattern — those
 * keep rendering as the raw `$regex`/contains condition, never destroyed.
 */
function startsWithPrefixFromRegex(pattern: string): string | undefined {
    const literal = parseStartsWithRegexPrefix(pattern);
    if (literal !== undefined) return literal;
    const remainder = pattern.slice(1);
    if (pattern.startsWith("^") && hasExpressions(remainder)) return remainder;
    return undefined;
}

/**
 * Converts the internal FilterGroup state tree into an IFilter object.
 * Only emits complete conditions (fieldPath + operator + value all set).
 * Merges conditions on the same fieldPath into one entry.
 */
export function buildIFilterFromState(state: FilterGroup): IFilter | undefined {
    const fields = groupToFilterFields(state);
    if (!fields || Object.keys(fields).length === 0) return undefined;
    return {_hid: "", fields};
}

function groupToFilterFields(group: FilterGroup): IFilterFields | undefined {
    const completeConditions = group.children
        .filter(isFilterCondition)
        .filter(c => c.fieldPath && c.operator && c.value !== undefined && c.value !== null && c.value !== "");

    const subGroups = group.children
        .filter(isFilterGroup)
        .map(g => groupToFilterFields(g))
        .filter((f): f is IFilterFields => f !== undefined && Object.keys(f).length > 0);

    // Merge conditions with the same fieldPath
    const mergedConditions: IFilterFields = {};
    for (const condition of completeConditions) {
        const path = condition.fieldPath!.replaceAll("/", ".");
        const existing = mergedConditions[path];
        const operatorValue = condition.operator === FILTER_STARTS_WITH_OPERATOR.key
            ? startsWithOperatorValue(condition.value)
            : {[condition.operator!]: condition.value};

        if (existing && typeof existing === "object" && !Array.isArray(existing)) {
            mergedConditions[path] = {...existing, ...operatorValue};
        } else {
            mergedConditions[path] = operatorValue;
        }
    }

    const hasConditions = Object.keys(mergedConditions).length > 0;
    const hasSubGroups = subGroups.length > 0;

    if (!hasConditions && !hasSubGroups) return undefined;

    // Simple AND group with only flat conditions: return as flat object
    if (group.operator === "and" && hasConditions && !hasSubGroups) {
        return mergedConditions;
    }

    // Build array of all children as separate filter field objects
    const allChildren: Array<IFilterFields> = [];

    // Each condition becomes its own entry in the array
    for (const [path, value] of Object.entries(mergedConditions)) {
        allChildren.push({[path]: value});
    }

    // Sub-groups are added directly
    allChildren.push(...subGroups);

    if (allChildren.length === 1) {
        return allChildren[0];
    }

    const key = group.operator === "or" ? "$or" : "$and";
    return {[key]: allChildren} as IFilterFields;
}

/**
 * Converts an IFilter object into the internal FilterGroup state tree.
 * Parses $and/$or arrays recursively, generates IDs for all nodes.
 * `schemaPathOf` maps a stored dot path to its schema key (see FilterSchemaInfo).
 */
export function buildStateFromIFilter(filter: IFilter | undefined, schemaPathOf: SchemaPathOf = keepPath): FilterGroup {
    if (!filter?.fields || Object.keys(filter.fields).length === 0) {
        return createGroup("and");
    }
    return parseFilterFields(filter.fields, "and", schemaPathOf);
}

function parseFilterFields(fields: IFilterFields, defaultOperator: "and" | "or", schemaPathOf: SchemaPathOf): FilterGroup {
    const children: FilterNode[] = [];

    for (const [key, value] of Object.entries(fields)) {
        if (key === "$and" && Array.isArray(value)) {
            // Nested AND group
            const groupChildren: FilterNode[] = value.map(subFields =>
                parseFilterFields(subFields as IFilterFields, "and", schemaPathOf)
            );
            // If this is the only key, return as AND group directly
            if (Object.keys(fields).length === 1) {
                return createGroup("and", flattenSingleChildGroups(groupChildren));
            }
            children.push(createGroup("and", flattenSingleChildGroups(groupChildren)));
        } else if (key === "$or" && Array.isArray(value)) {
            // Nested OR group
            const groupChildren: FilterNode[] = value.map(subFields =>
                parseFilterFields(subFields as IFilterFields, "or", schemaPathOf)
            );
            if (Object.keys(fields).length === 1) {
                return createGroup("or", flattenSingleChildGroups(groupChildren));
            }
            children.push(createGroup("or", flattenSingleChildGroups(groupChildren)));
        } else if (value && typeof value === "object" && !Array.isArray(value)) {
            // Field condition: split each operator into its own condition
            const fieldPath = schemaPathOf(key);
            for (const [operator, opValue] of Object.entries(value)) {
                // A recognizable anchored $regex renders as the virtual
                // "starts with" operator with the plain prefix in the input.
                // Skipped when an $options companion is present — that pair is
                // a hand-crafted regex condition and stays raw/honest.
                if (operator === "$regex" && typeof opValue === "string" && !("$options" in value)) {
                    const prefix = startsWithPrefixFromRegex(opValue);
                    if (prefix !== undefined) {
                        children.push(createCondition({
                            fieldPath,
                            operator: FILTER_STARTS_WITH_OPERATOR.key,
                            value: prefix,
                        }));
                        continue;
                    }
                }
                children.push(createCondition({
                    fieldPath,
                    operator,
                    value: opValue,
                }));
            }
        }
    }

    if (children.length === 0) {
        return createGroup(defaultOperator);
    }

    return createGroup(defaultOperator, children);
}

/**
 * If a group has only one child that is also a group, flatten it
 * to avoid unnecessary nesting like AND > [AND > [condition]]
 */
function flattenSingleChildGroups(children: FilterNode[]): FilterNode[] {
    return children.map(child => {
        if (isFilterGroup(child) && child.children.length === 1 && isFilterGroup(child.children[0])) {
            return child.children[0];
        }
        // If a sub-group has only conditions (no nested groups), extract them directly
        if (isFilterGroup(child) && child.children.every(isFilterCondition)) {
            return child;
        }
        return child;
    });
}
