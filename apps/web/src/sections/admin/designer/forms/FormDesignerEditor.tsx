import type { IField, ILayout, IValues } from 'herp-types';
import { Box, Button, IconButton, Link, Tab, Tabs, Tooltip, Typography } from '@mui/material';
import T from '../../../../components/translation/Translation';
import SaveIcon from '@mui/icons-material/Save';
import TuneIcon from '@mui/icons-material/Tune';
import ViewQuiltIcon from '@mui/icons-material/ViewQuilt';
import { useCallback, useState } from 'react';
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
    type EmbeddedLayout,
    type PlacedField,
} from '../_shared/layout/placedField';
import {
    LayoutDesignerCanvas,
    LayoutDesignerSettings,
    useLayoutDesignerEditable,
} from '../_shared/layout/LayoutDesigner';
import { DeleteDropZone } from '../layouts/LayoutDesignerBottomBar';
import { useLayoutDesignerDispatch, useLayoutDesignerState } from '../layouts/LayoutDesignerContext';
import { LayoutPaletteItems } from '../_shared/layout/LayoutPaletteItems';
import { PageAreaPreviewToggle } from '../_shared/layout/PageAreaPreviewToggle';
import FieldEdit from '../_shared/field/FieldEdit';
import { FieldsPalette } from '../_shared/field/FieldsPalette';
import LayoutChooser from '../_shared/layout/LayoutChooser';
import { PlacementSettings } from '../_shared/layout/PlacementSettings';
import FormSettingsSidebar, { type FormMetadata } from './FormSettingsSidebar';
import { FieldPresentationBoundary } from '../../../../components/fields/fieldPresentation';
import { useDesignerKeyboardShortcuts } from '../_shared/useDesignerKeyboardShortcuts';

/**
 * @file Form Designer editor UI. Section header with title + actions (layout
 * chooser / page-area preview / advanced / history / save) plus three-pane body (left palette
 * tabs · center canvas inside the form's presentation boundary · right context-aware sidebar).
 *
 * Sidebar resolution: `selectedPath` (LayoutDesigner) wins over
 * `selection.fieldHid` (FormDesigner) — clicking a layout element switches
 * the sidebar to layout settings; clicking a field clears the layout
 * selection (see FieldChip) and shows FieldEdit.
 */
export function FormDesignerEditor({
    entityFields, bundle, formLabel, embeddedItems, entityName, entityBundle,
    templates, currentTemplateHid, onSelectTemplate, onSelectCustom,
    saveActions, hideSave, formMetadata, onMetadataChange, onTempHidsResolved,
    formHid, entityHid, headerTitle, onHeaderTitleChange,
    actions, actionLayout, onActionsChange, onActionLayoutChange,
}: {
    entityFields: IField[];
    /** The edited form's entity + its bundle, for the field save's backfill question. */
    entityName?: string;
    entityBundle?: string;
    bundle: string;
    formLabel: string;
    embeddedItems: EmbeddedLayout[];
    templates: ILayout[];
    currentTemplateHid?: string;
    onSelectTemplate: (template: ILayout) => void;
    onSelectCustom: () => void;
    saveActions?: SaveAction[];
    /** Suppress the Save button, SaveModal and the Cmd+S shortcut — for
     *  embedded sessions whose host owns the apply/cancel lifecycle. */
    hideSave?: boolean;
    /** Merged form metadata; its presentation defaults also open the canvas's host boundary. */
    formMetadata: FormMetadata;
    onMetadataChange: (next: IValues) => void;
    /** Resolved temp→real hids after a save — lets the host reconcile the
     *  chosen layout's own (possibly temp) hid so the next save updates it. */
    onTempHidsResolved?: (tempToReal: Map<string, string>) => void;
    /** Form hid + entity hid for the header-action editor. */
    formHid: string;
    entityHid?: string;
    /** Header-title override + header-action edits (see FormSettingsSidebar). */
    headerTitle: string;
    onHeaderTitleChange: (next: string) => void;
    actions: string[];
    actionLayout: string[];
    onActionsChange: (next: string[]) => void;
    onActionLayoutChange: (next: string[]) => void;
}) {
    const { selection } = useSelection();
    const { selectedPath, advancedMode } = useLayoutDesignerState();
    const layoutEditable = useLayoutDesignerEditable();
    const layoutDispatch = useLayoutDesignerDispatch();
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
            // Rotate BOTH the placement's field reference AND its per-
            // placement widget override hid. Without the widget rotation
            // the placer keeps the just-created tempHid in its state even
            // though the yml already has the realHid; FormSync's next push
            // then emits the stale tempHid in `layouts[].slots[].widget`,
            // and the strict tempHid assert kills the save because the
            // fresh round's tempToReal doesn't carry it anymore.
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
            // Reconcile the chosen layout's own (forked custom) temp hid → real,
            // else the next save UPDATEs a temp hid that no longer exists.
            onTempHidsResolved?.(tempToReal);
        }
        // Skip the metadata-schema query: the backend's `/fields/types` route
        // regenerates fresh `_hid` ObjectIds for its inner field-settings
        // entries on every call, even though the structural schema is
        // static. Invalidating it produces a hid-shape swap mid-session
        // that desyncs `<FieldEdit>`'s outer-form schema (from a new
        // batch) against the inner `<Form>`'s seeded-layouts atom (still
        // pointing at the previous batch's hids) — and `Layout.buildSlotMap`
        // matches nothing, leaving the field-settings sidebar empty.
        queryClient.invalidateQueries({
            predicate: (q) => String(q.queryKey?.[0] ?? '') !== '/fields/types',
        });
    }, [placer, onTempHidsResolved]);

    // ── Keyboard shortcuts ─────────────────────────────────────────────
    // Cmd+S opens the save modal (only when there's something to save —
    // otherwise the user expects a no-op, not a hidden "nothing pending"
    // modal). Delete removes whichever placement / layout-element is
    // selected. Esc clears both selection contexts.
    const { setSelection } = useSelection();
    useDesignerKeyboardShortcuts({
        onSave: useCallback(() => {
            if (hasChanges && !hideSave) setSaveModalOpen(true);
        }, [hasChanges, hideSave]),
        onDeleteSelected: useCallback(() => {
            // Layout element selection takes precedence (it's the more
            // "visual" selection; clicking a layout element on the canvas
            // clears any field selection, see FieldChip's onClick).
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
                title={formLabel || 'Form Designer'}
                actions={
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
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
                        {!hideSave && (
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
                        )}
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

                {!hideSave && (
                    <DesignerSaveModal
                        open={saveModalOpen}
                        onClose={() => setSaveModalOpen(false)}
                        actions={saveActions}
                        onSuccess={handleSaveSuccess}
                        entityName={entityName}
                        entityBundle={entityBundle}
                    />
                )}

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
                                <FieldsPalette fields={entityFields} bundle={bundle} embeddedItems={embeddedItems} />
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
                            id="formDesignerSidebar"
                            open={true}
                            sidebar={
                                <Box onMouseDown={(e) => e.stopPropagation()} sx={{ p: 1 }}>
                                    {/*
                                      * Sidebar dispatch order:
                                      *   1. `field` / `embeddedLayout` placement selected → FieldEdit.
                                      *      Both variants carry a `fieldHid` reference, so the
                                      *      existing FieldEdit pathway covers them.
                                      *   2. Non-reference placement selected (text / display / view)
                                      *      → PlacementSettings dispatches to a per-variant panel.
                                      *   3. Layout-element selection → LayoutDesignerSettings.
                                      *   4. Nothing selected → FormSettingsSidebar (top-level form metadata).
                                      */}
                                    {selection.fieldHid && !selectedPath
                                        ? <FieldEdit hid={selection.fieldHid} placementId={selection.placementId} />
                                        : selection.placementId && !selectedPath
                                            ? <PlacementSettings placementId={selection.placementId} entityHid={entityHid} />
                                            : selectedPath
                                                ? <LayoutDesignerSettings />
                                                : <FormSettingsSidebar
                                                    metadata={formMetadata}
                                                    onMetadataChange={onMetadataChange}
                                                    formHid={formHid}
                                                    bundle={bundle}
                                                    entityHid={entityHid}
                                                    headerTitle={headerTitle}
                                                    onHeaderTitleChange={onHeaderTitleChange}
                                                    actions={actions}
                                                    actionLayout={actionLayout}
                                                    onActionsChange={onActionsChange}
                                                    onActionLayoutChange={onActionLayoutChange}
                                                />}
                                </Box>
                            }
                        >
                            <Box sx={{ flexGrow: 1, overflow: 'auto', height: '100%' }}>
                                {/* Host boundary with the form's own defaults, like Form at
                                    runtime; slots and placements re-provide on top. */}
                                <FieldPresentationBoundary
                                    fieldDesign={formMetadata.defaultFieldDesign}
                                    labelPlacement={formMetadata.defaultLabelPlacement}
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
