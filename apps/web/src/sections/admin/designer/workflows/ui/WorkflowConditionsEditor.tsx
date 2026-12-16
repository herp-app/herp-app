import type { FilterOperatorKey } from 'herp-core';
import type { IFilter, ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import type { Node } from 'reactflow';
import type { ConditionFieldOption } from '../nodeOutputSchemas';
import type { WorkflowNodeData } from '../workflowTypes';
import { useCallback, useMemo, useState } from 'react';
import { FILTER_OPERATORS, filterOperatorKeysForFieldType, isOperatorObject } from 'herp-core';
import { parseWorkflowConditions } from 'herp-types';
import { stableStringify } from 'herp-types/utils';
import T from '../../../../../components/translation/Translation';
import Form from '../../../../../components/forms/Form';
import FilterWidget from '../../../../../components/filter/FilterWidget';
import { FILTER_DEFAULT_FIELD_KEY } from '../../../../../components/filter/filterWidget/useFilterSchema';
import { useWorkflowDesignerActions, useWorkflowEdges, useWorkflowNodes } from '../WorkflowDesignerContext';
import { conditionFieldOptions } from '../nodeOutputSchemas';
import useEntitySchemas from '../useEntitySchemas';
import { syntheticField } from '../utils/syntheticFields';
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file Editor for the conditions of workflow nodes: a filter builder over the context paths a node
 * can read.
 */

/** Generic operator set for paths whose value shape is unknown at design
 *  time (untyped options, freeSolo custom paths, computed `{{…}}` keys):
 *  the full comparison range with `unknown` value inputs (JSON/text editor —
 *  numbers stay numbers, strings stay strings). The engine's loose
 *  comparison makes cross-type operands behave at runtime. Workflow-builder
 *  specific (deliberately no $regex on untyped values) — labels and typed
 *  sets come from the SHARED filterOperators module of herp-core. */
const GENERIC_OPERATOR_KEYS: readonly FilterOperatorKey[] = ['$eq', '$ne', '$gt', '$gte', '$lt', '$lte', '$in', '$exists'];

/** The path fieldTypes whose value editor is SELF-CONTAINED (the type name
 *  alone determines the input widget). Types whose value editor needs field
 *  config beyond the type name (enumeration items, reference entities,
 *  multiple items, …) and `unknown` keep the generic treatment above. */
const SELF_CONTAINED_FIELD_TYPES: readonly string[] = ['string', 'number', 'boolean', 'date'];

/** The typed operator set for a self-contained path fieldType — sourced from
 *  the shared filter-operator tables ("form" mode, exactly what the api's
 *  normal filter builder offers for these types); undefined keeps the
 *  generic treatment. */
function typedOperatorKeys(fieldType: string | undefined): readonly FilterOperatorKey[] | undefined {
    if (fieldType === undefined || !SELF_CONTAINED_FIELD_TYPES.includes(fieldType)) return undefined;
    return filterOperatorKeysForFieldType(fieldType, 'form');
}

type AnyField = Record<string, unknown>;

/** Value editor field for one operator of a block, typed by the path's
 *  fieldType where known (`unknown` otherwise). Label and value shape come
 *  from the shared operator descriptor — the same shapes the api's
 *  FilterFormSchema produces: `$in` (multiple-of-type) wraps the type in a
 *  multiple, `$exists` (boolean) is a toggle, same-type operators (incl.
 *  `$regex`, offered for string paths only) take one value of the type. */
function valueField(key: string, op: FilterOperatorKey, valueType: string): AnyField {
    const descriptor = FILTER_OPERATORS[op];
    const base = syntheticField(`workflowConditions.${key}.${op}`, op.slice(1), valueType, descriptor.label) as unknown as AnyField;
    if (descriptor.valueShape === 'multiple-of-type') {
        return {
            ...base,
            fieldType: 'multiple',
            items: { ...base, _hid: `${String(base._hid)}.item`, name: 'item', label: 'Item' },
        };
    }
    if (descriptor.valueShape === 'boolean') {
        return { ...base, fieldType: 'boolean' };
    }
    return base;
}

/** One operator block of the filter-form schema (the shape
 *  FilterWidget/useFilterSchema expects per filterable field): a KNOWN
 *  mapped fieldType picks the typed operator set and value editors — the
 *  operator list and value input depend on the type exactly like normal
 *  filters — everything else gets the generic set. */
function operatorBlock(key: string, label: string, group?: string, fieldType?: string): AnyField {
    const typedOperators = typedOperatorKeys(fieldType);
    const valueType = typedOperators !== undefined && fieldType !== undefined ? fieldType : 'unknown';
    const operatorFields: Record<string, AnyField> = {};
    for (const op of typedOperators ?? GENERIC_OPERATOR_KEYS) {
        operatorFields[op] = valueField(key, op, valueType);
    }
    return syntheticField(`workflowConditions.${key}`, key, 'block', label, {
        ...(group !== undefined ? { group } : {}),
        fields: operatorFields,
    }) as unknown as AnyField;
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
    return typedOperatorKeys(fieldType) ?? GENERIC_OPERATOR_KEYS;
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
    conditions: syntheticField('workflowNodeConditionsRaw', 'conditions', 'unknown', 'Conditions'),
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
            <Text className={u.mb1} variant="body2" color="muted">
                <T>These conditions use operators or groupings the visual builder cannot represent — edit the raw value so nothing gets lost.</T>
            </Text>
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
    // Entity schemas of upstream fetch bindings: conditions offer typed
    // `nodes.<id>.content.<field>` paths instead of one opaque `content`.
    const entitySchemas = useEntitySchemas(nodes);

    const fieldOptions = useMemo<ConditionFieldOption[]>(
        () => conditionFieldOptions(node.id, nodes, edges, entitySchemas),
        [node.id, nodes, edges, entitySchemas],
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
