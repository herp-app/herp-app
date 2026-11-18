import type { IEntity, IField, ILayout, IValues } from 'herp-types';
import { Box, Button, IconButton, Link, Tab, Tabs, Tooltip, Typography } from '@mui/material';
import T from '../../../../components/translation/Translation';
import SaveIcon from '@mui/icons-material/Save';
import TuneIcon from '@mui/icons-material/Tune';
import ViewQuiltIcon from '@mui/icons-material/ViewQuilt';
import { useCallback, useMemo, useState } from 'react';
import { queryClient } from '../../../../Initializer';
import Section from '../../../../ui/section/Section';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SectionContent from '../../../../ui/section/SectionContent';
import SidebarRight from '../../../../ui/SidebarRight';
import { useChanges } from '../_shared/save/DesignerSave';
import { useSelection } from '../_shared/SelectionContext';
import { DesignerHistoryButtons } from '../_shared/history/DesignerHistoryButtons';
import DesignerSaveModal, { type SaveAction } from '../_shared/save/DesignerSaveModal';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import type { SaveResult } from '../_shared/save/references';
import {
    placedReferenceHid,
    rotateRefInElement,
    type PlacedField,
} from '../_shared/layout/placedField';
import { useLayoutDesignerDispatch, useLayoutDesignerState } from '../layouts/LayoutDesignerContext';
import { DeleteDropZone } from '../layouts/LayoutDesignerBottomBar';
import {
    LayoutDesignerCanvas,
    LayoutDesignerSettings,
    useLayoutDesignerEditable,
} from '../_shared/layout/LayoutDesigner';
import { LayoutPaletteItems } from '../_shared/layout/LayoutPaletteItems';
import { PageAreaPreviewToggle } from '../_shared/layout/PageAreaPreviewToggle';
import LayoutChooser from '../_shared/layout/LayoutChooser';
import FieldEdit from '../_shared/field/FieldEdit';
import { PlacementSettings } from '../_shared/layout/PlacementSettings';
import { DisplayFieldsPalette } from './DisplayFieldsPalette';
import { DisplayPreviewControls } from './DisplayPreviewControls';
import { useDisplayPreview } from './DisplayPreviewContext';
import DisplaySettingsSidebar, { type DisplayMetadata } from './DisplaySettingsSidebar';
import { FieldPresentationBoundary } from '../../../../components/fields/fieldPresentation';
import { useDesignerKeyboardShortcuts } from '../_shared/useDesignerKeyboardShortcuts';
import { get } from 'lodash';

/**
 * @file Display Designer editor UI. Mirrors `FormDesignerEditor` — Section header
 * (title + actions: layout chooser / page-area preview / advanced / history / save) plus a
 * three-pane editor body (left palette tabs · center canvas inside the display's presentation
 * boundary · right context-aware sidebar).
 *
 * Sidebar resolution:
 *   - `selectedPath` (LayoutDesigner) wins → `LayoutDesignerSettings`
 *   - else `selection.fieldHid` (placement selected) → `FieldEdit` for that
 *     field (where the user adjusts `defaultDisplayWidget` etc.)
 */
export function DisplayDesignerEditor({
    entity, entityFields, displayLabel,
    templates, currentTemplateHid, onSelectTemplate, onSelectCustom,
    saveActions, displayMetadata, onMetadataChange, onTempHidsResolved,
    displayHid, entityHid, headerTitle, onHeaderTitleChange, actions, onActionsChange,
}: {
    entity: IEntity;
    entityFields: IField[];
    displayLabel: string;
    templates: ILayout[];
    currentTemplateHid?: string;
    onSelectTemplate: (template: ILayout) => void;
    onSelectCustom: () => void;
    saveActions?: SaveAction[];
    /** Merged display metadata; its presentation defaults also open the canvas's host boundary. */
    displayMetadata: DisplayMetadata;
    onMetadataChange: (next: IValues) => void;
    /** Resolved temp→real hids after a save — lets the host reconcile the
     *  chosen layout's own (possibly temp) hid so the next save updates it. */
    onTempHidsResolved?: (tempToReal: Map<string, string>) => void;
    /** Display hid + entity hid for the header-action editor. */
    displayHid: string;
    entityHid?: string;
    /** Header-title override + header-action edits (see DisplaySettingsSidebar). */
    headerTitle: string;
    onHeaderTitleChange: (next: string) => void;
    actions: string[];
    onActionsChange: (next: string[]) => void;
}) {
    const { selection } = useSelection();
    const { selectedPath, advancedMode } = useLayoutDesignerState();
    const layoutEditable = useLayoutDesignerEditable();
    const layoutDispatch = useLayoutDesignerDispatch();
    const { values: previewValues } = useDisplayPreview();

    // Schema-key resolution for the currently selected field. Entity.fields is
    // a Record keyed by schema-name; widgets read content values by that key
    // (not by hid), so locate the key for `selection.fieldHid` and pull its
    // value out of the picked content. `undefined` means: no preview content
    // picked yet → the widget chooser falls back to its built-in test-value
    // input.
    const selectedPreviewValue = useMemo<unknown>(() => {
        if (!selection.fieldHid || !previewValues) return undefined;
        const fields = (entity.fields ?? {}) as Record<string, IField>;
        for (const [key, f] of Object.entries(fields)) {
            if (f && typeof f === 'object' && String(f._hid) === selection.fieldHid) {
                return get(previewValues, key);
            }
        }
        return undefined;
    }, [selection.fieldHid, previewValues, entity.fields]);
    const [tab, setTab] = useState<'fields' | 'layout'>('fields');
    const [layoutChooserOpen, setLayoutChooserOpen] = useState(false);
    const [saveModalOpen, setSaveModalOpen] = useState(false);
    const pendingChanges = useChanges();
    const hasChanges = pendingChanges.length > 0;
    const placer = useElementPlacer<PlacedField>();

    const handleSaveSuccess = useCallback((results: SaveResult[]) => {
        const tempToReal = new Map<string, string>();
        for (const r of results) {
            if (r.tempHid && r.hid) tempToReal.set(r.tempHid, r.hid);
        }
        if (tempToReal.size > 0) {
            // Rotate fieldHid + widget — see FormDesignerEditor for rationale.
            // The placer's per-placement widget override (`el.widget`) must
            // be rotated alongside `fieldHid` or the next `displaySync` push
            // emits a stale tempHid in `layouts[].slots[].widget` and the
            // save's strict tempHid assert blocks the PUT.
            for (const el of placer.state.elements) {
                const patch: Partial<PlacedField> = {};
                const refHid = placedReferenceHid(el);
                if (refHid) {
                    const realRefHid = tempToReal.get(refHid);
                    if (realRefHid) {
                        patch.element = rotateRefInElement(el.element, realRefHid);
                    }
                }
                if (el.widget) {
                    const realWidgetHid = tempToReal.get(el.widget);
                    if (realWidgetHid) patch.widget = realWidgetHid;
                }
                // Same for the placement's read widget (`slot.displayWidget`).
                if (el.displayWidget) {
                    const realDisplayWidgetHid = tempToReal.get(el.displayWidget);
                    if (realDisplayWidgetHid) patch.displayWidget = realDisplayWidgetHid;
                }
                if (Object.keys(patch).length > 0) {
                    placer.dispatch({ type: 'PLACED_UPDATE', id: el.id, data: patch });
                }
            }
            // Reconcile the chosen layout's own hid: a forked custom layout is
            // created with a temp hid, and without this the next save would
            // try to UPDATE that temp hid (which no longer exists server-side).
            onTempHidsResolved?.(tempToReal);
        }
        // Skip `/fields/types` — see FormDesignerEditor for rationale; the
        // backend regenerates `_hid` ObjectIds on every call, so invalidating
        // it desyncs the FieldEdit form's slot-to-element matching.
        queryClient.invalidateQueries({
            predicate: (q) => String(q.queryKey?.[0] ?? '') !== '/fields/types',
        });
    }, [placer, onTempHidsResolved]);

    // ── Keyboard shortcuts ─────────────────────────────────────────────
    // Cmd+S → save modal (only when there are pending changes). Delete →
    // remove selected layout element or placement. Esc → clear all
    // selection. Mirrors `FormDesignerEditor`.
    const { setSelection } = useSelection();
    useDesignerKeyboardShortcuts({
        onSave: useCallback(() => {
            if (hasChanges) setSaveModalOpen(true);
        }, [hasChanges]),
        onDeleteSelected: useCallback(() => {
            if (selectedPath) {
                layoutDispatch({ type: 'ELEMENT_REMOVE', path: selectedPath });
                return;
            }
            if (selection.fieldHid) {
                const target = placer.state.elements.find((e) => placedReferenceHid(e) === selection.fieldHid);
                if (target) {
                    placer.dispatch({ type: 'PLACED_DELETE', id: target.id });
                    setSelection({});
                }
            }
        }, [selectedPath, selection.fieldHid, layoutDispatch, placer, setSelection]),
        onEscape: useCallback(() => {
            if (selectedPath) layoutDispatch({ type: 'DESELECT' });
            if (selection.fieldHid) setSelection({});
        }, [selectedPath, selection.fieldHid, layoutDispatch, setSelection]),
    });

    return (
        <Section>
            <SectionHeader
                title={displayLabel || 'Display Designer'}
                actions={
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <DisplayPreviewControls entity={entity} />
                        <Tooltip title="Choose layout">
                            <IconButton size="small" onClick={() => setLayoutChooserOpen(true)}>
                                <ViewQuiltIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                        <PageAreaPreviewToggle />
                        <Tooltip title="Advanced mode">
                            <IconButton
                                size="small"
                                onClick={() => layoutDispatch({ type: 'TOGGLE_ADVANCED' })}
                                color={advancedMode ? 'primary' : 'default'}
                            >
                                <TuneIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                        <DesignerHistoryButtons />
                        <Button
                            size="small"
                            variant="contained"
                            startIcon={<SaveIcon />}
                            disabled={!hasChanges}
                            onClick={() => setSaveModalOpen(true)}
                            sx={{ ml: 1 }}
                        >
                            Save
                            {hasChanges && (
                                <Typography component="span" variant="caption" sx={{ ml: 0.5, opacity: 0.85 }}>
                                    ({pendingChanges.length})
                                </Typography>
                            )}
                        </Button>
                    </Box>
                }
            />
            <SectionContent>
                <LayoutChooser
                    open={layoutChooserOpen}
                    onClose={() => setLayoutChooserOpen(false)}
                    templates={templates}
                    currentTemplateHid={currentTemplateHid}
                    onSelectTemplate={onSelectTemplate}
                    onSelectCustom={onSelectCustom}
                />

                <DesignerSaveModal
                    open={saveModalOpen}
                    onClose={() => setSaveModalOpen(false)}
                    actions={saveActions}
                    onSuccess={handleSaveSuccess}
                />

                <Box sx={{ display: 'flex', height: '100%', m: -2 }}>
                    <Box
                        sx={{
                            width: 280, minWidth: 280,
                            borderRight: 1, borderColor: 'divider',
                            bgcolor: 'background.paper',
                            display: 'flex', flexDirection: 'column',
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="fullWidth">
                            <Tab value="fields" label="Fields" />
                            <Tab value="layout" label="Layout" />
                        </Tabs>
                        <Box sx={{ flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                            {tab === 'fields' && (
                                <DisplayFieldsPalette fields={entityFields} />
                            )}
                            {tab === 'layout' && layoutEditable && (
                                <Box sx={{ flexGrow: 1, overflow: 'auto' }}><LayoutPaletteItems /></Box>
                            )}
                            {tab === 'layout' && !layoutEditable && (
                                <Box sx={{ p: 2, overflow: 'auto' }}>
                                    <Typography variant="body2" color="text.secondary">
                                        <T>Layout structure is locked while a template is selected.</T>
                                        {' '}
                                        <Link
                                            component="button"
                                            type="button"
                                            underline="hover"
                                            onClick={() => setLayoutChooserOpen(true)}
                                            sx={{ verticalAlign: 'baseline', cursor: 'pointer' }}
                                        >
                                            <T>Click here to change layout</T>
                                        </Link>
                                    </Typography>
                                </Box>
                            )}
                        </Box>
                        <Box sx={{ p: 1, borderTop: 1, borderColor: 'divider' }}>
                            <DeleteDropZone />
                        </Box>
                    </Box>

                    <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                        <SidebarRight
                            id="displayDesignerSidebar"
                            open={true}
                            sidebar={
                                <Box onMouseDown={(e) => e.stopPropagation()} sx={{ p: 1 }}>
                                    {/* Sidebar dispatch — see FormDesignerEditor for the
                                        ordering rationale (field/embedded → FieldEdit;
                                        text/display/view → PlacementSettings; layout-element
                                        → LayoutDesignerSettings; nothing → DisplaySettingsSidebar). */}
                                    {selection.fieldHid && !selectedPath
                                        ? <FieldEdit
                                            hid={selection.fieldHid}
                                            placementId={selection.placementId}
                                            previewValue={selectedPreviewValue}
                                        />
                                        : selection.placementId && !selectedPath
                                            ? <PlacementSettings placementId={selection.placementId} entityHid={entityHid} />
                                            : selectedPath
                                                ? <LayoutDesignerSettings />
                                                : <DisplaySettingsSidebar
                                                    metadata={displayMetadata}
                                                    onMetadataChange={onMetadataChange}
                                                    displayHid={displayHid}
                                                    bundle={displayMetadata.bundle ?? ''}
                                                    entityHid={entityHid}
                                                    headerTitle={headerTitle}
                                                    onHeaderTitleChange={onHeaderTitleChange}
                                                    actions={actions}
                                                    onActionsChange={onActionsChange}
                                                />}
                                </Box>
                            }
                        >
                            <Box sx={{ flexGrow: 1, overflow: 'auto', height: '100%' }}>
                                {/* Host boundary with the display's own defaults, like Display at
                                    runtime; slots and placements re-provide on top. */}
                                <FieldPresentationBoundary
                                    fieldDesign={displayMetadata.defaultFieldDesign}
                                    labelPlacement={displayMetadata.defaultLabelPlacement}
                                >
                                    <LayoutDesignerCanvas />
                                </FieldPresentationBoundary>
                            </Box>
                        </SidebarRight>
                    </Box>
                </Box>
            </SectionContent>
        </Section>
    );
}
