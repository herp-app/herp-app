import type { IField, IFieldsInputWidgetProps, IFieldTypeInformation, IFieldWidget, ISchema, IValues } from 'herp-types';
import type { IFieldDynamicDocumentSchema } from 'herp-types';
import {
    Box, Button, Chip, Dialog, DialogContent, DialogTitle, Divider, FormHelperText,
    IconButton, List, ListItemButton, ListItemText, Stack, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import T, { useT } from '../../../translation/Translation';
import Form from '../../../forms/Form';
import useConfiguration from '../../../../utils/useConfiguration';
import { useFormField } from '../../../forms/formContext/FormContext';
import { getHid } from '../../../../utils/helper';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';

/** Field-definition keys the settings form may edit. Identity and wiring keys
 *  (`_hid`, `type`, `bundle`, `fieldType`, widgets, …) are managed by the
 *  widget itself, so they never reach the form. */
const EDITABLE_SETTINGS = [
    'label', 'name', 'description', 'optional', 'defaultValue',
    'items', 'reference', 'assetType', 'options', 'format',
];

/** Container types the manager cannot author yet — see the note below. */
const UNSUPPORTED_TYPES = ['multiple', 'document', 'block', 'dynamicDocumentSchema', 'dynamicDocumentValues', 'schema', 'keyValue', 'hid', 'unknown'];

interface IConfiguration extends IValues {
    /** Wording of the add button, e.g. "Add attribute". */
    addLabel?: string;
    /** Shown while nothing has been defined yet. */
    emptyHint?: string;
}

type SchemaEntry = IField;

/**
 * A new entry gets its own hid right away. Selection and the settings form bind
 * to it, so renaming an entry — which rotates its schema key — never pulls the
 * form out from under the user mid-keystroke. The backend assigns the very same
 * shape by default, so a saved entry keeps its identity.
 */
function generateEntryHid(fieldType: string): string {
    let id = '';
    while (id.length < 24) id += Math.floor(Math.random() * 16).toString(16);
    return `Field__${fieldType}.${id}`;
}

/** Identity of an entry: its hid, falling back to the schema key. */
function entryId(key: string, entry: SchemaEntry): string {
    const hid = (entry as { _hid?: unknown })._hid;
    return typeof hid === 'string' && hid ? hid : key;
}

/** Entry as the settings form sees it: the definition plus the role annotation,
 *  with the opaque meta bag left out entirely (never fed back as `undefined`,
 *  which would wipe annotations the form does not know about). */
function buildSeed(entry: SchemaEntry): IValues {
    const seed: Record<string, unknown> = {};
    for (const key of EDITABLE_SETTINGS) {
        if (key in entry) seed[key] = (entry as Record<string, unknown>)[key];
    }
    return seed as unknown as IValues;
}

/** Machine name derived from a label, used as the schema key of a new entry. */
function toKey(label: string, taken: string[]): string {
    const base = label
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^A-Za-z0-9]+(.)?/g, (_all, next: string | undefined) => (next ? next.toUpperCase() : ''))
        .replace(/^[0-9]+/, '');
    const candidate = base ? base[0].toLowerCase() + base.slice(1) : 'field';
    if (!taken.includes(candidate)) return candidate;
    let index = 2;
    while (taken.includes(`${candidate}${index}`)) index++;
    return `${candidate}${index}`;
}

/**
 * Authoring surface for a schema that lives on a RECORD — e.g. the attribute
 * definition of a product.
 *
 * Unlike the designer's structure editor this writes no configuration: entries
 * are plain field definitions inside the field's value, saved with the record
 * through the normal form. The settings form is built from the chosen type's
 * own definition schema (`/fields/types`), so every field type brings its own
 * settings and widgets without this component knowing them.
 *
 * Not yet authorable here: repeatable groups (`multiple` of a flat document).
 * The field type accepts them, so they can be defined in configuration — the
 * manager needs a nested editor for them, which is a follow-up.
 */
function FieldDynamicDocumentSchemaDefault(
    props: IFieldsInputWidgetProps<ISchema, IFieldDynamicDocumentSchema, IFieldWidget<IConfiguration>>,
) {
    const t = useT();
    const { field, path, value, widget, onChange, onFocus, onBlur, focusingUsers, editedUsers, error, errorShow } = props;

    // TEMPORARY probe — what does this client hold right now?
    console.debug('[attrManager] render value:', value && typeof value === 'object' ? Object.keys(value) : value);

    const schema = useMemo<ISchema>(() => (value && typeof value === 'object' ? value : {}), [value]);
    const entries = useMemo(() => Object.entries(schema) as Array<[string, SchemaEntry]>, [schema]);

    const [selectedId, setSelectedId] = useState<string | undefined>(
        entries[0] ? entryId(entries[0][0], entries[0][1]) : undefined,
    );

    // Entries inherited from the referenced record (e.g. a product type). They
    // can be REFINED here — narrowed, not replaced — so they are listed and
    // editable, with the narrowing rule enforced on save (composeEffectiveSchema).
    const inheritFrom = (field as { inheritFrom?: { referenceField: string; schemaField: string } }).inheritFrom;
    const parentPath = useMemo(
        () => (inheritFrom ? [...path.slice(0, -1), inheritFrom.referenceField].join('.') : ''),
        [path, inheritFrom],
    );

    const parentState = useFormField(parentPath);
    const parentHid = inheritFrom ? (getHid(parentState?.value) || String(parentState?.value ?? '')) : '';
    const [, parentBundle, parentEntity] = parentHid.includes('.') ? parentHid.split('.')[0].split('__') : [];
    const { data: parentSchema } = useConfiguration<{ schema?: ISchema }>(
        inheritFrom && parentHid.includes('.') && parentBundle && parentEntity
            ? `/content/${parentBundle}/${parentEntity}/${parentHid}/schema/${inheritFrom.schemaField}`
            : undefined,
    );
    const inheritedEntries = useMemo(
        () => Object.entries((parentSchema?.schema ?? {}) as ISchema) as Array<[string, SchemaEntry]>,
        [parentSchema],
    );

    /**
     * One row per entry: everything inherited first (marked refined once this
     * record narrowed it), then its own additions. A refinement shares the KEY
     * with what it refines — that is what ties the two together — so inherited
     * rows are addressed by key while own additions keep their hid identity.
     */
    const inheritedKeys = useMemo(() => new Set(inheritedEntries.map(([key]) => key)), [inheritedEntries]);
    const rows = useMemo(() => {
        const inheritedRows = inheritedEntries.map(([key, entry]) => ({
            id: `inherited:${key}`,
            key,
            entry: (schema[key] ?? entry) as SchemaEntry,
            inherited: true,
            refined: key in schema,
        }));
        const ownRows = entries
            .filter(([key]) => !inheritedKeys.has(key))
            .map(([key, entry]) => ({ id: entryId(key, entry), key, entry, inherited: false, refined: false }));
        return [...inheritedRows, ...ownRows];
    }, [inheritedEntries, entries, schema, inheritedKeys]);

    const selectedRow = useMemo(() => rows.find(row => row.id === selectedId), [rows, selectedId]);
    const selectedKey = selectedRow?.key;
    const [pickerOpen, setPickerOpen] = useState(false);

    const { data: fieldTypes } = useConfiguration<Array<IFieldTypeInformation>>('/fields/types');


    const allowedFieldTypes = (field.options as { allowedFieldTypes?: string[] } | undefined)?.allowedFieldTypes;
    const maxFields = (field.options as { maxFields?: number } | undefined)?.maxFields;

    const offeredTypes = useMemo(() => {
        const types = Array.isArray(fieldTypes) ? fieldTypes : [];
        return types.filter(type =>
            !UNSUPPORTED_TYPES.includes(type.fieldType)
            && (!allowedFieldTypes?.length || allowedFieldTypes.includes(type.fieldType)),
        );
    }, [fieldTypes, allowedFieldTypes]);

    const selected = selectedRow?.entry;
    const selectedType = useMemo(
        () => offeredTypes.find(type => type.fieldType === selected?.fieldType),
        [offeredTypes, selected],
    );

    /** The chosen type's own settings schema, reduced to the editable keys. */
    const settingsSchema = useMemo<ISchema | undefined>(() => {
        if (!selectedType?.schema) return undefined;
        const output: ISchema = {};
        for (const [key, definition] of Object.entries(selectedType.schema)) {
            if (!EDITABLE_SETTINGS.includes(key)) continue;
            // A refinement is bound to the inherited entry by its key — renaming
            // it would silently turn the refinement into a new, unrelated field.
            if (key === 'name' && selectedRow?.inherited) continue;
            output[key] = definition;
        }
        return output;
    }, [selectedType, selectedRow]);

    /**
     * Seed for the settings form — captured once per selected entry. The form
     * owns its editing state from there on; pushing our updated values back in
     * would re-seed it on every keystroke and fight the caret.
     */
    const seedRef = useRef<{ id?: string; values?: IValues }>({});
    if (seedRef.current.id !== selectedId) {
        seedRef.current = {
            id: selectedId,
            values: selected ? buildSeed(selected) : undefined,
        };
    }
    const settingsValues = seedRef.current.values;

    /**
     * Always writes a map — an empty one when the last entry goes, never `null`.
     *
     * The collaboration document re-validates every patch in update mode, where
     * `null` means "reset": the key is dropped from the server document while
     * the other clients still hold it. From then on the two views disagree, so
     * their JSON patches no longer apply (a `replace` on a path the server does
     * not have is rejected) and NOTHING syncs any more. An empty object keeps
     * the key in place; the backend field treats it as no value anyway.
     */
    const commit = useCallback((next: ISchema, source: string) => {
        // TEMPORARY probe
        console.debug('[attrManager] commit', source, {
            keys: Object.keys(next),
            fromValueKeys: value && typeof value === 'object' ? Object.keys(value) : value,
        });
        onChange(next, path);
    }, [onChange, path, value]);

    const addEntry = useCallback((fieldType: string, label: string) => {
        const key = toKey(label, [...Object.keys(schema), ...inheritedEntries.map(([k]) => k)]);
        const entry = {
            _hid: generateEntryHid(fieldType),
            type: 'field',
            bundle: field.bundle,
            fieldType,
            name: key,
            label,
            optional: true,
        } as unknown as SchemaEntry;
        commit({ ...schema, [key]: entry as unknown as ISchema[string] }, 'add');
        setSelectedId(entry._hid as unknown as string);
        setPickerOpen(false);
    }, [schema, field.bundle, commit, inheritedEntries]);

    const removeEntry = useCallback((key: string) => {
        const next = { ...schema };
        delete next[key];
        commit(next, 'remove');
        if (selectedKey === key) {
            const [firstKey, firstEntry] = Object.entries(next)[0] ?? [];
            setSelectedId(firstKey ? entryId(firstKey, firstEntry as SchemaEntry) : undefined);
        }
    }, [schema, commit, selectedKey]);

    /** Settings changed — write the definition back, re-keying on rename. */
    const updateSelected = useCallback((values: IValues) => {
        if (!selectedKey || !selected) return;

        // Only the editable settings come back from the form. `_hid`, `type`,
        // `bundle` and `fieldType` identify and wire the entry — the form echoes
        // seeded keys (it hands `_hid` back as an empty string), which would
        // strip the entry's identity on every keystroke.
        const incoming = values as Record<string, unknown>;
        const definition: Record<string, unknown> = {};
        for (const key of EDITABLE_SETTINGS) {
            if (key in incoming) definition[key] = incoming[key];
        }

        const nextEntry = { ...selected, ...definition } as unknown as SchemaEntry;

        // Refining an inherited entry writes an OWN entry under the inherited
        // key — that shared key is what ties refinement and original together,
        // so it never rotates here (the name field is hidden for refinements).
        if (selectedRow?.inherited) {
            commit({ ...schema, [selectedKey]: nextEntry as unknown as ISchema[string] }, 'refine');
            return;
        }

        const nextKey = typeof nextEntry.name === 'string' && nextEntry.name ? nextEntry.name : selectedKey;
        const next: ISchema = {};
        for (const [key, entry] of entries) {
            if (key === selectedKey) next[nextKey] = nextEntry as unknown as ISchema[string];
            else next[key] = entry as unknown as ISchema[string];
        }
        commit(next, 'settings');
    }, [selectedKey, selected, entries, commit, selectedRow, schema]);

    const showError = !!error && errorShow;
    const atLimit = maxFields !== undefined && entries.length >= maxFields;
    const addLabel = widget?.configuration?.addLabel || t('Add field');

    return (
        <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            {/* Outlined like a regular input, so the whole manager reads as ONE
                field: fieldset + legend gives the same notched frame around the
                label that MUI's outlined inputs draw. */}
            <Box
                component="fieldset"
                // Report focus for the WHOLE manager. The form's collaboration
                // receiver keeps the local value of a field its user is focused
                // on; without this the manager's value is overwritten by every
                // incoming snapshot — including a stale one from a client that
                // never rendered this tab — so typing oscillates between the new
                // and the previous value.
                onFocus={onFocus}
                onBlur={(event: React.FocusEvent<HTMLElement>) => {
                    // Moving between the inputs inside the manager is not a blur;
                    // only report it when focus actually leaves the fieldset.
                    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                    onBlur(value, path);
                }}
                sx={{
                    width: '100%', m: 0, minWidth: 0,
                    border: 1, borderColor: showError ? 'error.main' : 'divider', borderRadius: 1,
                    px: 1.5, pt: 0.5, pb: 1.5,
                }}
            >
                <Box
                    component="legend"
                    sx={{ px: 0.5, display: 'flex', alignItems: 'center', gap: 1, color: showError ? 'error.main' : 'text.secondary', fontSize: '0.75rem' }}
                >
                    {field.label ? t(field.label) : null}
                    <FieldFocusingUsers focusing={focusingUsers} />
                </Box>

            <Box sx={{ display: 'flex', gap: 2, alignItems: 'stretch', flexWrap: { xs: 'wrap', md: 'nowrap' } }}>
                <Box sx={{ flex: '0 0 260px', minWidth: 220, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                    <List dense disablePadding sx={{ maxHeight: 420, overflow: 'auto' }}>
                        {rows.map(row => (
                            <ListItemButton
                                key={row.id}
                                selected={row.id === selectedId}
                                onClick={() => setSelectedId(row.id)}
                            >
                                <ListItemText
                                    primary={String(row.entry.label || row.key)}
                                    secondary={
                                        <Stack direction="row" spacing={0.5} component="span" sx={{ mt: 0.25 }}>
                                            <Chip size="small" variant="outlined" label={String(row.entry.fieldType)} />
                                            {row.inherited && (
                                                <Chip size="small" label={row.refined ? t('refined') : t('inherited')} />
                                            )}
                                        </Stack>
                                    }
                                    secondaryTypographyProps={{ component: 'span' }}
                                />
                                {!row.inherited && (
                                    <Tooltip title={t('Remove')}>
                                        <IconButton
                                            size="small"
                                            onClick={(event) => { event.stopPropagation(); removeEntry(row.key); }}
                                        >
                                            <DeleteIcon fontSize="small" />
                                        </IconButton>
                                    </Tooltip>
                                )}
                                {row.refined && (
                                    <Tooltip title={t('Reset to inherited')}>
                                        <IconButton
                                            size="small"
                                            onClick={(event) => { event.stopPropagation(); removeEntry(row.key); }}
                                        >
                                            <DeleteIcon fontSize="small" />
                                        </IconButton>
                                    </Tooltip>
                                )}
                            </ListItemButton>
                        ))}
                    </List>

                    {rows.length === 0 && (
                        <Typography variant="body2" sx={{ p: 2, color: 'text.secondary' }}>
                            {widget?.configuration?.emptyHint || <T>No fields defined yet.</T>}
                        </Typography>
                    )}

                    <Divider />
                    <Box sx={{ p: 1 }}>
                        <Button
                            fullWidth
                            size="small"
                            startIcon={<AddIcon />}
                            onClick={() => setPickerOpen(true)}
                            disabled={atLimit}
                        >
                            {addLabel}
                        </Button>
                    </Box>
                </Box>

                <Box sx={{ flex: 1, minWidth: 260 }}>
                    {selected && settingsSchema && settingsValues
                        ? (
                            <Form
                                key={selectedId}
                                name={`dynamicSchemaEntry_${selectedId}`}
                                hid={`Field__dynamicDocumentSchema.entry.${selectedId}`}
                                schema={settingsSchema}
                                values={settingsValues}
                                onChange={updateSelected}
                                publishContext={false}
                                showSaveButton={false}
                            />
                        )
                        : (
                            <Typography variant="body2" sx={{ p: 2, color: 'text.secondary' }}>
                                <T>Select a field to edit its settings.</T>
                            </Typography>
                        )}
                </Box>
            </Box>

            <Dialog open={pickerOpen} onClose={() => setPickerOpen(false)} maxWidth="xs" fullWidth>
                <DialogTitle>{addLabel}</DialogTitle>
                <DialogContent dividers sx={{ p: 0 }}>
                    <List dense>
                        {offeredTypes.map(type => (
                            <ListItemButton key={type.fieldType} onClick={() => addEntry(type.fieldType, type.label)}>
                                <ListItemText primary={type.label} secondary={type.description} />
                            </ListItemButton>
                        ))}
                    </List>
                </DialogContent>
            </Dialog>
            </Box>
            {showError && <FormHelperText error sx={{ mx: 1.75 }}>{error}</FormHelperText>}
        </FieldEditedUsersDefaultWrapper>
    );
}

export default FieldDynamicDocumentSchemaDefault;
