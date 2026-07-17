import type { FieldPath, IEntity, IFieldsInputWidgetProps, ISchema, IValues } from 'herp-types';
import React, { useCallback, useMemo, useState } from 'react';
import { Autocomplete, Box, FormControl, FormHelperText, FormLabel, IconButton, TextField, Typography } from '@mui/material';
import red from '@mui/material/colors/red';
import RemoveIcon from '@mui/icons-material/Remove';
import Form from '../../../../../components/forms/Form';
import FieldUnknownDefault from '../../../../../components/fields/inputWidgets/unknown/FieldUnknownDefault';
import T, { useT } from '../../../../../components/translation/Translation';
import HtmlComment from '../../../../../utils/HtmlComment';
import useConfiguration from '../../../../../utils/useConfiguration';
import { useWorkflowRestoreVersion } from '../WorkflowDesignerContext';
import { useNodeEdit } from './NodeEditContext';

/**
 * Entity content editor for the `content` input of the Create-Data and
 * Update-Data nodes: instead of the raw JSON blob (FieldUnknownDefault) the
 * user builds the record through a real nested <Form> derived from the
 * configured entity's schema. Every field can alternatively hold a `{{...}}`
 * expression — the Form system's own data-input layer provides that per
 * field (`allowDataInput`), no custom toggle here.
 *
 * Plugged into the node INPUTS <Form> via `overrides.componentByPath` (see
 * WorkflowSidebarNodeEdit); the entity binding comes from the sibling CONFIG
 * form through NodeEditContext. Emits ONE plain content object upward —
 * exactly the shape the engine consumes today (plain values; expressions as
 * strings), no wrapper objects.
 *
 * Graceful fallback to the plain FieldUnknownDefault whenever no entity form
 * can be built: bundle/entity missing or expression-bound, entity fetch
 * failed / entity without editable fields, or the stored content is not a
 * plain object (e.g. one whole-object expression string).
 */

export const CREATE_DATA_NODE_TYPE = 'workflow/data/create';
export const UPDATE_DATA_NODE_TYPE = 'workflow/data/update';

/** Node types whose `content` input renders through this widget. */
export const ENTITY_CONTENT_NODE_TYPES: readonly string[] = [CREATE_DATA_NODE_TYPE, UPDATE_DATA_NODE_TYPE];

export type ContentEditMode = 'create' | 'update';

/** Auto-merged system fields — read-only bookkeeping, excluded from the
 *  editable form (values under these keys are still preserved untouched). */
export const ENTITY_SYSTEM_FIELDS: readonly string[] = ['createdBy', 'createdAt', 'updatedBy', 'updatedAt', 'deleted'];

/** A statically usable binding name: a non-empty string WITHOUT `{{...}}` —
 *  expression bindings resolve at runtime only, so no entity schema can be
 *  fetched at design time. */
export function staticBindingName(value: unknown): string | undefined {
    if (typeof value !== 'string' || value === '') return undefined;
    if (value.includes('{{')) return undefined;
    return value;
}

/** The stored content input as a plain record. Empty object for unset values;
 *  `undefined` when the value exists but is NOT a plain object (a whole-value
 *  expression string, an array, …) — those stay in the raw editor. */
export function contentAsRecord(value: unknown): Record<string, unknown> | undefined {
    if (value === null || value === undefined) return {};
    if (typeof value !== 'object' || Array.isArray(value)) return undefined;
    return value as Record<string, unknown>;
}

/** The entity's editable fields: everything except the auto-merged system
 *  fields. */
export function editableEntityFields(fields: ISchema | undefined): ISchema {
    if (!fields) return {};
    const out: ISchema = {};
    for (const [name, field] of Object.entries(fields)) {
        if (ENTITY_SYSTEM_FIELDS.includes(name)) continue;
        out[name] = field;
    }
    return out;
}

/** Client-side partial transform (update = partial merge): every field
 *  rendered optional. Input is not mutated. */
export function toOptionalFields(fields: ISchema): ISchema {
    const out: ISchema = {};
    for (const [name, field] of Object.entries(fields)) {
        out[name] = { ...field, optional: true };
    }
    return out;
}

/** The schema subset for `keys` (in key order); keys without a matching
 *  entity field are skipped — they are preserved data, not form rows. */
export function schemaSubsetForKeys(fields: ISchema, keys: string[]): ISchema {
    const out: ISchema = {};
    for (const key of keys) {
        if (fields[key]) out[key] = fields[key];
    }
    return out;
}

export interface IAddFieldOption {
    /** The entity field name — becomes the content key. */
    name: string;
    label: string;
}

/** Update mode "Add field" options: editable entity fields not yet present in
 *  the content object. */
export function addFieldOptions(fields: ISchema, presentKeys: string[]): IAddFieldOption[] {
    return Object.entries(fields)
        .filter(([name]) => !presentKeys.includes(name))
        .map(([name, field]) => ({ name, label: field.label || name }));
}

/** Content keys the form does NOT render (unknown to the entity schema, or
 *  excluded system fields) — preserved untouched on every emit and listed in
 *  the muted note row. */
export function unmappedContentKeys(content: Record<string, unknown>, formFields: ISchema): string[] {
    return Object.keys(content).filter((key) => !formFields[key]);
}

/**
 * Compose the outgoing content object: the nested form's values for the
 * rendered keys merged with every non-rendered entry of the current content
 * (unknown keys, system-field values — never silently dropped). Key order
 * follows the current content, new keys append.
 *
 * The form payload omits empty (null) fields, so a rendered key missing from
 * `formValues` means "cleared": update mode keeps it as explicit `null` (the
 * row stays, partial-merge semantics — null the field), create mode drops it
 * (absence = not provided).
 */
export function composeContent(args: {
    mode: ContentEditMode;
    /** The node's current `content` input object. */
    current: Record<string, unknown>;
    /** The nested form's onChange payload, `_hid` already stripped. */
    formValues: Record<string, unknown>;
    /** The schema the nested form currently renders. */
    renderedFields: ISchema;
}): Record<string, unknown> {
    const { mode, current, formValues, renderedFields } = args;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(current)) {
        if (!renderedFields[key]) {
            out[key] = value; // preserved untouched
            continue;
        }
        if (key in formValues) {
            out[key] = formValues[key];
            continue;
        }
        if (mode === 'update') out[key] = null; // cleared row: explicit null
        // create: cleared key drops out
    }
    for (const [key, value] of Object.entries(formValues)) {
        if (renderedFields[key] && !(key in out)) out[key] = value;
    }
    return out;
}

/** Strip the nested form's `_hid` carrier. */
function stripFormHid(values: IValues): Record<string, unknown> {
    const { _hid: _drop, ...rest } = values;
    return rest;
}

function WorkflowEntityContentWidget(props: IFieldsInputWidgetProps<unknown>) {
    const t = useT();
    const { field, value, onChange, errorShow, error } = props;
    const path = useMemo<FieldPath>(() => props.path ? props.path : [], [props.path]);
    const nodeEdit = useNodeEdit();
    // Undo/redo replaces the node data wholesale — re-seed the nested form
    // (same reasoning as the sidebar's outer forms).
    const restoreVersion = useWorkflowRestoreVersion();
    const [addFieldInput, setAddFieldInput] = useState('');

    const mode: ContentEditMode | undefined = nodeEdit?.nodeTypeId === CREATE_DATA_NODE_TYPE
        ? 'create'
        : nodeEdit?.nodeTypeId === UPDATE_DATA_NODE_TYPE
            ? 'update'
            : undefined;
    const bundleName = staticBindingName(nodeEdit?.config.bundle);
    const entityName = staticBindingName(nodeEdit?.config.entity);
    const content = useMemo(() => contentAsRecord(value), [value]);

    const entityPath = mode && bundleName && entityName ? `/entities/${bundleName}/${entityName}` : undefined;
    const entityQuery = useConfiguration<IEntity>(entityPath);
    const entityFields = entityQuery.data?.fields;

    const formFields = useMemo(() => editableEntityFields(entityFields), [entityFields]);
    const contentKeys = useMemo(() => content ? Object.keys(content) : [], [content]);
    const formSchema = useMemo<ISchema>(
        () => mode === 'update'
            ? toOptionalFields(schemaSubsetForKeys(formFields, contentKeys))
            : formFields,
        [mode, formFields, contentKeys],
    );
    const remainingFields = useMemo(() => addFieldOptions(formFields, contentKeys), [formFields, contentKeys]);
    const unmappedKeys = useMemo(() => content ? unmappedContentKeys(content, formFields) : [], [content, formFields]);
    const formValues = useMemo<IValues>(() => ({ _hid: '', ...(content ?? {}) }), [content]);

    const handleFormChange = useCallback((values: IValues) => {
        if (!mode || !content) return;
        onChange(composeContent({
            mode,
            current: content,
            formValues: stripFormHid(values),
            renderedFields: formSchema,
        }), path);
    }, [mode, content, formSchema, onChange, path]);

    const addKey = useCallback((name: string) => {
        if (!content) return;
        // Emit immediately: the key becomes part of the node's draft state
        // (row list derives from the content keys; undo/redo restores it).
        onChange({ ...content, [name]: null }, path);
    }, [content, onChange, path]);

    const removeKey = useCallback((name: string) => {
        if (!content) return;
        const { [name]: _removed, ...rest } = content;
        onChange(rest, path);
    }, [content, onChange, path]);

    // Update mode: append a hover-revealed remove button to every top-level
    // row (removing deletes the key). Top-level rows carry a single-segment
    // path — nested layers are not wrapped (see Form.fieldWrapper).
    const removableRow = useCallback((row: { children: React.ReactElement, path: FieldPath }) => (
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, '&:hover .entity-content-row-remove': { opacity: 1 } }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>{row.children}</Box>
            <IconButton
                className="entity-content-row-remove"
                aria-label="Remove field"
                data-testid="button-remove-content-field"
                onClick={() => removeKey(String(row.path[0]))}
                sx={{
                    mt: 3.5,
                    width: '25px',
                    height: '25px',
                    minWidth: '25px',
                    minHeight: '25px',
                    backgroundColor: red[700],
                    color: '#fff',
                    opacity: 0,
                    transition: 'opacity 300ms ease-out',
                }}
            >
                <RemoveIcon fontSize="small" />
            </IconButton>
        </Box>
    ), [removeKey]);

    // ── Fallback: no entity form derivable → the plain JSON/expression editor
    // (never a dead field). Covers: foreign node type (no NodeEditContext /
    // not create/update), missing or expression-bound bundle/entity, content
    // that is not a plain object, fetch errors, and entities without editable
    // fields (incl. the empty not-found response).
    const showFallback = !mode
        || !bundleName
        || !entityName
        || content === undefined
        || entityQuery.isError
        || (entityQuery.isSuccess && Object.keys(formFields).length === 0);

    if (showFallback) {
        return <FieldUnknownDefault {...props} />;
    }

    // Entity fetch in flight — the sidebar renders again as soon as the
    // (long-cached) query settles into the form or the fallback.
    if (!entityQuery.data) {
        return null;
    }

    const helperText = errorShow && error
        ? t(error)
        : field.description
            ? t(field.description)
            : '';

    return <>
        <HtmlComment text="Input Widget: WorkflowEntityContentWidget" />
        <FormControl component="fieldset" error={errorShow && !!error} sx={{ width: '100%', mt: 2, mb: 1 }}>
            <FormLabel component="legend" required={mode === 'create' && !field.optional}>
                <T>{field.label}</T>
            </FormLabel>

            {mode === 'update' && Object.keys(formSchema).length === 0 && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    <T>No fields yet — add the fields this node should update.</T>
                </Typography>
            )}

            <Form
                showSaveButton={false}
                hid={'workflowEntityContentEdit'}
                key={`${bundleName}/${entityName}`}
                name="workflowEntityContentEdit"
                schema={formSchema}
                values={formValues}
                onChange={handleFormChange}
                publishContext={false}
                allowDataInput
                dataInputScope={props.formConfiguration?.dataInputScope}
                resetSignal={restoreVersion}
                fieldWrapper={mode === 'update' ? removableRow : undefined}
                configuration={{
                    // Draft state: keep transiently invalid values (e.g. an
                    // expression string in a number field) in the payload —
                    // the compose step's replace semantics would otherwise
                    // silently delete the stored value.
                    emitInvalidValues: true,
                }}
            />

            {mode === 'update' && remainingFields.length > 0 && (
                <Autocomplete<IAddFieldOption>
                    options={remainingFields}
                    value={null}
                    inputValue={addFieldInput}
                    onInputChange={(_, next, reason) => setAddFieldInput(reason === 'reset' ? '' : next)}
                    onChange={(_, picked) => { if (picked) addKey(picked.name); }}
                    getOptionLabel={(option) => option.label !== option.name ? `${option.label} (${option.name})` : option.name}
                    isOptionEqualToValue={(a, b) => a.name === b.name}
                    size="small"
                    blurOnSelect
                    fullWidth
                    renderInput={(params) => (
                        <TextField {...params} label={t('Add field')} margin="normal" />
                    )}
                />
            )}

            {unmappedKeys.length > 0 && (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                    <T>Unmapped keys (kept as-is)</T>: {unmappedKeys.join(', ')}
                </Typography>
            )}

            {helperText && <FormHelperText>{helperText}</FormHelperText>}
        </FormControl>
    </>;
}

// The widget manages the whole content object itself (the nested form's
// data-input layer covers per-field expressions) — a field-level Static/
// Dynamic toggle around it would stringify the object. Skip Field.tsx's
// DataInputWrapper; the fallback branch (FieldUnknownDefault) renders its
// own DataInput, same as before this widget existed.
WorkflowEntityContentWidget.hasDataInput = true;

export default WorkflowEntityContentWidget;
