import type { IField, IFieldsInputWidgetProps, IFieldTypeInformation, IFieldWidget, ISchema, IValues } from 'herp-types';
import type { IFieldDynamicDocumentSchema } from 'herp-types';
import type { IEntryRow } from './entryModel';
import { Box, Button, Divider, FormHelperText, List, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import React, { useCallback, useMemo, useState } from 'react';
import T, { useT } from '../../../translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import { useFormField } from '../../../forms/formContext/FormContext';
import { getHid } from '../../../../utils/helper';
import { localFieldHid } from '../../../../utils/localFieldHid';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import OutlinedFieldset from '../../../forms/fieldsLayer/OutlinedFieldset';
import EntryRow from './EntryRow';
import SettingsPane from './SettingsPane';
import TypePickerDialog from './TypePickerDialog';
import { bindDependentSettings, EDITABLE_SETTINGS, entrySessionId, toKey, UNSUPPORTED_TYPES } from './entryModel';
import useSystemEvents from '../../../../utils/socket/useSystemEvents';

interface IConfiguration extends IValues {
    /** Wording of the add button, e.g. "Add attribute". */
    addLabel?: string;
    /** Shown while nothing has been defined yet. */
    emptyHint?: string;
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
 * manager needs a nested editor for them, which is a follow-up (a selected
 * entry of such a type gets an explicit cannot-edit state below).
 */
function FieldDynamicDocumentSchemaDefault(
    props: IFieldsInputWidgetProps<ISchema, IFieldDynamicDocumentSchema, IFieldWidget<IConfiguration>>,
) {
    const t = useT();
    const { field, path, value, widget, onChange, onFocus, onBlur, focusingUsers, editedUsers, error, errorShow, formConfiguration } = props;

    const schema = useMemo<ISchema>(() => (value && typeof value === 'object' ? value : {}), [value]);
    const entries = useMemo(() => Object.entries(schema), [schema]);

    // Rows are identified by their KEY (see IEntryRow): stable across the
    // async parent-schema arrival, and followed explicitly on rename.
    const [selectedKey, setSelectedKey] = useState<string | undefined>(entries[0]?.[0]);

    // Entries inherited from the referenced record (e.g. a product type). They
    // can be REFINED here — narrowed, not replaced — so they are listed and
    // editable, with the narrowing rule enforced on save (composeEffectiveSchema).
    const inheritFrom = field.inheritFrom;
    const parentPath = useMemo(
        () => (inheritFrom ? [...path.slice(0, -1), inheritFrom.referenceField].join('.') : ''),
        [path, inheritFrom],
    );

    const parentState = useFormField(parentPath);
    const parentHid = inheritFrom ? (getHid(parentState?.value) || String(parentState?.value ?? '')) : '';
    const [, parentBundle, parentEntity] = parentHid.includes('.') ? parentHid.split('.')[0].split('__') : [];
    const { data: parentSchema, refetch: refetchParentSchema } = useConfiguration<{ schema?: ISchema, inheritedFrom?: string }>(
        inheritFrom && parentHid.includes('.') && parentBundle && parentEntity
            ? `/content/${parentBundle}/${parentEntity}/${parentHid}/schema/${inheritFrom.schemaField}`
            : undefined,
        // Definitions edited elsewhere in this session must show up here: the
        // configuration cache never invalidates on its own (staleTime
        // Infinity), so this query opts out and refetches on every widget
        // mount; a changed reference refetches via the changed query key.
        { staleTime: 0, refetchOnMount: 'always' },
    );

    // Definition edits arriving from the SERVER while this manager is open —
    // on the parent record or on whatever the parent itself inherits from —
    // must refresh the refinable rows without a reload.
    useSystemEvents(["content"], ["update"], (event) => {
        const updated = event.payload?.content;
        if (!updated || !parentHid) return;
        if (updated === parentHid || updated === parentSchema?.inheritedFrom) {
            void refetchParentSchema();
        }
    });
    const inheritedEntries = useMemo(
        () => Object.entries((parentSchema?.schema ?? {}) as ISchema),
        [parentSchema],
    );

    /**
     * One row per entry: everything inherited first (marked refined once this
     * record narrowed it), then its own additions. A refinement shares the KEY
     * with what it refines — that is what ties the two together — so the key is
     * the one identity that never flips when the parent schema arrives.
     */
    const inheritedKeys = useMemo(() => new Set(inheritedEntries.map(([key]) => key)), [inheritedEntries]);
    const rows = useMemo<Array<IEntryRow>>(() => {
        const inheritedRows = inheritedEntries.map(([key, entry]) => ({
            key,
            entry: schema[key] ?? entry,
            inherited: true,
            refined: key in schema,
        }));
        const ownRows = entries
            .filter(([key]) => !inheritedKeys.has(key))
            .map(([key, entry]) => ({ key, entry, inherited: false, refined: false }));
        return [...inheritedRows, ...ownRows];
    }, [inheritedEntries, entries, schema, inheritedKeys]);

    const selectedRow = useMemo(() => rows.find(row => row.key === selectedKey), [rows, selectedKey]);
    const [pickerOpen, setPickerOpen] = useState(false);

    const {
        data: fieldTypes,
        isFetching: typesFetching,
        isError: typesError,
    } = useConfiguration<Array<IFieldTypeInformation>>('/fields/types');
    const allTypes = useMemo(() => (Array.isArray(fieldTypes) ? fieldTypes : []), [fieldTypes]);

    const allowedFieldTypes = field.options?.allowedFieldTypes;
    const maxFields = field.options?.maxFields;

    /** Types offered for ADDING an entry — `allowedFieldTypes` narrows authoring. */
    const offeredTypes = useMemo(() => {
        return allTypes.filter(type =>
            !UNSUPPORTED_TYPES.includes(type.fieldType)
            && (!allowedFieldTypes?.length || allowedFieldTypes.includes(type.fieldType)),
        );
    }, [allTypes, allowedFieldTypes]);

    const selected = selectedRow?.entry;
    // Editing looks the type up in the FULL list: an existing entry stays
    // editable even when its type is no longer offered for adding.
    const selectedTypeInfo = useMemo(
        () => allTypes.find(type => type.fieldType === selected?.fieldType),
        [allTypes, selected?.fieldType],
    );

    /** The chosen type's own settings schema, reduced to the editable keys.
     *  Definitions declaring a `bindSetting` dependency get the entry's
     *  current value injected (or hide until it is set) — see entryModel. */
    const settingsSchema = useMemo<ISchema | undefined>(() => {
        if (!selectedTypeInfo?.schema) return undefined;
        const output: ISchema = {};
        for (const [key, definition] of Object.entries(selectedTypeInfo.schema)) {
            if (!EDITABLE_SETTINGS.includes(key)) continue;
            // A refinement is bound to the inherited entry by its key — renaming
            // it would silently turn the refinement into a new, unrelated field.
            if (key === 'name' && selectedRow?.inherited) continue;
            output[key] = definition;
        }
        return selected ? bindDependentSettings(output, selected) : output;
    }, [selectedTypeInfo, selectedRow?.inherited, selected]);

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
    const commit = useCallback((next: ISchema) => {
        onChange(next, path);
    }, [onChange, path]);

    const addEntry = useCallback((fieldType: string, label: string) => {
        const key = toKey(label, [...Object.keys(schema), ...inheritedEntries.map(([k]) => k)]);
        const entry: IField = {
            // A new entry gets its own hid right away: the backend assigns the
            // very same shape by default, so a saved entry keeps its identity.
            _hid: localFieldHid(fieldType),
            type: 'field',
            bundle: field.bundle,
            fieldType,
            name: key,
            label,
            optional: true,
        };
        commit({ ...schema, [key]: entry });
        setSelectedKey(key);
        setPickerOpen(false);
    }, [schema, field.bundle, commit, inheritedEntries]);

    /** Deletes the OWN entry under `key`. For a refined row that resets it to
     *  the inherited definition — the row itself stays, so selection does too. */
    const removeEntry = useCallback((key: string) => {
        const next = { ...schema };
        delete next[key];
        commit(next);
        if (selectedKey === key && !inheritedKeys.has(key)) {
            const remaining = rows.filter(row => row.key !== key);
            setSelectedKey(remaining[0]?.key);
        }
    }, [schema, commit, selectedKey, inheritedKeys, rows]);

    const commitFromSettings = useCallback((next: ISchema, followKey?: string) => {
        commit(next);
        // A rename rotates the row key — selection follows so the settings
        // pane stays attached to the entry it is editing.
        if (followKey) setSelectedKey(followKey);
    }, [commit]);

    const showError = !!error && errorShow;
    const atLimit = maxFields !== undefined && entries.length >= maxFields;
    const addLabel = widget?.configuration?.addLabel || t('Add field');

    const pane = (() => {
        if (!selectedRow) {
            return (
                <Typography variant="body2" sx={{ p: 2, color: 'text.secondary' }}>
                    <T>Select a field to edit its settings.</T>
                </Typography>
            );
        }
        if (typesError) {
            return (
                <Typography variant="body2" color="error" sx={{ p: 2 }}>
                    <T>The field types could not be loaded, so the settings cannot be edited right now.</T>
                </Typography>
            );
        }
        if (allTypes.length === 0 && typesFetching) {
            return (
                <Typography variant="body2" sx={{ p: 2, color: 'text.secondary' }}>
                    <T>Loading…</T>
                </Typography>
            );
        }
        if (UNSUPPORTED_TYPES.includes(String(selectedRow.entry.fieldType)) || !selectedTypeInfo || !settingsSchema) {
            return (
                <Typography variant="body2" sx={{ p: 2, color: 'text.secondary' }}>
                    <T>This entry cannot be edited here yet — its type has no settings editor in this manager.</T>
                </Typography>
            );
        }
        if (Object.keys(settingsSchema).length === 0) {
            return (
                <Typography variant="body2" sx={{ p: 2, color: 'text.secondary' }}>
                    <T>This field type has no editable settings.</T>
                </Typography>
            );
        }
        return (
            <SettingsPane
                key={entrySessionId(selectedRow)}
                row={selectedRow}
                schema={schema}
                inheritedKeys={inheritedKeys}
                settingsSchema={settingsSchema}
                formConfiguration={formConfiguration}
                onCommit={commitFromSettings}
            />
        );
    })();

    return (
        <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            {/* Outlined like a regular input, so the whole manager reads as ONE field. */}
            <OutlinedFieldset
                id={field._hid?.toString()}
                error={showError}
                required={!field.optional}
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
                label={<Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                    {field.label ? t(field.label) : null}
                    <FieldFocusingUsers focusing={focusingUsers} />
                </Box>}
            >

            <Box sx={{ display: 'flex', gap: 2, alignItems: 'stretch', flexWrap: { xs: 'wrap', md: 'nowrap' } }}>
                <Box sx={{ flex: '0 0 260px', minWidth: 220, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                    <List dense disablePadding sx={{ maxHeight: 420, overflow: 'auto' }}>
                        {rows.map(row => (
                            <EntryRow
                                key={row.key}
                                row={row}
                                selected={row.key === selectedKey}
                                onSelect={setSelectedKey}
                                onRemove={removeEntry}
                            />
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
                    {pane}
                </Box>
            </Box>

            <TypePickerDialog
                open={pickerOpen}
                title={addLabel}
                types={offeredTypes}
                loading={allTypes.length === 0 && typesFetching}
                loadError={typesError}
                onPick={addEntry}
                onClose={() => setPickerOpen(false)}
            />
            {field.description && (
                <FormHelperText>
                    <T>{field.description}</T>
                </FormHelperText>
            )}
            {showError && <FormHelperText error>{error}</FormHelperText>}
            </OutlinedFieldset>
        </FieldEditedUsersDefaultWrapper>
    );
}

export default FieldDynamicDocumentSchemaDefault;
