import type { IField, IFieldTypeInformation, IFieldWidget, ISchema, IValues } from 'herp-types';
import { Button, Icon, IconButton, List, ListItem, ListItemButton, ListItemIcon, ListItemText, Text, Tooltip } from "herp-ui";
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import T, { useT } from '../../../../../components/translation/Translation';
import { Modal } from '../../../../../app/modal/Modal';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';
import { type FieldTypes } from '../../../fields/fieldsEmptyData';
import { createNewSubField } from '../save/subFieldFactory';
import type { DesignerChange, TempHid } from '../save/references';
import { useDesignerSave } from '../save/DesignerSave';
import { useResolvedField, useResolvedWidget, extractWidgetHid } from '../field/useResolved';
import FieldEdit from '../field/FieldEdit';
import FieldPreview from '../field/FieldPreview';
import { FieldEditContext } from '../widget/WidgetChooser';
import { useDesignerMode } from '../state/designerMode.atom';
import styles from './FieldStructureEditor.module.css';

/**
 * @file Generic 3-pane editor for an `ISchema` (Record<key, IField>):
 *   left   — list of entries with editable key, getLabel-derived label,
 *            delete button, and an "Add field" footer
 *   middle — `<FieldPreview>` of the selected field
 *   right  — `<FieldEdit>` for the selected field
 *
 * The editor lives inside an existing `<DesignerSave>` (the modal scope, or a
 * page-level designer for entity-fields editing). Sub-fields are managed as
 * first-class `field` resources: new fields → `field:create` with tempHid,
 * inline edits → `field:update`, and the parent (FieldDocument/FieldBlock,
 * later Entity) holds a `fields` map of key → fieldHid string. Reference
 * rewriting via `references.ts` swaps tempHids for realHids on save.
 *
 * Props are intentionally shape-agnostic: `fields` + `onFieldsChange` let the
 * same component drive a FieldDocument's embedded fields and, later, an
 * Entity's top-level fields. Built on herp-ui (handover 10.10): kit List, Icon, Tooltip and Text,
 * the panes and preview slots in a CSS module.
 */

export interface FieldStructurePreviewApi {
    /** Live schema; same value the editor currently renders. */
    fields: ISchema;
    /** Forward a new schema to the parent (e.g. when adding a field through
     *  a custom palette/canvas). */
    onFieldsChange: (next: ISchema) => void;
    /** Bundle hint for newly-allocated sub-fields. */
    bundle: string;
    /** `'input'` or `'display'` — same value the structure editor uses for
     *  its default stacked previews. */
    previewMode: 'input' | 'display';
    /** Hid of the currently selected sub-field (drives the right-pane
     *  `<FieldEdit>`). Custom previews should call `onSelect` to keep the
     *  editor's selection in sync with their own (e.g. canvas clicks). */
    selectedHid?: string;
    onSelect: (hid: string | undefined) => void;
    /** Open the default field-type picker dialog — useful when the custom
     *  preview wants to reuse the existing add-field flow. */
    onAddField: () => void;
}

export interface FieldStructureEditorProps {
    /** Hid of the parent that owns the schema (FieldDocument hid, Entity hid). */
    parentHid: string;
    /** Bundle for new sub-fields' default data + name-collision scope. */
    bundle: string;
    /** Live `fields` schema as currently rendered (already merged with any
     *  pending parent change). The component is read-only against it. */
    fields: ISchema;
    /** Push the new schema upstream. Caller decides how to persist —
     *  `field:update` for FieldDocument, `entity:update` for Entity, etc. */
    onFieldsChange: (next: ISchema) => void;
    /**
     * Optional render-prop replacing the default stacked-previews column
     * (incl. its "Add field" footer). The custom preview gets the editor's
     * selection + add-field hook so it can integrate without re-implementing
     * field-state plumbing. Used e.g. to plug in a layout-aware preview that
     * places sub-fields on a `LayoutDesigner` canvas.
     *
     * Components stand free. A consumer extends the editor with a custom
     * preview. The editor itself never branches on fieldType for this.
     */
    renderPreview?: (api: FieldStructurePreviewApi) => React.ReactNode;
}

export default function FieldStructureEditor({
    parentHid: _parentHid, bundle, fields, onFieldsChange,
    renderPreview,
}: FieldStructureEditorProps) {
    // Preview side follows the surrounding designer. `'all'` renders only one
    // preview at a time — pick input, matching FieldChip's same-choice.
    const designerMode = useDesignerMode();
    const previewMode: 'input' | 'display' = designerMode === 'display' ? 'display' : 'input';
    // Selection is bound to the sub-field's hid, NOT the schema key. Schema
    // keys are derived from `field.name` and rotate when the user renames a
    // field in the right pane — binding selection to the key would unmount
    // the FieldEdit form mid-edit (and steal focus from the name input).
    // The hid is stable for the lifetime of the field.
    // An entry is an embedded field or its hid string (after a rewrite, or a new temp id).
    // getHid reads the hid of both.
    const entries = useMemo(() => Object.entries(fields), [fields]);
    const hidsBySchemaOrder = useMemo<string[]>(() => {
        const out: string[] = [];
        for (const [, sub] of entries) {
            const hid = getHid(sub);
            if (hid) out.push(hid);
        }
        return out;
    }, [entries]);

    const firstHid = hidsBySchemaOrder[0];
    const [selectedHid, setSelectedHid] = useState<string | undefined>(firstHid);
    const [pickerOpen, setPickerOpen] = useState(false);

    // Drop the selection only if the corresponding sub-field disappeared
    // (e.g. user deleted it); otherwise keep the selection pinned to the
    // same hid even when its schema key rotates from a name change.
    useEffect(() => {
        if (selectedHid && !hidsBySchemaOrder.includes(selectedHid)) {
            setSelectedHid(hidsBySchemaOrder[0]);
        }
    }, [selectedHid, hidsBySchemaOrder]);

    // Derived: schema-key for the currently selected hid (used for `field`
    // prop seed in FieldEdit). The key may rotate as the user renames the
    // sub-field; selection stays pinned to the hid.
    const selectedKey = useMemo<string | undefined>(() => {
        if (!selectedHid) return undefined;
        for (const [k, sub] of entries) {
            if (getHid(sub) === selectedHid) return k;
        }
        return undefined;
    }, [selectedHid, entries]);

    const handleDelete = useCallback((key: string) => {
        const next: ISchema = { ...fields };
        delete next[key];
        onFieldsChange(next);
    }, [fields, onFieldsChange]);

    const previewApi: FieldStructurePreviewApi = useMemo(() => ({
        fields,
        onFieldsChange,
        bundle,
        previewMode,
        selectedHid,
        onSelect: setSelectedHid,
        onAddField: () => setPickerOpen(true),
    }), [fields, onFieldsChange, bundle, previewMode, selectedHid]);

    return (
        <div className={styles.editor}>
            <div className={styles.previewColumn}>
                {renderPreview
                    ? renderPreview(previewApi)
                    : (
                        <>
                            <div className={styles.previewScroll}>
                                {entries.length > 0
                                    ? (
                                        <div className={styles.previewList}>
                                            {entries.map(([key, sub]) => {
                                                const hid = getHid(sub);
                                                if (!hid) return null;
                                                return (
                                                    <FieldPreviewSlot
                                                        key={hid}
                                                        hid={hid}
                                                        schemaKey={key}
                                                        sub={sub}
                                                        mode={previewMode}
                                                        selected={hid === selectedHid}
                                                        onSelect={() => setSelectedHid(hid)}
                                                        onDelete={() => handleDelete(key)}
                                                    />
                                                );
                                            })}
                                        </div>
                                    )
                                    : (
                                        <Text className={styles.noFields} variant="body2" color="muted">
                                            <T>No fields yet.</T>
                                        </Text>
                                    )}
                            </div>
                            <div className={styles.addBar}>
                                <Button
                                    fullWidth variant="outlined" size="small" startIcon={<Icon name="add" size="md" />}
                                    onClick={() => setPickerOpen(true)}
                                >
                                    <T>Add field</T>
                                </Button>
                            </div>
                        </>
                    )}
            </div>

            <div className={styles.editColumn}>
                {selectedHid
                    ? (
                        <FieldEdit
                            key={selectedHid}
                            hid={selectedHid}
                            // Seed FieldEdit with the embedded IField from
                            // parent.fields. On modal reopen the modal-scoped
                            // change-set is empty and tempHids skip the
                            // /fields/<hid> fetch, so without this prop the
                            // editor would sit at "Loading field…" forever.
                            field={(() => {
                                const sub = selectedKey ? fields[selectedKey] : undefined;
                                return sub && typeof sub === 'object' && '_hid' in sub
                                    ? (sub as IField)
                                    : undefined;
                            })()}
                        />
                    )
                    : (
                        <Text variant="body2" color="muted">
                            <T>Select a field to edit.</T>
                        </Text>
                    )}
            </div>

            <FieldTypePickerDialog
                open={pickerOpen}
                onClose={() => setPickerOpen(false)}
                onPick={(fieldType) => {
                    setPickerOpen(false);
                    const result = appendField(fields, fieldType, bundle);
                    if (!result) return;
                    onFieldsChange(result.next);
                    setSelectedHid(result.tempHid);
                    // Pre-push the create-op so FieldEdit can resolve the new
                    // field via change-set immediately.
                    return result;
                }}
                pushCreate
            />
        </div>
    );
}

// ── FieldType picker (re-used add flow) ──────────────────────────────

function FieldTypePickerDialog({
    open, onClose, onPick, pushCreate,
}: {
    open: boolean;
    onClose: () => void;
    onPick: (fieldType: FieldTypes) => { tempHid: TempHid; data: IField; extraChanges?: DesignerChange[] } | undefined | void;
    pushCreate?: boolean;
}) {
    const t = useT();
    const fieldTypesQuery = useConfiguration<IFieldTypeInformation[]>('/fields/types');
    // The host's type gate (FieldEditContext, flows through the modal portal)
    // narrows what a member may be — e.g. a dynamic document schema's
    // `allowedFieldTypes` gating its repeatable-group members.
    const typeFilter = useContext(FieldEditContext)?.fieldTypeFilter;
    const fieldTypes = (fieldTypesQuery.data ?? []).filter((ft) => !typeFilter || typeFilter(ft, 'structure'));
    const { pushChange } = useDesignerSave();

    const handlePick = useCallback((ft: string) => {
        const result = onPick(ft as FieldTypes);
        if (pushCreate && result?.tempHid) {
            // Companion creates (e.g. items of a new FieldMultiple) first
            // so DesignerSave saves them before the parent that references
            // them by tempHid.
            for (const extra of result.extraChanges ?? []) pushChange(extra);
            pushChange({
                type: 'field',
                op: { kind: 'create', tempHid: result.tempHid, data: result.data as unknown as IValues },
            });
        }
    }, [onPick, pushCreate, pushChange]);

    return (
        <Modal
            open={open}
            label={t('Select field type')}
            size="xs"
            onApply={onClose}
            onClose={onClose}
        >
            <div className={styles.pickerBody}>
                <List dense disablePadding>
                    {fieldTypes.map((ft) => (
                        <ListItem key={ft.fieldType}>
                            <ListItemButton onClick={() => handlePick(ft.fieldType)}>
                                <ListItemIcon><Icon name="category" size="md" /></ListItemIcon>
                                <ListItemText primary={ft.label} secondary={ft.description} />
                            </ListItemButton>
                        </ListItem>
                    ))}
                </List>
            </div>
        </Modal>
    );
}

// ── Preview slot ──────────────────────────────────────────────────────

function FieldPreviewSlot({
    hid, schemaKey, sub, mode, selected, onSelect, onDelete,
}: {
    hid: string;
    schemaKey: string;
    sub: IField | string;
    mode: 'input' | 'display';
    selected: boolean;
    onSelect: () => void;
    onDelete: () => void;
}) {
    const embeddedFallback = useMemo<IField | undefined>(() => {
        if (typeof sub === 'object' && sub && '_hid' in sub) return sub as IField;
        return undefined;
    }, [sub]);
    const fieldRaw = useResolvedField(hid, embeddedFallback);

    // Inline the chosen widget so `<FieldPreview>` renders the right one
    // — `Field.tsx` reads `effectiveWidget.widgetType` directly, so a hid
    // string would silently fall back to the default-by-type widget.
    const widgetField = mode === 'input' ? 'defaultInputWidget' : 'defaultDisplayWidget';
    const widgetHid = useMemo(() => extractWidgetHid(fieldRaw?.[widgetField]), [fieldRaw, widgetField]);
    const embeddedWidget = useMemo<IFieldWidget | undefined>(() => {
        const w = fieldRaw?.[widgetField];
        if (w && typeof w === 'object' && 'widgetType' in w) return w as IFieldWidget;
        return undefined;
    }, [fieldRaw, widgetField]);
    const resolvedWidget = useResolvedWidget(widgetHid ?? '', mode, embeddedWidget);

    const fieldFromChange = useMemo<IField | undefined>(() => {
        if (!fieldRaw) return undefined;
        if (!resolvedWidget) return fieldRaw;
        return { ...fieldRaw, [widgetField]: resolvedWidget } as IField;
    }, [fieldRaw, resolvedWidget, widgetField]);
    return (
        <div
            onClick={onSelect}
            className={styles.slot}
            data-selected={selected ? '' : undefined}
        >
            {/* Horizontal key flag — sits across the top so long keys spread
                width-wise instead of stretching the slot vertically. */}
            <div className={styles.slotFlag}>
                <span className={styles.slotKey}>{schemaKey}</span>
                {selected && (
                    <Tooltip title={<T>Delete field</T>}>
                        <IconButton
                            size="small"
                            aria-label="Delete field"
                            onClick={(e) => { e.stopPropagation(); onDelete(); }}
                            color="inherit"
                        >
                            <Icon name="delete" size="sm" />
                        </IconButton>
                    </Tooltip>
                )}
            </div>
            <div className={styles.slotBody}>
                {fieldFromChange
                    ? <FieldPreview field={fieldFromChange} mode={mode} />
                    : <Text variant="body2" color="muted"><T>No preview available.</T></Text>}
            </div>
        </div>
    );
}

// ── Helpers ───────────────────────────────────────────────────────────

/**
 * Build the next schema with a new sub-field appended. Returns the chosen
 * key + the freshly-allocated tempHid + the field data so the caller can
 * push a `field:create` change op alongside the schema update.
 *
 * Schema entry is the FULL `IField` object (with `_hid: tempHid`), not just
 * a hid string — display widgets (FieldDocumentDefault → FieldsLayer →
 * Field) read `field.fieldType` / `field.label` etc. directly off the
 * embedded value, a string entry would crash inside `capitalizeFirstLetter`.
 * Reference rewriting still works — `walkAndReplace` swaps the embedded
 * `_hid` while preserving the rest of the object.
 */
function appendField(
    fields: ISchema, fieldType: FieldTypes, bundle: string,
): { next: ISchema; key: string; tempHid: TempHid; data: IField; extraChanges: DesignerChange[] } | undefined {
    const made = createNewSubField(fieldType, bundle, new Set(Object.keys(fields)));
    if (!made) return undefined;
    // parent.fields[key] stays an embedded IField. That is the seed shape
    // the runtime and render layer iterate. Live edits flow through
    // DesignerSave's change-set. Renderers call
    // `useResolvedField(sub._hid, embeddedSub)`, so the change-set overlays
    // the embedded seed without a separate sync step.
    const next: ISchema = { ...fields, [made.key]: made.data };
    return { next, key: made.key, tempHid: made.tempHid, data: made.data, extraChanges: made.extraChanges };
}
