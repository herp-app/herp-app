import type { IDashboard, ILayout, ILayoutConfiguration, IValues } from 'herp-types';
import { Text } from "herp-ui";
import { Box } from '@mui/material';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useConfiguration from '../../../../utils/useConfiguration';
import { useHistory } from '../_shared/history/HistoryProvider';
import LayoutDesigner from '../_shared/layout/LayoutDesigner';
import { LayoutEntityProvider } from '../_shared/layout/LayoutEntityContext';
import ElementPlacer, { type ElementPlacerAction } from '../_shared/layout/ElementPlacer';
import type { SaveAction } from '../_shared/save/DesignerSaveModal';
import { useDesignerSave } from '../_shared/save/DesignerSave';
import { newTempHid } from '../_shared/save/references';
import { FieldChip } from '../_shared/field/FieldChip';
import {
    placedFieldHid,
    placementOverridesFromSlot,
    placementSeedSlotKeys,
        type PlacedField,
} from '../_shared/layout/placedField';
import { getSlotElementKind, normalizeSlotElementRefs } from '../../../../components/layout/elementUtils';
import { forkSidebarRail } from '../_shared/layout/forkSidebarRail';
import { normalizeLayoutRoot } from '../_shared/layout/normalizeLayoutRoot';
import { emptyStandaloneElement, isStandaloneKind } from '../_shared/layout/standaloneElements';
import { DashboardDesignerEditor } from './DashboardDesignerEditor';
import { DashboardSync } from './DashboardSync';
import { useDashboardPreview } from './DashboardPreviewContext';
import { DataContextProvider } from '../../../../app/dataContext/DataContext';
import { DOCUMENT_LAYOUT_DEFAULT_TEMPLATE_HID } from '../_shared/layout/DocumentLayoutPreview';
import { newPlacementItemHid } from '../_shared/layout/placementId';
import { DesignerModeBoundary } from '../_shared/state/designerMode.atom';

/**
 * @file The dashboard designer's inner shell and editing surface: loads the dashboard, seeds its
 * placements (with their stable id and every per-placement override; a new one gets its id here) and mounts the layout designer with the dashboard
 * editor and settings sidebar, with its metadata edits (an emptied description is saved as null).
 */

const LAYOUT_CHOICE_MODULE_ID = 'dashboardDesigner.layoutChoice';

/**
 * Loads dashboard-derived data, builds initial placements from the
 * dashboard's saved layout, and mounts the LayoutDesigner + ElementPlacer
 * stack with DashboardDesignerEditor as the editor UI. Mirrors
 * `DisplayDesignerInner` minus the entity / fields / preview-sample
 * machinery (dashboards aren't entity-bound; preview is a structure ↔
 * rendered toggle).
 *
 * The canvas is wrapped in a private `dashboardDesignerScope`
 * DataContextProvider for instance isolation — design-time writes that
 * Display elements make during preview don't leak into the outer
 * page-navigation scope. No publisher inside the wrap because there's
 * nothing to publish (each Display element fetches its own data via its
 * hardcoded `displayReference` + `contentId`).
 */
export function DashboardDesignerInner({
    dashboard, saveActions,
}: {
    dashboard: IDashboard;
    saveActions?: SaveAction[];
}) {
    const history = useHistory();
    const { pushChange } = useDesignerSave();

    // Metadata edits — held here so the merged result feeds `DashboardSync`
    // (single `dashboard:update` push channel) and the editor UI (live label
    // in the section header).
    const [metadataEdits, setMetadataEdits] = useState<Omit<Partial<IDashboard>, 'description'> & { description?: string | null }>({});
    const editedDashboard = useMemo<IDashboard>(
        () => ({ ...dashboard, ...metadataEdits } as IDashboard),
        [dashboard, metadataEdits],
    );
    const handleMetadataChange = useCallback((next: IValues) => {
        setMetadataEdits({
            label: typeof next.label === 'string' ? next.label : undefined,
            name: typeof next.name === 'string' ? next.name : undefined,
            bundle: typeof next.bundle === 'string' ? next.bundle : undefined,
            // An emptied description goes out as null, so the save takes it out of the yml.
            description: typeof next.description === 'string' && next.description !== '' ? next.description : null,
        });
    }, []);

    const mainConfig = useMemo<ILayoutConfiguration | undefined>(() => {
        return dashboard.layouts?.[0];
    }, [dashboard.layouts]);

    const mainLayout = useMemo<ILayout | undefined>(() => {
        const raw = mainConfig?.layout;
        if (!raw) return undefined;
        if (typeof raw === 'string') return undefined;
        return raw as ILayout;
    }, [mainConfig]);
    const mainLayoutHidFromString = typeof mainConfig?.layout === 'string'
        ? (mainConfig.layout as unknown as string)
        : undefined;

    const layoutsQuery = useConfiguration<ILayout[]>('/layouts');
    const allLayouts = useMemo<ILayout[]>(() => layoutsQuery.data ?? [], [layoutsQuery.data]);
    const templates = useMemo<ILayout[]>(() => allLayouts.filter((l) => l.template), [allLayouts]);

    const initialLayout = useMemo<ILayout | undefined>(() => {
        if (mainLayout) return mainLayout;
        if (mainLayoutHidFromString) {
            return allLayouts.find((l) => String(l._hid) === mainLayoutHidFromString);
        }
        return undefined;
    }, [mainLayout, mainLayoutHidFromString, allLayouts]);

    const [chosenLayout, setChosenLayout] = useState<ILayout | undefined>(initialLayout);
    useEffect(() => {
        if (chosenLayout) return;
        if (initialLayout) {
            setChosenLayout(initialLayout);
            return;
        }
        // Newly-created dashboard with no layout — fall back to the One
        // Column template so the canvas isn't stuck on the empty-layout
        // notice. DashboardSync then ties the dashboard to this layout on save.
        if (templates.length === 0) return;
        const fallback = templates.find((t) => String(t._hid) === DOCUMENT_LAYOUT_DEFAULT_TEMPLATE_HID)
            ?? templates[0];
        if (fallback) setChosenLayout(fallback);
    }, [chosenLayout, initialLayout, templates]);

    const chosenLayoutHid = chosenLayout?._hid ? String(chosenLayout._hid) : undefined;
    const chosenIsTemplate = !!chosenLayout?.template;

    const chosenLayoutRef = useRef(chosenLayout);
    chosenLayoutRef.current = chosenLayout;
    useEffect(() => {
        return history.registerSetter(LAYOUT_CHOICE_MODULE_ID, (incoming) => {
            setChosenLayout(incoming as ILayout | undefined);
        });
    }, [history]);
    const setChosenLayoutWithHistory = useCallback((next: ILayout | undefined) => {
        const prev = chosenLayoutRef.current;
        if (prev === next) return;
        history.push({
            moduleId: LAYOUT_CHOICE_MODULE_ID,
            prevState: prev,
            nextState: next,
            label: next?.label ? `Switch to layout "${next.label}"` : 'Switch layout',
        });
        setChosenLayout(next);
    }, [history]);

    /** Custom-layout pick — mirrors DisplayDesignerInner.handleSelectCustom.
     *  Forks the current template's root into a fresh editable layout doc
     *  via `layout:create` ChangeOp so the structural palette unlocks. */
    const handleSelectCustom = useCallback(() => {
        if (chosenLayoutRef.current && !chosenLayoutRef.current.template) return;
        if (initialLayout && !initialLayout.template) {
            setChosenLayoutWithHistory(initialLayout);
            return;
        }
        const seedRoot = normalizeLayoutRoot(
            chosenLayoutRef.current?.root
                ?? { id: 'root', layout: 'stack', gap: 'md', elements: [{ slot: { id: 'main' } }] },
        );
        const tempHid = newTempHid('layout');
        const customLayout = {
            _hid: tempHid,
            type: 'layout' as const,
            bundle: dashboard.bundle,
            name: `${dashboard.name}Layout`,
            label: `${dashboard.label} Layout`,
            root: seedRoot,
            // A dashboard's own layout starts without a rail (the template's sections are kept,
            // switched off).
            sidebarRail: forkSidebarRail(chosenLayoutRef.current?.sidebarRail, seedRoot, false),
            template: false,
        } as unknown as ILayout;
        pushChange({
            type: 'layout',
            op: { kind: 'create', tempHid, data: customLayout as unknown as IValues },
        });
        setChosenLayoutWithHistory(customLayout);
    }, [initialLayout, setChosenLayoutWithHistory, dashboard.bundle, dashboard.name, dashboard.label, pushChange]);

    const { mode: previewMode } = useDashboardPreview();
    const renderAsPreview = previewMode === 'preview';

    const placedCounterRef = useRef(0);
    const handlePaletteDrop = useCallback((
        activeData: Record<string, unknown>,
        slotId: string,
        index: number | undefined,
        dispatch: (action: ElementPlacerAction<PlacedField>) => void,
    ) => {
        // Dashboards only accept standalone variants — no field branch.
        // If something else comes through the drag handler (e.g. a stray
        // field drag from a shared palette component), drop it silently.
        const layoutKind = activeData.layoutElementKind;
        if (isStandaloneKind(layoutKind)) {
            const placedId = `placed-${layoutKind}-${++placedCounterRef.current}`;
            dispatch({
                type: 'PLACED_SET',
                element: {
                    id: placedId,
                    itemHid: newPlacementItemHid(),
                    element: emptyStandaloneElement(layoutKind),
                },
            });
            dispatch({ type: 'SLOT_ASSIGN', slotId, elementId: placedId, index });
            return;
        }
    }, []);

    const { initialElements, initialSlotAssignments, initialVisibilityGroups } = useMemo(() => {
        const elements: PlacedField[] = [];
        const assignments: Record<string, string[]> = {};
        const visibilityGroups = mainConfig?.visibilityGroups;
        if (!mainConfig?.slots) return { initialElements: elements, initialSlotAssignments: assignments, initialVisibilityGroups: visibilityGroups };

        let counter = 0;
        // A placement inside a placed card goes under the card's inner slot.
        const seedKeys = placementSeedSlotKeys(mainConfig.slots);
        for (const [index, slot] of mainConfig.slots.entries()) {
            const normalized = normalizeSlotElementRefs(slot.element);
            const kind = getSlotElementKind(normalized);
            if (!kind) continue;
            const id = `placed-${++counter}`;
            // Every saved per-placement override, written back by DashboardSync
            // through the mirrored wire builder.
            elements.push({
                id,
                element: normalized,
                ...placementOverridesFromSlot(slot),
            });
            (assignments[seedKeys[index]] ??= []).push(id);
        }
        return { initialElements: elements, initialSlotAssignments: assignments, initialVisibilityGroups: visibilityGroups };
    }, [mainConfig]);

    if (!chosenLayout) {
        return (
            <Box sx={{ p: 4 }}>
                <Text variant="body2" color="muted">
                    Dashboard has no main layout to edit.
                </Text>
            </Box>
        );
    }

    return (
        <DesignerModeBoundary mode="display">
        <DataContextProvider contextName="dashboardDesignerScope">
        <LayoutEntityProvider value={{ contentType: 'Content__system__users' }}>
        <LayoutDesigner hid={chosenLayoutHid} data={chosenLayout} editable={!chosenIsTemplate}>
            <ElementPlacer<PlacedField>
                initialElements={initialElements}
                initialSlotAssignments={initialSlotAssignments}
                initialVisibilityGroups={initialVisibilityGroups}
                renderElement={(el) => {
                    // Dashboard placements are always standalone variants —
                    // FieldChip's `field`/`previewValue` props stay undefined
                    // and StandaloneVariantChip handles the render.
                    // `structureMode` flips the chip between info-card and
                    // live-render mode, mirroring DisplayDesigner's pattern.
                    const fHid = placedFieldHid(el);
                    return (
                        <FieldChip
                            placement={el}
                            field={undefined}
                            structureMode={!renderAsPreview}
                            // Pre-empt the unused-var warning when fHid is set
                            // by a stray field placement (Lego rule).
                            previewValue={fHid ? undefined : undefined}
                        />
                    );
                }}
                onPaletteDrop={handlePaletteDrop}
            >
                <DashboardSync
                    dashboard={editedDashboard}
                    dashboardHid={String(dashboard._hid)}
                    chosenLayoutHid={chosenLayoutHid}
                />
                <DashboardDesignerEditor
                    dashboardLabel={editedDashboard.label}
                    templates={templates}
                    currentTemplateHid={chosenIsTemplate ? chosenLayoutHid : undefined}
                    onSelectTemplate={(template) => setChosenLayoutWithHistory(template)}
                    onSelectCustom={handleSelectCustom}
                    saveActions={saveActions}
                    dashboardMetadata={{
                        label: editedDashboard.label,
                        name: editedDashboard.name,
                        bundle: editedDashboard.bundle,
                        description: typeof editedDashboard.description === 'string' ? editedDashboard.description : undefined,
                    }}
                    onMetadataChange={handleMetadataChange}
                />
            </ElementPlacer>
        </LayoutDesigner>
        </LayoutEntityProvider>
        </DataContextProvider>
        </DesignerModeBoundary>
    );
}
