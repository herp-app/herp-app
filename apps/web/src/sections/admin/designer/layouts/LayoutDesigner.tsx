import type { ILayoutRegion, ILayoutSidebarRail, ISchema, PageAreaKind } from 'herp-types';
import { Alert, Button, IconButton } from "herp-ui";
import { useCallback, useRef, useState } from 'react';
import {
    DndContext,
    PointerSensor,
    KeyboardSensor,
    useSensor,
    useSensors,
    pointerWithin,
    DragOverlay,
    type DragEndEvent,
    type DragStartEvent,
    type CollisionDetection,
} from '@dnd-kit/core';
import { Box, Chip, Tooltip, styled } from '@mui/material';
import TuneIcon from '@mui/icons-material/Tune';
import Section from '../../../../ui/section/Section';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SectionContent from '../../../../ui/section/SectionContent';
import SidebarRight from '../../../../ui/SidebarRight';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import { useDataContextById } from '../../../../app/dataContext/DataContext';
import { queryClient } from '../../../../Initializer';
import T, { useT } from '../../../../components/translation/Translation';
import { Modal } from '../../../../app/modal/Modal';
import {
    LayoutDesignerProvider,
    useLayoutDesignerDispatch,
    useLayoutDesignerState,
    createDefaultElement,
    type ElementPath,
    type LayoutElementType,
    ELEMENT_TYPE_LABELS,
} from './LayoutDesignerContext';
import { HistoryProvider } from '../_shared/history/HistoryProvider';
import { DesignerHistoryButtons } from '../_shared/history/DesignerHistoryButtons';
import { isPageAreaDrag, isRootLayoutDroppable, useDesignerHistoryShortcuts } from '../_shared/layout/useDesignerDnd';
import { LayoutPaletteItems } from '../_shared/layout/LayoutPaletteItems';
import { PageAreaPreviewToggle } from '../_shared/layout/PageAreaPreviewToggle';
import LayoutDesignerCanvas from './LayoutDesignerCanvas';
import LayoutDesignerSidebar from './LayoutDesignerSidebar';
import LayoutDesignerBottomBar from './LayoutDesignerBottomBar';
import useLayoutDesignerSave from './useLayoutDesignerSave';
import outer from "../../../../ui/spacing/outerSpacing.module.css";

/**
 * @file Standalone layout designer (admin › layouts): loads a layout template, mounts the layout
 * designer state with its own DndContext (palette, canvas, delete zone; a page-area drag only
 * targets the root region), the header toggles (page-area preview, advanced mode), history and
 * save.
 */

// ── Default empty layout for new templates ───────────────────────────

const EMPTY_ROOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    gap: 'md',
    elements: [],
};

// ── Data Loader ──────────────────────────────────────────────────────

export default function LayoutDesigner({ createTemplate }: { createTemplate?: boolean } = {}) {
    const context = useDataContextById('contentId') as { contentId?: string } | undefined;
    const contentId = context?.contentId;
    const isCreateTemplate = createTemplate;

    const { data: layoutData } = useConfiguration<{
        _hid: string;
        name: string;
        label: string;
        bundle: string;
        template?: boolean;
        root: ILayoutRegion;
        sidebarRail?: ILayoutSidebarRail;
    }>(contentId ? `/layouts/${contentId}` : undefined);

    const { data: schemaResponse } = useConfiguration<{ schema: ISchema }>('/layouts/schema');

    const [reloadKey, setReloadKey] = useState(0);
    const [createdHid, setCreatedHid] = useState<string | undefined>();

    const effectiveContentId = createdHid ?? contentId;

    const handleSaveComplete = useCallback(() => {
        if (effectiveContentId) {
            queryClient.invalidateQueries({ queryKey: [`/layouts/${effectiveContentId}`] }).then(() => {
                setReloadKey(k => k + 1);
            });
        }
        queryClient.invalidateQueries({ queryKey: ['/layouts'] });
    }, [effectiveContentId]);

    const handleCreated = useCallback((hid: string) => {
        setCreatedHid(hid);
    }, []);

    // Creating a new template — no need to wait for layout data
    if (isCreateTemplate && !contentId) {
        if (!schemaResponse?.schema) {
            return <LoadingConfiguration />;
        }
        return (
            <HistoryProvider>
                <LayoutDesignerProvider
                    key={`new-${reloadKey}`}
                    root={EMPTY_ROOT}
                    name=""
                    label=""
                    bundle=""
                    template={true}
                    layoutSchema={schemaResponse.schema}
                >
                    <LayoutDesignerUi
                        onSaveComplete={handleSaveComplete}
                        onCreated={handleCreated}
                    />
                </LayoutDesignerProvider>
            </HistoryProvider>
        );
    }

    if (!layoutData || !schemaResponse?.schema) {
        return <LoadingConfiguration />;
    }

    return (
        <HistoryProvider>
            <LayoutDesignerProvider
                key={reloadKey}
                root={layoutData.root}
                sidebarRail={layoutData.sidebarRail}
                name={layoutData.name}
                label={layoutData.label}
                bundle={layoutData.bundle}
                template={layoutData.template}
                _hid={layoutData._hid}
                layoutSchema={schemaResponse.schema}
            >
                <LayoutDesignerUi
                    contentId={contentId!}
                    onSaveComplete={handleSaveComplete}
                    onCreated={handleCreated}
                />
            </LayoutDesignerProvider>
        </HistoryProvider>
    );
}

// ── Main UI ──────────────────────────────────────────────────────────

const WrapperBox = styled(Box)(({theme}) => ({
    margin: theme.spacing(-2),
    height: `calc(100% + ${theme.spacing(4)})`,
}));

function LayoutDesignerUi({ contentId, onSaveComplete, onCreated }: {
    contentId?: string;
    onSaveComplete: () => void;
    onCreated?: (hid: string) => void;
}) {
    const dispatch = useLayoutDesignerDispatch();
    const { advancedMode, label, root } = useLayoutDesignerState();
    const [activeDragData, setActiveDragData] = useState<Record<string, unknown> | null>(null);
    const canvasRef = useRef<HTMLDivElement>(null);
    // Latest root for collision-free ids of new elements, read at drop time without
    // re-creating the memoised drop handler on every edit.
    const rootRef = useRef<ILayoutRegion>(root);
    rootRef.current = root;

    // Keyboard shortcuts (Cmd+Z / Cmd+Shift+Z) routed through HistoryProvider.
    useDesignerHistoryShortcuts();

    // Save
    const { save, saveState, resetSave } = useLayoutDesignerSave(onSaveComplete, onCreated);
    const t = useT();

    // DnD sensors
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(KeyboardSensor),
    );

    // Only allow drops on canvas regions and the delete zone;
    // ignore collisions when pointer is over the left palette sidebar
    const collisionDetection: CollisionDetection = useCallback((args) => {
        // Check if pointer is inside the canvas area
        if (canvasRef.current && args.pointerCoordinates) {
            const rect = canvasRef.current.getBoundingClientRect();
            const { x, y } = args.pointerCoordinates;
            const isOverCanvas = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
            if (!isOverCanvas) {
                // Still allow delete zone (bottom bar is outside canvas)
                const pointerCollisions = pointerWithin(args);
                const deleteZone = pointerCollisions.find(c => c.id === 'delete-zone');
                return deleteZone ? [deleteZone] : [];
            }
        }

        const pointerCollisions = pointerWithin(args);
        const deleteZone = pointerCollisions.find(c => c.id === 'delete-zone');
        if (deleteZone) return [deleteZone];

        // Find closest droppable to the pointer (not the dragged element center)
        const pointer = args.pointerCoordinates;
        if (!pointer) return [];

        const isInRect = (r: { left: number; top: number; width: number; height: number }) =>
            pointer.x >= r.left && pointer.x <= r.left + r.width &&
            pointer.y >= r.top && pointer.y <= r.top + r.height;

        // A page area may only land in the root region: its drags see only the root's droppables.
        const pageAreaDrag = isPageAreaDrag(args.active?.data?.current as Record<string, unknown> | undefined);
        const containers = args.droppableContainers.filter(c => {
            const id = String(c.id);
            if (!id.startsWith('drop:') && !id.startsWith('gap:')) return false;
            return !pageAreaDrag || isRootLayoutDroppable(c.data.current as Record<string, unknown> | undefined);
        });

        // Find the innermost region the pointer is inside (prefer deeper/smaller regions)
        let innermostRegion: { id: string | number; data: unknown; area: number } | null = null;
        for (const container of containers) {
            const id = String(container.id);
            if (!id.startsWith('drop:')) continue;
            const rect = container.rect.current;
            if (!rect || !isInRect(rect)) continue;
            const area = rect.width * rect.height;
            if (!innermostRegion || area < innermostRegion.area) {
                innermostRegion = { id: container.id, data: container.data, area };
            }
        }

        // Among gaps, find the closest one to the pointer
        let closestGap: { id: string | number; data: unknown } | null = null;
        let closestGapDist = Infinity;
        for (const container of containers) {
            const id = String(container.id);
            if (!id.startsWith('gap:')) continue;
            const rect = container.rect.current;
            if (!rect) continue;
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const dist = Math.sqrt((pointer.x - cx) ** 2 + (pointer.y - cy) ** 2);
            if (dist < closestGapDist) {
                closestGapDist = dist;
                closestGap = { id: container.id, data: container.data };
            }
        }

        // Prefer gap if it's close (within 60px), otherwise use the region the pointer is inside
        if (closestGap && closestGapDist < 60) {
            return [{ id: closestGap.id, data: { droppableContainer: closestGap } }];
        }
        if (innermostRegion) {
            return [{ id: innermostRegion.id, data: { droppableContainer: innermostRegion } }];
        }
        // Fallback to closest gap at any distance
        if (closestGap) {
            return [{ id: closestGap.id, data: { droppableContainer: closestGap } }];
        }
        return [];
    }, []);

    const handleDragStart = useCallback((event: DragStartEvent) => {
        setActiveDragData((event.active.data.current as Record<string, unknown>) ?? null);
    }, []);

    const handleDragEnd = useCallback((event: DragEndEvent) => {
        setActiveDragData(null);
        const { active, over } = event;
        if (!over || !active.data.current) return;

        const activeData = active.data.current as Record<string, unknown>;
        const overId = String(over.id);
        const overData = (over.data.current ?? {}) as Record<string, unknown>;

        // Drop on delete zone
        if (overId === 'delete-zone') {
            if (activeData.type === 'canvas-element') {
                dispatch({ type: 'ELEMENT_REMOVE', path: activeData.path as ElementPath });
            }
            return;
        }

        // Drop on a gap indicator → insert at specific index
        if (overData.type === 'gap') {
            const regionPath = overData.regionPath as ElementPath;
            const toIndex = overData.index as number;

            if (activeData.type === 'palette') {
                const elementType = activeData.elementType as LayoutElementType;
                const element = createDefaultElement(elementType, {
                    regionLayout: activeData.regionLayout as 'stack' | 'grid' | undefined,
                    pageArea: activeData.pageArea as PageAreaKind | undefined,
                    root: rootRef.current,
                });
                dispatch({
                    type: 'ELEMENT_ADD',
                    parentPath: regionPath,
                    element,
                    index: toIndex,
                });
            } else if (activeData.type === 'canvas-element') {
                dispatch({
                    type: 'ELEMENT_MOVE',
                    fromPath: activeData.path as ElementPath,
                    toParentPath: regionPath,
                    toIndex,
                });
            }
            return;
        }

        // Drop from palette → create new element (fallback: append to region)
        if (activeData.type === 'palette' && overData.type === 'region') {
            const elementType = activeData.elementType as LayoutElementType;
            const element = createDefaultElement(elementType, {
                regionLayout: activeData.regionLayout as 'stack' | 'grid' | undefined,
                pageArea: activeData.pageArea as PageAreaKind | undefined,
                root: rootRef.current,
            });
            dispatch({
                type: 'ELEMENT_ADD',
                parentPath: overData.path as ElementPath,
                element,
            });
            return;
        }

        // Move existing canvas element to a region (fallback: append)
        if (activeData.type === 'canvas-element' && overData.type === 'region') {
            dispatch({
                type: 'ELEMENT_MOVE',
                fromPath: activeData.path as ElementPath,
                toParentPath: overData.path as ElementPath,
                toIndex: 999,
            });
            return;
        }
    }, [dispatch]);

    return (
        <Section>
            <SectionHeader
                title={label || 'Layout Designer'}
                actions={
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <PageAreaPreviewToggle />
                        <Tooltip title="Advanced mode">
                            <IconButton
                                size="small"
                                onClick={() => dispatch({ type: 'TOGGLE_ADVANCED' })}
                                color={advancedMode ? 'primary' : 'default'}
                            >
                                <TuneIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                        <DesignerHistoryButtons />
                        <Button onClick={save} variant="contained" className={outer.ml1}>
                            <T>Save</T>
                        </Button>
                    </Box>
                }
            />
            <SectionContent>
                
                <DndContext
                    sensors={sensors}
                    collisionDetection={collisionDetection}
                    onDragStart={handleDragStart}
                    onDragEnd={handleDragEnd}
                    onDragCancel={() => setActiveDragData(null)}
                >
                
                    <SidebarRight
                        id="layoutDesignerSettings"
                        open={true}
                        sidebar={
                            <Box onMouseDown={e => e.stopPropagation()}>
                                <LayoutDesignerSidebar />
                            </Box>
                        }
                    >
                        <WrapperBox>
                            <Box sx={{ display: 'flex', height: '100%' }}>
                                {/* Left sidebar: palette */}
                                <Box sx={{
                                    width: 260,
                                    minWidth: 260,
                                    borderRight: 1,
                                    borderColor: 'divider',
                                    overflow: 'auto',
                                    bgcolor: 'background.paper',
                                }}
                                    onMouseDown={e => e.stopPropagation()}
                                >
                                    <LayoutPaletteItems />
                                </Box>
                                {/* Center: canvas + bottom bar */}
                                <Box ref={canvasRef} sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minWidth: 0 }}>
                                    <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                                        <LayoutDesignerCanvas />
                                    </Box>
                                    <LayoutDesignerBottomBar />
                                </Box>
                            </Box>
                        </WrapperBox>
                    </SidebarRight>
                    <DragOverlay>
                        {activeDragData && (
                            <Box sx={{
                                px: 2,
                                py: 0.5,
                                bgcolor: 'background.paper',
                                boxShadow: 3,
                                borderRadius: 1,
                                display: 'flex',
                                alignItems: 'center',
                                gap: 1,
                            }}>
                                <Chip
                                    label={
                                        activeDragData.type === 'palette'
                                            ? ELEMENT_TYPE_LABELS[activeDragData.elementType as LayoutElementType]
                                            : activeDragData.elementKey
                                                ? ELEMENT_TYPE_LABELS[activeDragData.elementKey as LayoutElementType]
                                                : 'Element'
                                    }
                                    size="small"
                                    color="primary"
                                />
                            </Box>
                        )}
                    </DragOverlay>
                
                </DndContext>
            </SectionContent>

            <Modal
                open={saveState.status !== 'idle'}
                label={t('Saving Layout')}
                size="sm"
                onClose={resetSave}
                showApply={false}
                showClose={saveState.status === 'success' || saveState.status === 'error'}
                canClose={() => saveState.status === 'success' || saveState.status === 'error'}
            >
                <Box sx={{ p: 2, minWidth: 400 }}>
                    {saveState.message}
                    {saveState.errors.length > 0 && (
                        <Alert severity="error" className={outer.mt2}>
                            {saveState.errors.map((err, i) => <div key={i}>{err}</div>)}
                        </Alert>
                    )}
                    {(saveState.status === 'success' || saveState.status === 'error') && (
                        <Box sx={{ mt: 2, display: 'flex', justifyContent: 'flex-end' }}>
                            <Button onClick={resetSave}>
                                <T>Continue Editing</T>
                            </Button>
                        </Box>
                    )}
                </Box>
            </Modal>
        </Section>
    );
}
