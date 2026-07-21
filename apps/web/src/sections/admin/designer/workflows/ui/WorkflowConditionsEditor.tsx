import type { IFilter, ISchema, IValues } from 'herp-types';
import type { Node } from 'reactflow';
import type { ConditionFieldOption } from '../workflowMapping';
import type { WorkflowNodeData } from '../workflowTypes';
import { useCallback, useMemo, useState } from 'react';
import { Typography } from '@mui/material';
import { parseWorkflowConditions } from 'herp-types';
import { stableStringify } from 'herp-types/utils';
import T from '../../../../../components/translation/Translation';
import Form from '../../../../../components/forms/Form';
import FilterWidget from '../../../../../components/filter/FilterWidget';
import { FILTER_DEFAULT_FIELD_KEY } from '../../../../../components/filter/filterWidget/useFilterSchema';
import { useWorkflowDesignerActions, useWorkflowEdges, useWorkflowNodes } from '../WorkflowDesignerContext';
import { conditionFieldOptions } from '../workflowMapping';

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** Operator labels — the same wording the api's normal filter schemas use
 *  (filters/FilterUtils.ts). */
const OPERATOR_LABELS: Record<string, string> = {
    $eq: 'equal',
    $ne: 'not equal',
    $gt: 'greater than',
    $gte: 'greater than or equal',
    $lt: 'lower than',
    $lte: 'lower than or equal',
    $in: 'one of',
    $regex: 'contains',
    $exists: 'exists',
};

/** Generic operator set for paths whose value shape is unknown at design
 *  time (untyped options, freeSolo custom paths, computed `{{…}}` keys):
 *  the full comparison range with `unknown` value inputs (JSON/text editor —
 *  numbers stay numbers, strings stay strings). The engine's loose
 *  comparison makes cross-type operands behave at runtime. */
const GENERIC_OPERATOR_KEYS: readonly string[] = ['$eq', '$ne', '$gt', '$gte', '$lt', '$lte', '$in', '$exists'];

/** Typed operator sets per path fieldType — the client-side mirror of the
 *  normal filter builder's mapping (api: filters/FilterUtils.ts
 *  `conditionsPerField`, form mode) for the SELF-CONTAINED scalar types the
 *  descriptors' output schemas declare. Types whose value editor needs field
 *  config beyond the type name (enumeration items, reference entities,
 *  multiple items, …) and `unknown` keep the generic treatment above. */
const TYPED_OPERATOR_KEYS: Record<string, readonly string[]> = {
    string: ['$eq', '$regex', '$exists'],
    number: ['$eq', '$gt', '$gte', '$lt', '$lte', '$exists'],
    boolean: ['$eq', '$ne'],
    date: ['$gt', '$lt', '$exists'],
};

type AnyField = Record<string, unknown>;

/** Value editor field for one operator of a block, typed by the path's
 *  fieldType where known (`unknown` otherwise): `$in` wraps the type in a
 *  multiple, `$exists` is a boolean toggle, `$regex` takes the pattern as
 *  text — the same shapes the api's FilterFormSchema produces. */
function valueField(key: string, op: string, valueType: string): AnyField {
    const base: AnyField = {
        _hid: `workflowConditions.${key}.${op}`,
        type: 'field',
        bundle: BUNDLE,
        fieldType: valueType,
        name: op.slice(1),
        label: OPERATOR_LABELS[op] ?? op,
        optional: true,
    };
    if (op === '$in') {
        return {
            ...base,
            fieldType: 'multiple',
            items: { ...base, _hid: `${String(base._hid)}.item`, name: 'item', label: 'Item' },
        };
    }
    if (op === '$exists') {
        return { ...base, fieldType: 'boolean' };
    }
    if (op === '$regex') {
        return { ...base, fieldType: 'string' };
    }
    return base;
}

/** One operator block of the filter-form schema (the shape
 *  FilterWidget/useFilterSchema expects per filterable field): a KNOWN
 *  mapped fieldType picks the typed operator set and value editors — the
 *  operator list and value input depend on the type exactly like normal
 *  filters — everything else gets the generic set. */
function operatorBlock(key: string, label: string, group?: string, fieldType?: string): AnyField {
    const typedOperators = fieldType !== undefined ? TYPED_OPERATOR_KEYS[fieldType] : undefined;
    const valueType = typedOperators !== undefined && fieldType !== undefined ? fieldType : 'unknown';
    const operatorFields: Record<string, AnyField> = {};
    for (const op of typedOperators ?? GENERIC_OPERATOR_KEYS) {
        operatorFields[op] = valueField(key, op, valueType);
    }
    return {
        _hid: `workflowConditions.${key}`,
        type: 'field',
        bundle: BUNDLE,
        fieldType: 'block',
        name: key,
        label,
        optional: true,
        ...(group !== undefined ? { group } : {}),
        fields: operatorFields,
    };
}

/**
 * The filter-form schema FilterWidget edits, built from the node's grouped
 * CONTEXT PATH options (conditions evaluate against the job context root at
 * runtime, so those paths ARE the field list) plus a `__default__` wildcard
 * block: the field side is freeSolo, and arbitrary paths / `{{…}}` computed
 * keys fall back to the generic operator set and raw value editor. Options
 * carrying a known fieldType get typed blocks (see operatorBlock).
 */
export function buildConditionsFilterSchema(options: ConditionFieldOption[]): IFilter {
    const fields: Record<string, AnyField> = {};
    for (const option of options) {
        fields[option.path] = operatorBlock(option.path, option.label, option.group, option.fieldType);
    }
    fields[FILTER_DEFAULT_FIELD_KEY] = operatorBlock(FILTER_DEFAULT_FIELD_KEY, 'Custom path');
    return { filters: { items: { fields } } } as unknown as IFilter;
}

/** True for a `{ $op: … }` operator map (as opposed to a short-form literal
 *  value or a nested document match). */
function isOperatorObject(value: unknown): value is Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const keys = Object.keys(value);
    return keys.length > 0 && keys.every((key) => key.startsWith('$'));
}

/** Normalize the mingo short form `{ key: literal }` to `{ key: { $eq:
 *  literal } }` so the builder can show it — semantically identical. */
function normalizeConditionFields(fields: Record<string, unknown>): Record<string, unknown> {
    const normalized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
        normalized[key] = isOperatorObject(value) ? value : { $eq: value };
    }
    return normalized;
}

/** The operator keys the builder OFFERS for a condition key: the typed set
 *  of a known option fieldType, the generic set otherwise (untyped options,
 *  custom freeSolo paths, computed `{{…}}` keys). */
function offeredOperatorKeys(key: string, fieldOptions: ConditionFieldOption[]): readonly string[] {
    const fieldType = fieldOptions.find((option) => option.path === key)?.fieldType;
    const typed = fieldType !== undefined ? TYPED_OPERATOR_KEYS[fieldType] : undefined;
    return typed ?? GENERIC_OPERATOR_KEYS;
}

/** What the builder can represent — and thus what an edit round trip would
 *  save back: per-key conditions using the operators OFFERED for that key
 *  (type-dependent, see offeredOperatorKeys). Field keys themselves are
 *  never lossy (the field side is freeSolo: any context path or computed
 *  `{{…}}` key); `$and`/`$or` groups and unoffered operators fall out of
 *  this projection. */
function builderProjection(fields: Record<string, unknown>, fieldOptions: ConditionFieldOption[]): Record<string, unknown> {
    const projected: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
        if (key.startsWith('$')) continue;
        if (!isOperatorObject(value)) continue;
        const offered = offeredOperatorKeys(key, fieldOptions);
        const operators: Record<string, unknown> = {};
        for (const [op, operand] of Object.entries(value)) {
            if (offered.includes(op)) operators[op] = operand;
        }
        if (Object.keys(operators).length > 0) projected[key] = operators;
    }
    return projected;
}

/** True when the visual builder cannot fully represent `conditions` — an
 *  edit round trip would silently drop or replace something ($and/$or
 *  groups, operators not offered for the key's type, unreadable values).
 *  Such conditions fall back to the raw JSON editor. Pass the node's field
 *  options so per-key operator availability matches the built schema. */
export function isLossyConditions(conditions: unknown, fieldOptions: ConditionFieldOption[] = []): boolean {
    const parsed = parseWorkflowConditions(conditions);
    if (parsed === undefined) return true; // unreadable — never replace it blindly
    if (Object.keys(parsed).length === 0) return false;
    const normalized = normalizeConditionFields(parsed);
    return stableStringify(builderProjection(normalized, fieldOptions)) !== stableStringify(normalized);
}

/** config.conditions (plain mingo object — or, tolerantly, a JSON string /
 *  IFilter wrapper, read via the SHARED engine parser) → the IFilter shape
 *  FilterWidget edits. Short-form literals are normalized to `$eq`. */
export function conditionsToFilter(conditions: unknown): IFilter | undefined {
    const fields = parseWorkflowConditions(conditions);
    if (fields === undefined || Object.keys(fields).length === 0) return undefined;
    return { _hid: '', fields: normalizeConditionFields(fields) } as unknown as IFilter;
}

/** Fallback editor schema: one raw `unknown` (JSON) field. */
const rawConditionsSchema: ISchema = {
    conditions: {
        _hid: 'workflowNodeConditionsRaw',
        type: 'field',
        bundle: BUNDLE,
        fieldType: 'unknown',
        name: 'conditions',
        label: 'Conditions',
        optional: true,
    },
};

type WorkflowConditionsBuilderProps = {
    /** The raw conditions value (config.conditions / one switch case's
     *  conditions). */
    conditions: unknown;
    /** Receives the PLAIN mingo condition object on builder edits — or the
     *  raw editor value verbatim in the lossy fallback. */
    onChange: (conditions: unknown) => void;
    /** Grouped context-path options (see conditionFieldOptions). */
    fieldOptions: ConditionFieldOption[];
    /** Unique id scoping the raw-fallback form (per node / per case). */
    rawFormId: string;
};

/**
 * Filter builder for a `conditions` value (If/While config, Switch cases):
 * the reusable FilterWidget over a synthetic filter schema whose field side
 * is the node's grouped CONTEXT PATH options with freeSolo (arbitrary paths
 * and `{{…}}` computed keys type through). Persists the PLAIN mingo
 * condition object (`filter.fields`) — the shape the engine evaluates
 * against the job context root. Data-input pills stay off on purpose: the
 * VALUE side is compared literally (dynamic lookups belong into the field
 * key, as a context path or computed `{{…}}` key).
 *
 * Lossy gate (checked ONCE on mount — hosts remount per node/case via key):
 * conditions the builder cannot fully represent ($or/$and, operators not
 * offered for the key's type, or an unreadable value) would be silently
 * REPLACED by whatever the builder saves — those fall back to a raw JSON
 * editor with a hint.
 */
export function WorkflowConditionsBuilder({ conditions, onChange, fieldOptions, rawFormId }: WorkflowConditionsBuilderProps) {
    // fieldTypes are part of the signature: they decide each path's operator
    // set and value editor.
    const optionsSignature = fieldOptions.map((option) => `${option.path}:${option.fieldType ?? ''}`).join(' ');
    const filterSchema = useMemo<IFilter>(
        () => buildConditionsFilterSchema(fieldOptions),
        [optionsSignature], // eslint-disable-line react-hooks/exhaustive-deps
    );

    // Mount-scoped on purpose: the verdict must not flip mid-edit while the
    // builder writes back.
    const [lossy] = useState<boolean>(() => isLossyConditions(conditions, fieldOptions));

    const value = useMemo<IFilter | undefined>(
        () => conditionsToFilter(conditions),
        [conditions],
    );

    const handleBuilderChange = useCallback((filter: IFilter | undefined) => {
        const fields = filter?.fields as Record<string, unknown> | undefined;
        onChange(fields && Object.keys(fields).length > 0 ? fields : {});
    }, [onChange]);

    const handleRawChange = useCallback((values: IValues) => {
        onChange(values.conditions);
    }, [onChange]);

    if (lossy) {
        return <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                <T>These conditions use operators or groupings the visual builder cannot represent — edit the raw value so nothing gets lost.</T>
            </Typography>
            <Form
                showSaveButton={false}
                hid={'workflowNodeConditionsRawEdit'}
                key={`conditions-raw-${rawFormId}`}
                name="workflowNodeConditionsRawEdit"
                schema={rawConditionsSchema}
                values={{ _hid: '', conditions }}
                onChange={handleRawChange}
                publishContext={false}
            />
        </>;
    }

    return <FilterWidget
        filterSchema={filterSchema}
        value={value}
        onChange={handleBuilderChange}
        freeSoloFields
    />;
}

/**
 * Conditions builder for a node's `config.conditions` (If/While): field keys
 * are context paths (`trigger.…`, `nodes.<id>.…`, `vars.…`, `workflow.…`,
 * `loop.…`, `currentUser.…`) or computed `{{…}}` keys, evaluated by the
 * engine against the job context root.
 */
export default function WorkflowConditionsEditor({ node }: { node: Node<WorkflowNodeData> }) {
    const { setNodeConfig } = useWorkflowDesignerActions();
    const nodes = useWorkflowNodes();
    const edges = useWorkflowEdges();

    const fieldOptions = useMemo<ConditionFieldOption[]>(
        () => conditionFieldOptions(node.id, nodes, edges),
        [node.id, nodes, edges],
    );

    const handleChange = useCallback((conditions: unknown) => {
        setNodeConfig(node.id, {
            ...node.data.config,
            conditions,
        });
    }, [setNodeConfig, node.id, node.data.config]);

    return <WorkflowConditionsBuilder
        conditions={node.data.config.conditions}
        onChange={handleChange}
        fieldOptions={fieldOptions}
        rawFormId={node.id}
    />;
}
