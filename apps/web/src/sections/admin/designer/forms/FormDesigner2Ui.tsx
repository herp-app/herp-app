import type { IFormDesignerFieldConfiguration } from './FormDesigner2Context';
import type { FormActionRef } from '../../../../components/forms/FormAction';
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
import type { ILayout2, ILayout2Region } from 'herp-types';
import { Box, Button, Card, CardActionArea, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Alert, Typography } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import ViewQuiltIcon from '@mui/icons-material/ViewQuilt';
import Section from '../../../../ui/section/Section';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SectionContent from '../../../../ui/section/SectionContent';
import SidebarRight from '../../../../ui/SidebarRight';
import T from '../../../../components/translation/Translation';
import { FormProvider } from '../../../../components/forms/formContext/FormContext';
import { useUserState } from '../../../../components/user/UserContext';
import { getHid } from '../../../../utils/helper';
import useConfiguration from '../../../../utils/useConfiguration';
import {
    useLayoutDesigner2KeyboardShortcuts,
    createDefaultElement,
    ELEMENT_TYPE_LABELS,
    type ElementPath,
    type Layout2ElementType,
} from '../layouts2/LayoutDesigner2Context';
import LayoutDesigner2BottomBar from '../layouts2/LayoutDesigner2BottomBar';
import { MiniRegion } from '../layouts2/LayoutsListView';
import { useFormDesigner2State, useFormDesigner2Dispatch } from './FormDesigner2Context';
import FormDesigner2Canvas from './FormDesigner2Canvas';
import FormDesigner2LeftSidebar from './FormDesigner2LeftSidebar';
import FormDesigner2RightSidebar from './FormDesigner2RightSidebar';
import FormDesigner2SidebarFormEdit from './FormDesigner2SidebarFormEdit';
import useFormDesigner2Save from './useFormDesigner2Save';

export default function FormDesigner2Ui({ onSaveComplete }: {
    onSaveComplete: () => void;
}) {
    const { formConfiguration, templateLayoutHid, templateLayoutLabel } = useFormDesigner2State();
    const dispatch = useFormDesigner2Dispatch();
    const { user } = useUserState();
    const [activeDragData, setActiveDragData] = useState<Record<string, unknown> | null>(null);
    const canvasRef = useRef<HTMLDivElement>(null);
    const formSettingsActionRef = useRef<FormActionRef>(null);
    const [formSettingsOpen, setFormSettingsOpen] = useState(false);
    const [layoutChooserOpen, setLayoutChooserOpen] = useState(false);
    const isTemplateMode = !!templateLayoutHid;

    // Keyboard shortcuts (undo/redo)
    useLayoutDesigner2KeyboardShortcuts();

    // Save
    const { save, saveState, resetSave } = useFormDesigner2Save(onSaveComplete);

    // DnD sensors
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(KeyboardSensor),
    );

    // Collision detection: merged from layout2 + field-aware slot detection
    const collisionDetection: CollisionDetection = useCallback((args) => {
        // Check if pointer is inside the canvas area
        if (canvasRef.current && args.pointerCoordinates) {
            const rect = canvasRef.current.getBoundingClientRect();
            const { x, y } = args.pointerCoordinates;
            const isOverCanvas = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
            if (!isOverCanvas) {
                const pointerCollisions = pointerWithin(args);
                const deleteZone = pointerCollisions.find(c => c.id === 'delete-zone');
                return deleteZone ? [deleteZone] : [];
            }
        }

        const pointerCollisions = pointerWithin(args);
        const deleteZone = pointerCollisions.find(c => c.id === 'delete-zone');
        if (deleteZone) return [deleteZone];

        const pointer = args.pointerCoordinates;
        if (!pointer) return [];

        // For field drags and slot-field drags, prefer gap indicators > slot droppables
        const activeData = args.active?.data?.current as Record<string, unknown> | undefined;
        if (activeData?.type === 'field' || activeData?.type === 'slot-field' || activeData?.type === 'sub-slot-field') {
            // 1. Check for slot-gap indicators (blue bar between fields) — closest to pointer
            const gapContainers = args.droppableContainers.filter(c => {
                const id = String(c.id);
                return id.startsWith('slot-gap:') || id.includes(':slot-gap:');
            });
            let closestGap: { id: string | number; data: any } | null = null;
            let closestGapDist = Infinity;
            for (const container of gapContainers) {
                const rect = container.rect.current;
                if (!rect) continue;
                // Expand hit area: full width of the gap, generous vertical tolerance
                const cx = rect.left + rect.width / 2;
                const cy = rect.top + rect.height / 2;
                if (pointer.x >= rect.left && pointer.x <= rect.left + rect.width) {
                    const dist = Math.abs(pointer.y - cy);
                    if (dist < 24 && dist < closestGapDist) {
                        closestGapDist = dist;
                        closestGap = { id: container.id, data: { droppableContainer: container } };
                    }
                }
            }
            if (closestGap) return [{ id: closestGap.id, data: closestGap.data }];

            // 2. Fall back to slot container (for empty slots or general drop)
            const slotContainers = args.droppableContainers.filter(c => {
                const id = String(c.id);
                return (id.startsWith('slot:') || id.includes(':slot:')) && !id.includes('slot-gap:') && !id.includes('slot-field:');
            });
            let best: { id: string | number; data: any; area: number } | null = null;
            for (const container of slotContainers) {
                const rect = container.rect.current;
                if (!rect) continue;
                if (pointer.x >= rect.left && pointer.x <= rect.left + rect.width &&
                    pointer.y >= rect.top && pointer.y <= rect.top + rect.height) {
                    const area = rect.width * rect.height;
                    if (!best || area < best.area) {
                        best = { id: container.id, data: { droppableContainer: container }, area };
                    }
                }
            }
            if (best) return [{ id: best.id, data: best.data }];
            return [];
        }

        // Layout element drags: same logic as LayoutDesigner2
        const isInRect = (r: { left: number; top: number; width: number; height: number }) =>
            pointer.x >= r.left && pointer.x <= r.left + r.width &&
            pointer.y >= r.top && pointer.y <= r.top + r.height;

        const containers = args.droppableContainers.filter(c => {
            const id = String(c.id);
            return id.startsWith('drop:') || id.startsWith('gap:');
        });

        let innermostRegion: { id: string | number; data: any; area: number } | null = null;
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

        let closestGap: { id: string | number; data: any } | null = null;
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

        if (closestGap && closestGapDist < 60) {
            return [{ id: closestGap.id, data: { droppableContainer: closestGap } }];
        }
        if (innermostRegion) {
            return [{ id: innermostRegion.id, data: { droppableContainer: innermostRegion } }];
        }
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
            if (activeData.type === 'slot-field') {
                dispatch({
                    type: 'SLOT_UNASSIGN',
                    slotId: activeData.slotId as string,
                    fieldId: activeData.fieldId as string,
                });
            }
            if (activeData.type === 'sub-slot-field') {
                dispatch({
                    type: 'SUB_SLOT_UNASSIGN',
                    fieldHid: activeData.fieldHid as string,
                    slotId: activeData.slotId as string,
                    fieldId: activeData.fieldId as string,
                });
            }
            return;
        }

        // Field or slot-field dropped on a slot-gap (reorder / insert at position)
        if (overId.startsWith('slot-gap:')) {
            // slot-gap:${slotId}:${index}
            const parts = overId.split(':');
            const slotId = parts[1];
            const toIndex = parseInt(parts[2], 10);

            if (activeData.type === 'slot-field') {
                const fieldId = activeData.fieldId as string;
                const fromSlotId = activeData.slotId as string;
                const fromIndex = activeData.index as number;

                if (fromSlotId === slotId) {
                    // Reorder within same slot
                    const adjustedIndex = toIndex > fromIndex ? toIndex - 1 : toIndex;
                    if (adjustedIndex !== fromIndex) {
                        dispatch({ type: 'SLOT_REORDER', slotId, fieldId, toIndex: adjustedIndex });
                    }
                } else {
                    // Move between slots at specific position
                    dispatch({ type: 'SLOT_MOVE_FIELD', fieldId, fromSlotId, toSlotId: slotId, toIndex });
                }
                return;
            }

            if (activeData.type === 'field') {
                const fieldItem = activeData.item as Omit<IFormDesignerFieldConfiguration, 'parent'>;
                if (!fieldItem) return;

                const entityHid = formConfiguration.entity?._hid?.toString() ?? '';
                dispatch({
                    type: 'FIELD_SET',
                    field: {
                        id: fieldItem.id,
                        configuration: fieldItem.configuration,
                        isNew: fieldItem.isNew,
                        isReused: fieldItem.isReused,
                        parent: entityHid,
                    },
                });
                dispatch({ type: 'SLOT_ASSIGN', slotId, fieldId: fieldItem.id, index: toIndex });

                if (fieldItem.isNew) {
                    dispatch({ type: 'EDIT_FIELD', id: fieldItem.id });
                }
                return;
            }
        }

        // Sub-slot-gap: reorder within sub-layout slots
        if (overId.includes(':slot-gap:')) {
            // sub:${fieldHid}:slot-gap:${slotId}:${index}
            const parts = overId.split(':');
            const fieldHid = parts[1];
            const slotId = parts[3];
            const toIndex = parseInt(parts[4], 10);

            if (activeData.type === 'sub-slot-field') {
                const fieldId = activeData.fieldId as string;
                const fromSlotId = activeData.slotId as string;
                const fromIndex = activeData.index as number;
                const fromFieldHid = activeData.fieldHid as string;

                if (fromFieldHid === fieldHid && fromSlotId === slotId) {
                    const adjustedIndex = toIndex > fromIndex ? toIndex - 1 : toIndex;
                    if (adjustedIndex !== fromIndex) {
                        dispatch({
                            type: 'SUB_SLOT_UNASSIGN',
                            fieldHid,
                            slotId,
                            fieldId,
                        });
                        dispatch({
                            type: 'SUB_SLOT_ASSIGN',
                            fieldHid,
                            slotId,
                            fieldId,
                            index: adjustedIndex,
                        });
                    }
                } else if (fromFieldHid === fieldHid) {
                    dispatch({ type: 'SUB_SLOT_UNASSIGN', fieldHid: fromFieldHid, slotId: fromSlotId, fieldId });
                    dispatch({ type: 'SUB_SLOT_ASSIGN', fieldHid, slotId, fieldId, index: toIndex });
                }
                return;
            }

            if (activeData.type === 'field') {
                const fieldItem = activeData.item as Omit<IFormDesignerFieldConfiguration, 'parent'>;
                if (!fieldItem) return;

                dispatch({
                    type: 'FIELD_SET',
                    field: {
                        id: fieldItem.id,
                        configuration: fieldItem.configuration,
                        isNew: fieldItem.isNew,
                        isReused: fieldItem.isReused,
                        parent: fieldHid,
                    },
                });
                dispatch({ type: 'SUB_SLOT_ASSIGN', fieldHid, slotId, fieldId: fieldItem.id, index: toIndex });

                if (fieldItem.isNew) {
                    dispatch({ type: 'EDIT_FIELD', id: fieldItem.id });
                }
                return;
            }
        }

        // Field from sidebar dropped on a sub-slot (document/block sub-layout)
        if (activeData.type === 'field' && overId.includes(':slot:') && !overId.includes(':slot-gap:')) {
            // sub:${fieldHid}:slot:${slotId}
            const parts = overId.split(':');
            const fieldHid = parts[1];
            const slotId = parts[3];
            const fieldItem = activeData.item as Omit<IFormDesignerFieldConfiguration, 'parent'>;
            if (!fieldItem) return;

            dispatch({
                type: 'FIELD_SET',
                field: {
                    id: fieldItem.id,
                    configuration: fieldItem.configuration,
                    isNew: fieldItem.isNew,
                    isReused: fieldItem.isReused,
                    parent: fieldHid,
                },
            });

            dispatch({
                type: 'SUB_SLOT_ASSIGN',
                fieldHid,
                slotId,
                fieldId: fieldItem.id,
            });

            if (fieldItem.isNew) {
                dispatch({ type: 'EDIT_FIELD', id: fieldItem.id });
            }
            return;
        }

        // Field from sidebar dropped on a slot
        if (activeData.type === 'field' && overId.startsWith('slot:')) {
            const slotId = overId.replace('slot:', '');
            const fieldItem = activeData.item as Omit<IFormDesignerFieldConfiguration, 'parent'>;
            if (!fieldItem) return;

            // Add field to elements if new
            const entityHid = formConfiguration.entity?._hid?.toString() ?? '';
            dispatch({
                type: 'FIELD_SET',
                field: {
                    id: fieldItem.id,
                    configuration: fieldItem.configuration,
                    isNew: fieldItem.isNew,
                    isReused: fieldItem.isReused,
                    parent: entityHid,
                },
            });

            // Assign to slot (appended at end)
            dispatch({
                type: 'SLOT_ASSIGN',
                slotId,
                fieldId: fieldItem.id,
            });

            // Open field edit for new fields
            if (fieldItem.isNew) {
                dispatch({ type: 'EDIT_FIELD', id: fieldItem.id });
            }
            return;
        }

        // Slot-field dragged onto another slot (move between slots or reorder within)
        if (activeData.type === 'slot-field' && overId.startsWith('slot:')) {
            const fromSlotId = activeData.slotId as string;
            const fieldId = activeData.fieldId as string;
            const toSlotId = overId.replace('slot:', '');

            if (fromSlotId === toSlotId) {
                // Reorder within the same slot — no-op on simple drop (handled by sortable if needed)
                return;
            }

            dispatch({
                type: 'SLOT_MOVE_FIELD',
                fieldId,
                fromSlotId,
                toSlotId,
            });
            return;
        }

        // Sub-slot-field dragged onto a sub-slot (move within sub-layout)
        if (activeData.type === 'sub-slot-field' && overId.includes(':slot:') && !overId.includes(':slot-gap:')) {
            const parts = overId.split(':');
            const toFieldHid = parts[1];
            const toSlotId = parts[3];
            const fromFieldHid = activeData.fieldHid as string;
            const fromSlotId = activeData.slotId as string;
            const fieldId = activeData.fieldId as string;

            if (fromFieldHid === toFieldHid && fromSlotId !== toSlotId) {
                dispatch({
                    type: 'SUB_SLOT_UNASSIGN',
                    fieldHid: fromFieldHid,
                    slotId: fromSlotId,
                    fieldId,
                });
                dispatch({
                    type: 'SUB_SLOT_ASSIGN',
                    fieldHid: toFieldHid,
                    slotId: toSlotId,
                    fieldId,
                });
            }
            return;
        }

        // Layout palette element → gap indicator
        if (overData.type === 'gap') {
            const regionPath = overData.regionPath as ElementPath;
            const toIndex = overData.index as number;

            if (activeData.type === 'palette') {
                const elementType = activeData.elementType as Layout2ElementType;
                const element = createDefaultElement(elementType, {
                    regionLayout: activeData.regionLayout as 'stack' | 'grid' | undefined,
                });
                dispatch({ type: 'ELEMENT_ADD', parentPath: regionPath, element, index: toIndex });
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

        // Layout palette → region (fallback: append)
        if (activeData.type === 'palette' && overData.type === 'region') {
            const elementType = activeData.elementType as Layout2ElementType;
            const element = createDefaultElement(elementType, {
                regionLayout: activeData.regionLayout as 'stack' | 'grid' | undefined,
            });
            dispatch({ type: 'ELEMENT_ADD', parentPath: overData.path as ElementPath, element });
            return;
        }

        // Move canvas element to region (fallback: append)
        if (activeData.type === 'canvas-element' && overData.type === 'region') {
            dispatch({
                type: 'ELEMENT_MOVE',
                fromPath: activeData.path as ElementPath,
                toParentPath: overData.path as ElementPath,
                toIndex: 999,
            });
            return;
        }
    }, [dispatch, formConfiguration]);

    return (
        <Section>
            <SectionHeader
                title={formConfiguration.label}
                subtitle={formConfiguration.description}
                actionsLeft={
                    <IconButton onClick={() => setFormSettingsOpen(true)} size="small">
                        <EditIcon />
                    </IconButton>
                }
                actions={
                    <Button onClick={save}><T>Save</T></Button>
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
                        id="formDesigner2Settings"
                        open={true}
                        sidebar={
                            <Box onMouseDown={e => e.stopPropagation()}>
                                <FormDesigner2RightSidebar />
                            </Box>
                        }
                    >
                        <Box sx={{ display: 'flex', height: '100%' }}>
                            {/* Left sidebar: fields + layout palette */}
                            <Box
                                sx={{
                                    width: 260,
                                    minWidth: 260,
                                    borderRight: 1,
                                    borderColor: 'divider',
                                    overflow: 'auto',
                                    bgcolor: 'background.paper',
                                }}
                                onMouseDown={e => e.stopPropagation()}
                            >
                                <FormDesigner2LeftSidebar onOpenLayoutChooser={() => setLayoutChooserOpen(true)} />
                            </Box>
                            {/* Center: canvas + bottom bar */}
                            <Box ref={canvasRef} sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minWidth: 0 }}>
                                {/* Layout type chip */}
                                <Box sx={{
                                    display: 'flex',
                                    justifyContent: 'flex-end',
                                    px: 1,
                                    py: 0.5,
                                }}>
                                    <Chip
                                        icon={<ViewQuiltIcon />}
                                        label={isTemplateMode ? (templateLayoutLabel || 'Template') : 'Custom Layout'}
                                        size="small"
                                        color={isTemplateMode ? 'primary' : 'default'}
                                        variant="outlined"
                                        onClick={() => setLayoutChooserOpen(true)}
                                        sx={{ cursor: 'pointer' }}
                                    />
                                </Box>
                                <FormProvider
                                    name="formDesigner2Preview"
                                    _hid="formDesigner2Preview"
                                    layouts2={[]}
                                    schema={{}}
                                    values={{ _hid: '' }}
                                    user={user}
                                >
                                    <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                                        <FormDesigner2Canvas />
                                    </Box>
                                </FormProvider>
                                {!isTemplateMode && <LayoutDesigner2BottomBar />}
                            </Box>
                        </Box>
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
                                            ? ELEMENT_TYPE_LABELS[activeDragData.elementType as Layout2ElementType]
                                            : activeDragData.type === 'field'
                                                ? (activeDragData.item as any)?.configuration?.label ?? 'Field'
                                                : activeDragData.type === 'slot-field'
                                                    ? activeDragData.fieldId ?? 'Field'
                                                    : activeDragData.elementKey
                                                        ? ELEMENT_TYPE_LABELS[activeDragData.elementKey as Layout2ElementType]
                                                        : 'Element'
                                    }
                                    size="small"
                                    color={activeDragData.type === 'field' || activeDragData.type === 'slot-field' ? 'secondary' : 'primary'}
                                />
                            </Box>
                        )}
                    </DragOverlay>
                </DndContext>
            </SectionContent>

            {/* Form settings dialog */}
            <Dialog open={formSettingsOpen} onClose={() => setFormSettingsOpen(false)} sx={{
                '& .MuiDialogContent-root': { minWidth: 400 },
            }}>
                <DialogTitle><T>Form Settings</T></DialogTitle>
                <DialogContent>
                    <FormDesigner2SidebarFormEdit actionRef={formSettingsActionRef} onSaved={() => setFormSettingsOpen(false)} />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setFormSettingsOpen(false)}><T>Close</T></Button>
                    <Button onClick={() => formSettingsActionRef.current?.saved()}><T>Save</T></Button>
                </DialogActions>
            </Dialog>

            {/* Save dialog */}
            <Dialog open={saveState.status !== 'idle'} sx={{ '& .MuiDialogContent-root': { minWidth: 400 } }}>
                <DialogTitle><T>Saving Form</T></DialogTitle>
                <DialogContent>
                    {saveState.message}
                    {saveState.errors.length > 0 && (
                        <Alert severity="error" sx={{ mt: 2 }}>
                            {saveState.errors.map((err, i) => <div key={i}>{err}</div>)}
                        </Alert>
                    )}
                </DialogContent>
                {(saveState.status === 'success' || saveState.status === 'error') && (
                    <DialogActions>
                        <Button onClick={resetSave}><T>Continue Editing</T></Button>
                    </DialogActions>
                )}
            </Dialog>

            {/* Layout chooser modal */}
            <LayoutChooserModal
                open={layoutChooserOpen}
                onClose={() => setLayoutChooserOpen(false)}
                currentTemplateHid={templateLayoutHid}
            />
        </Section>
    );
}

// ── Layout Chooser Modal ─────────────────────────────────────────────

function LayoutChooserModal({ open, onClose, currentTemplateHid }: {
    open: boolean;
    onClose: () => void;
    currentTemplateHid?: string;
}) {
    const dispatch = useFormDesigner2Dispatch();
    const { data: layouts } = useConfiguration<ILayout2[]>('/layouts2');
    const templates = (layouts ?? []).filter(l => l.template);

    const handleSelectTemplate = (template: ILayout2) => {
        dispatch({
            type: 'SET_LAYOUT_TEMPLATE',
            templateLayoutHid: template._hid.toString(),
            root: template.root,
            label: template.label,
        });
        onClose();
    };

    const handleSelectCustom = () => {
        dispatch({ type: 'CLEAR_LAYOUT_TEMPLATE' });
        onClose();
    };

    return (
        <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
            <DialogTitle><T>Configure your Layout</T></DialogTitle>
            <DialogContent>
                <Box sx={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
                    gap: 2,
                    pt: 1,
                }}>
                    {templates.map(template => (
                        <Card
                            key={template._hid.toString()}
                            variant="outlined"
                            sx={{
                                cursor: 'pointer',
                                borderColor: currentTemplateHid === template._hid.toString() ? 'primary.main' : 'divider',
                                borderWidth: currentTemplateHid === template._hid.toString() ? 2 : 1,
                                '&:hover': { borderColor: 'primary.main', boxShadow: 2 },
                                transition: 'all 0.15s ease',
                            }}
                        >
                            <CardActionArea onClick={() => handleSelectTemplate(template)}>
                                <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                                    <Box sx={{ p: 1, border: '1px solid', borderColor: 'divider', borderRadius: 1, bgcolor: 'background.default', mb: 1.5 }}>
                                        <MiniRegion region={template.root} />
                                    </Box>
                                    <Typography variant="subtitle2" noWrap>
                                        {template.label}
                                    </Typography>
                                </CardContent>
                            </CardActionArea>
                        </Card>
                    ))}

                    {/* Custom layout option */}
                    <Card
                        variant="outlined"
                        sx={{
                            cursor: 'pointer',
                            borderColor: !currentTemplateHid ? 'primary.main' : 'divider',
                            borderWidth: !currentTemplateHid ? 2 : 1,
                            '&:hover': { borderColor: 'primary.main', boxShadow: 2 },
                            transition: 'all 0.15s ease',
                        }}
                    >
                        <CardActionArea onClick={handleSelectCustom}>
                            <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                                <Box sx={{
                                    p: 1,
                                    border: '1px solid',
                                    borderColor: 'divider',
                                    borderRadius: 1,
                                    bgcolor: 'background.default',
                                    mb: 1.5,
                                    minHeight: 40,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                }}>
                                    <Typography variant="caption" sx={{ color: 'text.disabled' }}>
                                        <T>use Form Designer</T>
                                    </Typography>
                                </Box>
                                <Typography variant="subtitle2" noWrap>
                                    <T>Custom Layout</T>
                                </Typography>
                            </CardContent>
                        </CardActionArea>
                    </Card>
                </Box>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}><T>Cancel</T></Button>
            </DialogActions>
        </Dialog>
    );
}
