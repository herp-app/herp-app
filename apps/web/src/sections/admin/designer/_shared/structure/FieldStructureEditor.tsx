import type { IField, IFieldTypeInformation, IFieldWidget, ISchema, IValues } from 'herp-types';
import {
    Box, Button, IconButton, List,
    ListItemButton, ListItemText, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CategoryIcon from '@mui/icons-material/Category';
import DeleteIcon from '@mui/icons-material/Delete';
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import T, { useT } from '../../../../../components/translation/Translation';
import { Modal } from '../../../../../app/modal/Modal';
import useConfiguration from '../../../../../utils/useConfiguration';
import { type FieldTypes } from '../../../fields/fieldsEmptyData';
import { createNewSubField } from '../save/subFieldFactory';
import type { DesignerChange, TempHid } from '../save/references';
import { useDesignerSave } from '../save/DesignerSave';
import { useResolvedField, useResolvedWidget, extractWidgetHid } from '../field/useResolved';
import FieldEdit from '../field/FieldEdit';
import FieldPreview from '../field/FieldPreview';
import { FieldEditContext } from '../widget/WidgetChooser';
import { useDesignerMode } from '../state/designerMode.atom';

/**
 * Generic 3-pane editor for an `ISchema` (Record<key, IField>):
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
 * Props are intentionally shape-agnostic: `parentHid` + `getFieldsFromParent`
 * + `pushParentFieldsUpdate` lets the same component drive a FieldDocument's
 * embedded fields today and an Entity's top-level fields tomorrow.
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
     * Per DESIGNER_STRUCTURE.md: components stand free; extending them with a
     * custom preview is generic and consumer-driven, not via fieldType
     * branching inside the editor.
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
    const entries = useMemo(() => Object.entries(fields), [fields]);
    const hidsBySchemaOrder = useMemo<string[]>(() => {
        const out: string[] = [];
        for (const [, sub] of entries) {
            const hid = subEntryHid(sub);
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
            if (subEntryHid(sub) === selectedHid) return k;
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
        <Box sx={{ display: 'flex', flex: 1, width: '100%', height: '100%', minHeight: 480 }}>
            <Box sx={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', borderRight: 1, borderColor: 'divider' }}>
                {renderPreview
                    ? renderPreview(previewApi)
                    : (
                        <>
                            <Box sx={{ flexGrow: 1, overflow: 'auto', p: 2 }}>
                                {entries.length > 0
                                    ? (
                                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, maxWidth: 560, mx: 'auto' }}>
                                            {entries.map(([key, sub]) => {
                                                const hid = subEntryHid(sub);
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
                                        </Box>
                                    )
                                    : (
                                        <Typography variant="body2" color="text.secondary" sx={{ display: 'block', textAlign: 'center', mt: 4 }}>
                                            <T>No fields yet.</T>
                                        </Typography>
                                    )}
                            </Box>
                            <Box sx={{ borderTop: 1, borderColor: 'divider', p: 1 }}>
                                <Button
                                    fullWidth variant="outlined" size="small" startIcon={<AddIcon />}
                                    onClick={() => setPickerOpen(true)}
                                >
                                    <T>Add field</T>
                                </Button>
                            </Box>
                        </>
                    )}
            </Box>

            <Box sx={{ flex: '1 1 0', minWidth: 0, p: 2, overflow: 'auto' }}>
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
                        <Typography variant="body2" color="text.secondary">
                            <T>Select a field to edit.</T>
                        </Typography>
                    )}
            </Box>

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
        </Box>
    );
}

/** Resolve a schema entry to its hid, regardless of whether the entry is an
 *  embedded IField object (loaded shape) or a hid string (post-rewrite or
 *  freshly-allocated tempHid). */
function subEntryHid(sub: IField | string): string | undefined {
    if (typeof sub === 'string') return sub;
    if (sub && typeof sub === 'object' && '_hid' in sub) return String((sub as IField)._hid);
    return undefined;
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
            <Box sx={{ p: 2 }}>
                <List dense disablePadding>
                    {fieldTypes.map((ft) => (
                        <ListItemButton
                            key={ft.fieldType}
                            onClick={() => handlePick(ft.fieldType)}
                            sx={{ borderRadius: 1, mb: 0.5 }}
                        >
                            <CategoryIcon fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />
                            <ListItemText primary={ft.label} secondary={ft.description} />
                        </ListItemButton>
                    ))}
                </List>
            </Box>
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
        <Box
            onClick={onSelect}
            sx={{
                display: 'flex', flexDirection: 'column',
                cursor: 'pointer',
                borderRadius: 1,
                border: '1px solid',
                borderColor: selected ? 'primary.main' : 'divider',
                bgcolor: selected ? 'action.selected' : 'background.paper',
                transition: 'border-color 0.15s, background-color 0.15s',
                '&:hover': { borderColor: selected ? 'primary.main' : 'primary.light' },
                overflow: 'hidden',
            }}
        >
            {/* Horizontal key flag — sits across the top so long keys spread
                width-wise instead of stretching the slot vertically. */}
            <Box
                sx={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    px: 1, py: 0.25,
                    bgcolor: selected ? 'primary.main' : 'action.disabledBackground',
                    color: selected ? 'primary.contrastText' : 'text.secondary',
                }}
            >
                <Typography
                    variant="caption"
                    sx={{
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        fontFamily: 'monospace',
                        letterSpacing: 0.5,
                    }}
                >
                    {schemaKey}
                </Typography>
                {selected && (
                    <Tooltip title={<T>Delete field</T>}>
                        <IconButton
                            size="small"
                            onClick={(e) => { e.stopPropagation(); onDelete(); }}
                            sx={{ color: 'inherit', ml: 1, p: 0.25 }}
                        >
                            <DeleteIcon fontSize="inherit" />
                        </IconButton>
                    </Tooltip>
                )}
            </Box>
            <Box sx={{ flexGrow: 1, minWidth: 0, p: 1 }}>
                {fieldFromChange
                    ? <FieldPreview field={fieldFromChange} mode={mode} />
                    : <Typography variant="body2" color="text.secondary"><T>No preview available.</T></Typography>}
            </Box>
        </Box>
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
    // P4 (Live-Overlay variant): parent.fields[key] stays as an embedded
    // IField — that's the "seed" shape the runtime/render layer iterates.
    // Live edits flow through DesignerSave's change-set; renderers consult
    // `useResolvedField(sub._hid, embeddedSub)` so change-set overlays the
    // embedded seed without an explicit sync step (EmbeddedSubFieldsSync).
    const next: ISchema = { ...fields, [made.key]: made.data };
    return { next, key: made.key, tempHid: made.tempHid, data: made.data, extraChanges: made.extraChanges };
}
