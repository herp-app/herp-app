import type { ComponentProps } from 'react';
import type { FieldPath, IDataInputScope, IField, IFieldFilter, IFieldsInputWidgetProps, IFilter } from 'herp-types';
import { useCallback, useMemo, useState } from 'react';
import { Typography } from '@mui/material';
import { parseWorkflowConditions } from 'herp-types';
import { stableStringify } from 'herp-types/utils';
import FieldFilterChips from '../../../../../components/fields/inputWidgets/filter/FieldFilterChips';
import FieldUnknownDefault from '../../../../../components/fields/inputWidgets/unknown/FieldUnknownDefault';
import { buildIFilterFromState, buildStateFromIFilter } from '../../../../../components/filter/filterWidget/filterWidgetConverter';
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { staticBindingName } from './WorkflowEntityContentWidget';
import { useNodeEdit } from './NodeEditContext';

/**
 * Entity filter builder for the Fetch node's `filter` INPUT and the
 * scheduled-query trigger's `conditions` CONFIG: both are herp content
 * filters over the node's configured entity, so they render through the
 * EXISTING filter machinery — this wrapper only adapts the context. It
 * derives the entity binding from NodeEditContext, points the standard
 * `filter` field widget (FieldFilterChips → FilterWidget) at the entity's
 * server-derived filter schema (`/content/<bundle>/<entity>/filter-schema`,
 * the exact FilterFormSchema derivation views/saved filters use) and
 * converts between the widget's JSON-string value and the node's stored
 * shape. Condition VALUES may hold `{{...}}` expression strings — the Form
 * system's data-input layer inside the filter value editors provides that
 * (`allowDataInput`), resolved by the engine per run/tick.
 *
 * Graceful fallback to the raw JSON editor (FieldUnknownDefault) whenever no
 * entity builder can be offered — same pattern as WorkflowEntityContentWidget.
 */

export const FETCH_NODE_TYPE = 'workflow/data/fetch';
export const FETCH_LIST_NODE_TYPE = 'workflow/data/fetchList';
export const SCHEDULED_QUERY_NODE_TYPE = 'workflow/trigger/scheduledQuery';

/** How the edited node persists its filter value. */
export type EntityFilterStorage = 'filter' | 'conditions';

/** Storage shape per supported node type: the Fetch `filter` input keeps the
 *  IFilter wrapper the engine consumes (`{ _hid, fields }`), the
 *  scheduled-query `conditions` config keeps the plain mingo condition map
 *  its trigger parses. Foreign node types get no builder. */
export function entityFilterStorage(nodeTypeId: string | undefined): EntityFilterStorage | undefined {
    if (nodeTypeId === FETCH_NODE_TYPE || nodeTypeId === FETCH_LIST_NODE_TYPE) return 'filter';
    if (nodeTypeId === SCHEDULED_QUERY_NODE_TYPE) return 'conditions';
    return undefined;
}

/** Content-type string of an entity — the `filterSchema` format the `filter`
 *  field type declares (see parseContentType in utils/helper). */
export function entityContentType(bundle: string, entity: string): string {
    return `Content__${bundle}__${entity}`;
}

/** Logical group operators the FilterWidget represents natively as groups. */
const GROUP_OPERATORS: readonly string[] = ['$and', '$or'];

/** True for a `{ $op: … }` operator map (as opposed to a short-form literal
 *  value or a nested document match). */
function isOperatorObject(value: unknown): value is Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const keys = Object.keys(value);
    return keys.length > 0 && keys.every((key) => key.startsWith('$'));
}

/**
 * Normalize mingo short forms (`{ key: literal }` → `{ key: { $eq: literal } }`)
 * so the FilterWidget converter can show them — semantically identical.
 * Recurses through `$and`/`$or` branches (the entity builder shows groups,
 * unlike the context-path conditions builder, whose normalizer must not be
 * reused here: it would wrap the group ARRAYS in `$eq`). Other `$…` keys pass
 * through untouched — the round-trip gate decides their fate.
 */
export function normalizeEntityFilterFields(fields: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
        if (GROUP_OPERATORS.includes(key) && Array.isArray(value)) {
            out[key] = value.map((branch) => branch && typeof branch === 'object' && !Array.isArray(branch)
                ? normalizeEntityFilterFields(branch as Record<string, unknown>)
                : branch);
            continue;
        }
        if (key.startsWith('$')) {
            out[key] = value;
            continue;
        }
        out[key] = isOperatorObject(value) ? value : { $eq: value };
    }
    return out;
}

/**
 * The stored node value as the JSON string FieldFilterChips edits. Read via
 * the SHARED conditions parser (plain map, JSON string or IFilter wrapper all
 * accepted), short forms normalized to `$eq` group-aware. `null` = empty (no
 * filter), `undefined` = UNREADABLE — the caller must fall back to the raw
 * editor instead of replacing the value blindly.
 */
export function storedFilterToWidgetValue(value: unknown): string | null | undefined {
    const fields = parseWorkflowConditions(value);
    if (fields === undefined) return undefined;
    if (Object.keys(fields).length === 0) return null;
    return JSON.stringify({ _hid: '', fields: normalizeEntityFilterFields(fields) });
}

/** The widget's emitted JSON string (or null) back to the stored node shape
 *  per storage kind; empty filters store as `null` (absent = no filter). */
export function widgetValueToStoredFilter(widgetValue: unknown, storage: EntityFilterStorage): unknown {
    if (typeof widgetValue !== 'string' || widgetValue === '') return null;
    const fields = parseWorkflowConditions(widgetValue);
    if (fields === undefined || Object.keys(fields).length === 0) return null;
    return storage === 'filter' ? ({ _hid: '', fields } as unknown as IFilter) : fields;
}

/**
 * True when the visual filter builder cannot fully represent the stored
 * value — an edit round trip would silently drop or replace something.
 * Checked against the ACTUAL FilterWidget converter (buildStateFromIFilter /
 * buildIFilterFromState round trip), so the verdict tracks exactly what the
 * builder preserves: `$and`/`$or` groups and operator maps survive (short
 * forms via normalization); `$nor`, null-valued conditions and unreadable
 * values do not. Conservative on purpose (a semantically identical reshape
 * also counts) — such values stay in the raw editor.
 */
export function isLossyEntityFilter(value: unknown): boolean {
    const fields = parseWorkflowConditions(value);
    if (fields === undefined) return true; // unreadable — never replace it blindly
    if (Object.keys(fields).length === 0) return false;
    const normalized = normalizeEntityFilterFields(fields);
    const filter = { _hid: '', fields: normalized } as unknown as IFilter;
    const roundTripped = buildIFilterFromState(buildStateFromIFilter(filter));
    return stableStringify(roundTripped?.fields ?? {}) !== stableStringify(normalized);
}

/** Whether a fetched filter schema offers at least one filterable field
 *  (underscore-prefixed paths are internal, mirroring useFilterSchema). */
export function hasFilterableFields(filterSchema: unknown): boolean {
    const fields = (filterSchema as { filters?: { items?: { fields?: Record<string, unknown> } } } | null | undefined)
        ?.filters?.items?.fields;
    if (!fields || typeof fields !== 'object') return false;
    return Object.keys(fields).some((key) => !key.startsWith('_'));
}

export interface IEntityFilterFallbackArgs {
    storage: EntityFilterStorage | undefined;
    bundleName: string | undefined;
    entityName: string | undefined;
    /** storedFilterToWidgetValue(value) — undefined = unreadable. Live guard
     *  next to the mount-scoped `lossy` verdict (the value can change under a
     *  mounted widget, e.g. through undo/redo re-seeding). */
    widgetValue: string | null | undefined;
    /** Mount-scoped isLossyEntityFilter verdict. */
    lossy: boolean;
    schemaQueryFailed: boolean;
    /** Schema query succeeded but the entity offers no filterable fields. */
    schemaEmpty: boolean;
}

/** Fallback gate: raw JSON editor whenever no entity builder can be offered —
 *  foreign node type, missing or expression-bound bundle/entity binding,
 *  unreadable or builder-lossy value, failed schema fetch, or an entity
 *  without filterable fields. */
export function shouldFallbackToRawEditor(args: IEntityFilterFallbackArgs): boolean {
    return !args.storage
        || !args.bundleName
        || !args.entityName
        || args.widgetValue === undefined
        || args.lossy
        || args.schemaQueryFailed
        || args.schemaEmpty;
}

/** Pill scope for scheduled-query condition VALUES: the trigger resolves
 *  expressions against the system context + the runAs user at tick time — no
 *  job context exists yet, so no `context` pills. The Fetch input form keeps
 *  its own scope (NODE_INPUT_SCOPE via the form configuration). */
const TRIGGER_CONDITIONS_SCOPE: IDataInputScope = {
    pillTypes: ['date', 'user'],
};

function WorkflowEntityFilterWidget(props: IFieldsInputWidgetProps<unknown>) {
    const { field, value, onChange, path } = props;
    const nodeEdit = useNodeEdit();

    const storage = entityFilterStorage(nodeEdit?.nodeTypeId);
    const bundleName = staticBindingName(nodeEdit?.config.bundle);
    const entityName = staticBindingName(nodeEdit?.config.entity);

    // Mount-scoped on purpose: the verdict must not flip mid-edit while the
    // builder writes back (hosts remount per node via the form key).
    const [lossy] = useState<boolean>(() => isLossyEntityFilter(value));

    const widgetValue = useMemo(() => storedFilterToWidgetValue(value), [value]);

    // Probes the SAME query FieldFilterChips fires for its schema (shared
    // react-query cache — no extra request) so the fallback can catch failed
    // fetches and entities without filterable fields.
    const filterSchemaPath = bundleName && entityName
        ? `/content/${bundleName}/${entityName}/filter-schema`
        : undefined;
    const schemaQuery = useConfiguration<IFilter>(filterSchemaPath);

    const widgetField = useMemo<IFieldFilter>(() => ({
        ...(field as IField),
        fieldType: 'filter',
        filterSchema: bundleName && entityName ? entityContentType(bundleName, entityName) : '',
    } as IFieldFilter), [field, bundleName, entityName]);

    // The generic CONFIG form does not enable the data-input layer — enable it
    // here so condition VALUES can hold `{{...}}` expressions even where a
    // typed editor (number/date/reference) would block them; the inputs form's
    // own scope wins when present.
    const formConfiguration = useMemo<IFieldsInputWidgetProps<unknown>['formConfiguration']>(() => ({
        ...props.formConfiguration,
        allowDataInput: true,
        dataInputScope: props.formConfiguration?.dataInputScope ?? TRIGGER_CONDITIONS_SCOPE,
    }), [props.formConfiguration]);

    const handleChange = useCallback((next: unknown, changePath?: FieldPath) => {
        if (!storage) return;
        onChange(widgetValueToStoredFilter(next, storage), changePath ?? path);
    }, [storage, onChange, path]);

    if (shouldFallbackToRawEditor({
        storage,
        bundleName,
        entityName,
        widgetValue,
        lossy,
        schemaQueryFailed: schemaQuery.isError,
        schemaEmpty: schemaQuery.isSuccess && !hasFilterableFields(schemaQuery.data),
    })) {
        // Binding simply not chosen yet (no expression involved) and nothing
        // stored: a raw JSON editor would be noise — tell the author what
        // unlocks the builder instead. An existing value or an
        // expression-bound bundle/entity keeps the raw editor (editable data
        // must never disappear).
        const expressionBound = [nodeEdit?.config.bundle, nodeEdit?.config.entity]
            .some((raw) => typeof raw === 'string' && raw.includes('{{'));
        const bindingMissing = Boolean(storage) && (!bundleName || !entityName) && !expressionBound;
        const valueEmpty = value === undefined || value === null || value === ''
            || (typeof value === 'object' && Object.keys(value as object).filter((key) => key !== '_hid').length === 0);
        if (bindingMissing && valueEmpty) {
            return <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                <T>Select a bundle and entity first — the filter builder works on the entity's fields.</T>
            </Typography>;
        }
        return <>
            {lossy && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    <T>This filter uses shapes the visual builder cannot represent — edit the raw value so nothing gets lost.</T>
                </Typography>
            )}
            <FieldUnknownDefault {...props} />
        </>;
    }

    return <FieldFilterChips
        key={`${bundleName}/${entityName}`}
        {...props}
        field={widgetField}
        value={widgetValue ?? null}
        initialValue={null}
        widget={props.widget as ComponentProps<typeof FieldFilterChips>['widget']}
        onChange={handleChange}
        formConfiguration={formConfiguration}
    />;
}

// The widget manages the whole filter value itself (the filter value editors'
// data-input layer covers per-condition expressions) — a field-level Static/
// Dynamic toggle around it would stringify the object. The fallback branch
// (FieldUnknownDefault) renders its own DataInput, same as before this widget
// existed.
WorkflowEntityFilterWidget.hasDataInput = true;

export default WorkflowEntityFilterWidget;
