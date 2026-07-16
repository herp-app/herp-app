import type { IFilter, ISchema, IValues } from 'herp-types';
import type { Node } from 'reactflow';
import type { WorkflowNodeData } from '../workflowTypes';
import { useCallback, useMemo, useState } from 'react';
import { Typography } from '@mui/material';
import { parseWorkflowConditions } from 'herp-types';
import { stableStringify } from 'herp-types/utils';
import T from '../../../../../components/translation/Translation';
import Form from '../../../../../components/forms/Form';
import FilterWidget from '../../../../../components/filter/FilterWidget';
import { useWorkflowDesignerActions } from '../WorkflowDesignerContext';

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** Operators offered per input key — inputs are freeform (shape unknown), so
 *  every key gets the generic comparison set with `unknown` value inputs
 *  (JSON/text editor: numbers stay numbers, strings stay strings). */
const OPERATORS: Array<{ op: string; label: string }> = [
    { op: '$eq', label: 'equal' },
    { op: '$ne', label: 'not equal' },
    { op: '$gt', label: 'greater than' },
    { op: '$gte', label: 'greater or equal' },
    { op: '$lt', label: 'less than' },
    { op: '$lte', label: 'less or equal' },
    { op: '$in', label: 'one of' },
    { op: '$exists', label: 'exists' },
];

const SUPPORTED_OPERATORS = new Set(OPERATORS.map(({ op }) => op));

type AnyField = Record<string, unknown>;

function valueField(key: string, op: string, label: string): AnyField {
    const base: AnyField = {
        _hid: `workflowConditions.${key}.${op}`,
        type: 'field',
        bundle: BUNDLE,
        fieldType: 'unknown',
        name: op.slice(1),
        label,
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
    return base;
}

/** The filter-form schema shape FilterWidget/useFilterSchema expects
 *  (`filters.items.fields`, one operator-block per filterable field) — built
 *  from the node's INPUT KEYS: If conditions match against the resolved
 *  inputs at runtime, so the input keys ARE the field list. */
function buildInputFilterSchema(inputKeys: string[]): IFilter {
    const fields: Record<string, AnyField> = {};
    for (const key of inputKeys) {
        const operatorFields: Record<string, AnyField> = {};
        for (const { op, label } of OPERATORS) {
            operatorFields[op] = valueField(key, op, label);
        }
        fields[key] = {
            _hid: `workflowConditions.${key}`,
            type: 'field',
            bundle: BUNDLE,
            fieldType: 'block',
            name: key,
            label: key,
            optional: true,
            fields: operatorFields,
        };
    }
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

/** What the builder can represent — and thus what an edit round trip would
 *  save back: conditions on the node's input keys using the supported
 *  operator set. Everything else ($or/$and, unknown operators, keys that are
 *  not inputs) falls out of this projection. */
function builderProjection(fields: Record<string, unknown>, inputKeys: string[]): Record<string, unknown> {
    const projected: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
        if (!inputKeys.includes(key)) continue;
        if (!isOperatorObject(value)) continue;
        const operators: Record<string, unknown> = {};
        for (const [op, operand] of Object.entries(value)) {
            if (SUPPORTED_OPERATORS.has(op)) operators[op] = operand;
        }
        if (Object.keys(operators).length > 0) projected[key] = operators;
    }
    return projected;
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

/**
 * Filter builder for a node's `config.conditions` (If/While): the reusable
 * FilterWidget over a synthetic filter schema derived from the node's input
 * keys. Persists the PLAIN mingo condition object (`filter.fields`) — the
 * same shape the engine always evaluated, so existing workflows keep working
 * and the yml stays expression-free. Data-input pills are off on purpose:
 * node `config` is never expression-resolved at runtime (dynamic values
 * belong into the INPUTS, conditions then compare the input key).
 *
 * Lossy gate (checked ONCE on mount): conditions the builder cannot fully
 * represent ($or/$and, unsupported operators, keys that are no inputs, or an
 * unreadable value) would be silently REPLACED by whatever the builder saves
 * — those fall back to a raw JSON editor with a hint instead.
 */
export default function WorkflowConditionsEditor({ node }: { node: Node<WorkflowNodeData> }) {
    const { setNodeConfig } = useWorkflowDesignerActions();

    const inputKeys = Object.keys(node.data.inputs);
    const inputKeysSignature = inputKeys.join(' ');
    const filterSchema = useMemo<IFilter>(
        () => buildInputFilterSchema(inputKeys),
        [inputKeysSignature], // eslint-disable-line react-hooks/exhaustive-deps
    );

    // Mount-scoped on purpose (the sidebar remounts per node via key): the
    // verdict must not flip mid-edit while the builder writes back.
    const [lossy] = useState<boolean>(() => {
        const parsed = parseWorkflowConditions(node.data.config.conditions);
        if (parsed === undefined) return true; // unreadable — never replace it blindly
        if (Object.keys(parsed).length === 0) return false;
        const normalized = normalizeConditionFields(parsed);
        return stableStringify(builderProjection(normalized, inputKeys)) !== stableStringify(normalized);
    });

    const value = useMemo<IFilter | undefined>(
        () => conditionsToFilter(node.data.config.conditions),
        [node.data.config.conditions],
    );

    const handleChange = useCallback((filter: IFilter | undefined) => {
        const fields = filter?.fields as Record<string, unknown> | undefined;
        setNodeConfig(node.id, {
            ...node.data.config,
            conditions: fields && Object.keys(fields).length > 0 ? fields : {},
        });
    }, [setNodeConfig, node.id, node.data.config]);

    const handleRawChange = useCallback((values: IValues) => {
        setNodeConfig(node.id, {
            ...node.data.config,
            conditions: values.conditions,
        });
    }, [setNodeConfig, node.id, node.data.config]);

    if (lossy) {
        return <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                <T>These conditions use operators or keys the visual builder cannot represent — edit the raw value so nothing gets lost.</T>
            </Typography>
            <Form
                showSaveButton={false}
                hid={'workflowNodeConditionsRawEdit'}
                key={`conditions-raw-${node.id}`}
                name="workflowNodeConditionsRawEdit"
                schema={rawConditionsSchema}
                values={{ _hid: '', conditions: node.data.config.conditions }}
                onChange={handleRawChange}
                publishContext={false}
            />
        </>;
    }

    if (inputKeys.length === 0) {
        return <Typography variant="body2" color="text.secondary">
            <T>Add inputs first — conditions are evaluated against this node's inputs.</T>
        </Typography>;
    }

    return <FilterWidget
        filterSchema={filterSchema}
        value={value}
        onChange={handleChange}
    />;
}
