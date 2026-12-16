import type { IField, IFieldsInputWidgetProps, IFieldTypeInformation, IFieldWidget, ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import type { IFieldDynamicDocumentSchema } from 'herp-types';
import { hidType, parseContentType } from 'herp-types';
import { sortedSchemaEntries } from 'herp-core';
import type { IEntryRow } from './entryModel';
import { Box, Button, Divider, FormHelperText, IconButton, List, Tooltip } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import React, { useCallback, useMemo, useState } from 'react';
import T, { TranslationProvider, useT } from '../../../translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import { useFormField } from '../../../forms/formContext/FormContext';
import { getHid } from '../../../../utils/helper';
import { localFieldHid } from '../../../../utils/localFieldHid';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import OutlinedFieldset from '../../../forms/fieldsLayer/OutlinedFieldset';
import EntryRow from './EntryRow';
import EntryDesignerPane from './EntryDesignerPane';
import TypePickerDialog from './TypePickerDialog';
import { SortableList } from '../../../../sections/admin/designer/_shared/SortableList';
import { entrySessionId, nextOwnEntryOrder, regenerateEntryHids, reorderOwnEntries, sanitizePastedEntries, SCHEMA_CLIPBOARD_KIND, toKey, UNSUPPORTED_TYPES } from './entryModel';
import useSystemEvents from '../../../../utils/socket/useSystemEvents';
import { copyHerpClipboard, payloadFromPasteEvent } from '../../../../utils/herpClipboard';
import { useSystemLogMessage } from '../../../systemLogMessages/SystemLogMessagesContext';
import { clientMessage } from '../../../systemLogMessages/utils';
import { isFieldInputDisabled } from '../../FieldUtils';
import { ReadOnlyField } from '../../../forms/readOnlyFields';
import u from "../../../../ui/layout/utils.module.css";

/**
 * @file Default input widget of a dynamic-document schema field: edits the record's own attribute
 * definitions next to the ones it inherits from a parent record.
 */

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
 * through the normal form. A selected entry is edited with the REAL admin
 * `<FieldEdit>` in a local, never-persisting designer scope (see
 * `EntryDesignerPane`) — which brings the items chooser for `multiple`
 * entries, the structure modal for repeatable groups, and the widget choosers
 * (widget instances embed into the entry).
 */
function FieldDynamicDocumentSchemaDefault(
    props: IFieldsInputWidgetProps<ISchema, IFieldDynamicDocumentSchema, IFieldWidget<IConfiguration>>,
) {
    const t = useT();
    const { field, path, value, widget, onChange, onFocus, onBlur, focusingUsers, editedUsers, error, errorShow, formConfiguration } = props;
    // A read-only manager shows its entries and their settings, and changes nothing.
    const disabled = isFieldInputDisabled(field, formConfiguration);

    const schema = useMemo<ISchema>(() => (value && typeof value === 'object' ? value : {}), [value]);
    // Listed in the EXPLICIT order (`order` per entry) — never by key order,
    // which neither the sync nor storage keeps (see IDynamicSchemaEntry).
    const entries = useMemo(() => sortedSchemaEntries(schema), [schema]);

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
    const parentRef = parseContentType(hidType(parentHid));
    const { data: parentSchema, refetch: refetchParentSchema } = useConfiguration<{ schema?: ISchema, inheritedFrom?: string }>(
        inheritFrom && parentRef?.bundle && parentRef.entity
            ? `/content/${parentRef.bundle}/${parentRef.entity}/${parentHid}/schema/${inheritFrom.schemaField}`
            : undefined,
        // Definitions edited elsewhere in this session must show up here: the
        // configuration cache never invalidates on its own (staleTime
        // Infinity), so this query opts out with a short stale time (the
        // content event below refreshes live); a changed reference refetches
        // via the changed query key.
        { staleTime: 60_000 },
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
        () => sortedSchemaEntries((parentSchema?.schema ?? {}) as ISchema),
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

    // Editing looks the type up in the FULL list: an existing entry stays
    // editable even when its type is no longer offered for adding.
    const selectedTypeKnown = useMemo(
        () => allTypes.some(type => type.fieldType === selectedRow?.entry.fieldType),
        [allTypes, selectedRow?.entry.fieldType],
    );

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
        if (disabled) return;
        onChange(next, path);
    }, [disabled, onChange, path]);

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
            // Appended: after every own entry (see IDynamicSchemaEntry.order).
            order: nextOwnEntryOrder(schema, inheritedKeys),
        };
        // A list needs an item definition from the start (the backend rejects
        // one without), and the items chooser only offers a TYPE SWITCH — it
        // needs an existing items field to switch.
        if (fieldType === 'multiple') {
            (entry as IField & { items?: IField }).items = {
                _hid: localFieldHid('string'),
                type: 'field',
                bundle: field.bundle,
                fieldType: 'string',
                name: 'item',
                label: 'Item',
            } as IField;
        }
        commit({ ...schema, [key]: entry });
        setSelectedKey(key);
        setPickerOpen(false);
    }, [schema, field.bundle, commit, inheritedEntries, inheritedKeys]);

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

    /**
     * Reorder of the OWN rows — stored as an explicit `order` per entry,
     * renumbered 0..n-1 on every drop. A map's key order would not do: the
     * collaboration sync diffs values, and a pure key reorder is an empty
     * patch that never reaches the server (the old order then echoes back).
     * Inherited rows are not sortable here: their order belongs to the parent
     * record, and a refinement keeps the position of what it refines
     * (composeEffectiveSchema keeps the inherited slot).
     */
    const reorderOwnRows = useCallback((next: Array<IEntryRow>) => {
        commit(reorderOwnEntries(schema, inheritedKeys, next.map(row => row.key)));
    }, [schema, inheritedKeys, commit]);

    const inheritedRowsList = useMemo(() => rows.filter(row => row.inherited), [rows]);
    const ownRowsList = useMemo(() => rows.filter(row => !row.inherited), [rows]);

    // ── Copy & paste: the OWN entries travel as one envelope through the
    // system clipboard (see utils/herpClipboard) — shareable as plain text.
    const { addMessage } = useSystemLogMessage();

    const copyEntries = useCallback(async () => {
        const ok = await copyHerpClipboard(SCHEMA_CLIPBOARD_KIND, schema);
        addMessage(clientMessage(ok
            ? { title: t('Fields'), message: t('Fields copied to the clipboard.'), variant: 'success' }
            : { title: t('Fields'), message: t('The clipboard could not be written.'), variant: 'error' }));
    }, [schema, addMessage, t]);

    /**
     * Ctrl+V anywhere on the manager (except inside a text input): a matching
     * envelope MERGES its entries as own entries — keys collide into suffixed
     * ones, every identity is regenerated (the copy came from another
     * record), and what the gate refuses is reported, not silently dropped.
     */
    const handlePaste = useCallback((event: React.ClipboardEvent) => {
        if (disabled) return;
        const payload = payloadFromPasteEvent(SCHEMA_CLIPBOARD_KIND, event);
        if (payload === undefined) return;
        event.preventDefault();

        const { accepted, dropped } = sanitizePastedEntries(payload, allowedFieldTypes);
        const next: ISchema = { ...schema };
        const taken = new Set([...Object.keys(schema), ...inheritedEntries.map(([k]) => k)]);
        const skippedForLimit: Array<string> = [];
        let firstKey: string | undefined;
        // Pasted entries are appended in the order they were copied in — their
        // copied `order` values belong to another record's numbering.
        let order = nextOwnEntryOrder(schema, inheritedKeys);

        for (const [key, entry] of sortedSchemaEntries(accepted)) {
            if (maxFields !== undefined && Object.keys(next).length >= maxFields) {
                skippedForLimit.push(key);
                continue;
            }
            const base = (typeof entry.name === 'string' && entry.name) ? entry.name : key;
            let uniqueKey = base;
            let suffix = 2;
            while (taken.has(uniqueKey)) uniqueKey = `${base}${suffix++}`;
            taken.add(uniqueKey);
            next[uniqueKey] = { ...regenerateEntryHids(entry), name: uniqueKey, bundle: field.bundle, order: order++ } as ISchema[string];
            firstKey = firstKey ?? uniqueKey;
        }

        if (firstKey) {
            commit(next);
            setSelectedKey(firstKey);
        }
        const refused = [...dropped, ...skippedForLimit];
        if (refused.length > 0) {
            addMessage(clientMessage({
                title: t('Fields'),
                message: t('Some pasted fields were skipped (not allowed here or over the limit): $keys', { $keys: refused.join(', ') }),
                variant: 'warning',
            }));
        } else if (!firstKey) {
            addMessage(clientMessage({
                title: t('Fields'),
                message: t('The pasted content contains no fields.'),
                variant: 'warning',
            }));
        }
    }, [disabled, schema, allowedFieldTypes, maxFields, inheritedEntries, inheritedKeys, field.bundle, commit, addMessage, t]);

    const showError = !!error && errorShow;
    const atLimit = maxFields !== undefined && entries.length >= maxFields;
    const addLabel = widget?.configuration?.addLabel ? t(widget.configuration.addLabel) : t('Add field');

    const pane = (() => {
        if (!selectedRow) {
            return (
                <Text className={u.p2} variant="body2" color="muted">
                    <T>Select a field to edit its settings.</T>
                </Text>
            );
        }
        if (typesError) {
            return (
                <Text className={u.p2} variant="body2" color="error">
                    <T>The field types could not be loaded, so the settings cannot be edited right now.</T>
                </Text>
            );
        }
        if (allTypes.length === 0 && typesFetching) {
            return (
                <Text className={u.p2} variant="body2" color="muted">
                    <T>Loading…</T>
                </Text>
            );
        }
        if (UNSUPPORTED_TYPES.includes(String(selectedRow.entry.fieldType)) || !selectedTypeKnown) {
            return (
                <Text className={u.p2} variant="body2" color="muted">
                    <T>This entry cannot be edited here yet — its type has no settings editor in this manager.</T>
                </Text>
            );
        }
        return (
            <EntryDesignerPane
                key={entrySessionId(selectedRow)}
                row={selectedRow}
                schema={schema}
                inheritedKeys={inheritedKeys}
                allowedFieldTypes={allowedFieldTypes}
                onCommit={commitFromSettings}
            />
        );
    })();

    return (
        <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            {/* Outlined like a regular input, so the whole manager reads as ONE field. */}
            <OutlinedFieldset variant="group"
                id={getHid(field._hid) || undefined}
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

            {/* Paste lands here via bubbling from whatever row/pane element is
                focused — a paste into a text input is exempted in the handler. */}
            {/* Reporting off: entry rows and the settings pane render user-authored
                labels (attribute names) — typing one would report every keystroke. */}
            <TranslationProvider enabled={false}>
            <Box onPaste={handlePaste} sx={{ display: 'flex', gap: 2, alignItems: 'stretch', flexWrap: { xs: 'wrap', md: 'nowrap' } }}>
                <Box sx={{ flex: '0 0 260px', minWidth: 220, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                    <List dense disablePadding sx={{ maxHeight: 420, overflow: 'auto' }}>
                        {inheritedRowsList.map(row => (
                            <EntryRow
                                key={row.key}
                                row={row}
                                selected={row.key === selectedKey}
                                onSelect={setSelectedKey}
                                onRemove={disabled ? undefined : removeEntry}
                            />
                        ))}
                        <SortableList
                            items={ownRowsList}
                            getId={(row) => row.key}
                            onReorder={reorderOwnRows}
                            renderItem={(row, _index, dragHandleProps, rowProps) => (
                                <EntryRow
                                    key={row.key}
                                    row={row}
                                    selected={row.key === selectedKey}
                                    onSelect={setSelectedKey}
                                    onRemove={disabled ? undefined : removeEntry}
                                    dragHandleProps={disabled ? undefined : dragHandleProps}
                                    rowRef={rowProps.ref}
                                    rowStyle={rowProps.style}
                                />
                            )}
                        />
                    </List>

                    {rows.length === 0 && (
                        <Text className={u.p2} variant="body2" color="muted">
                            {widget?.configuration?.emptyHint || <T>No fields defined yet.</T>}
                        </Text>
                    )}

                    <Divider />
                    <Box sx={{ p: 1, display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <Button
                            sx={{ flexGrow: 1 }}
                            size="small"
                            startIcon={<AddIcon />}
                            onClick={() => setPickerOpen(true)}
                            disabled={disabled || atLimit}
                        >
                            {addLabel}
                        </Button>
                        <Tooltip title={t('Copy fields — paste them into another record with Ctrl+V.')}>
                            <span>
                                <IconButton
                                    size="small"
                                    onClick={() => { void copyEntries(); }}
                                    disabled={entries.length === 0}
                                >
                                    <ContentCopyIcon fontSize="small" />
                                </IconButton>
                            </span>
                        </Tooltip>
                    </Box>
                </Box>

                <Box sx={{ flex: 1, minWidth: 260 }}>
                    {/* The settings pane is a form of its own: it does not inherit the lock, so it
                        sits in the read-only frame instead. */}
                    {disabled ? <ReadOnlyField>{pane}</ReadOnlyField> : pane}
                </Box>
            </Box>
            </TranslationProvider>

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
