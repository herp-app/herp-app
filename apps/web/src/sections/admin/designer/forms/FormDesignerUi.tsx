import type { IFormDesignerFieldConfiguration } from './FormDesignerContext';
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
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Alert, styled } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import ViewQuiltIcon from '@mui/icons-material/ViewQuilt';
import Section from '../../../../ui/section/Section';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SectionContent from '../../../../ui/section/SectionContent';
import SidebarRight from '../../../../ui/SidebarRight';
import T from '../../../../components/translation/Translation';
import { FormProvider } from '../../../../components/forms/formContext/FormContext';
import { useUserState } from '../../../../components/user/UserContext';
import {
    useLayoutDesignerKeyboardShortcuts,
    createDefaultElement,
    ELEMENT_TYPE_LABELS,
    type ElementPath,
    type LayoutElementType,
} from '../layouts/LayoutDesignerContext';
import { useFormDesignerState, useFormDesignerDispatch } from './FormDesignerContext';
import FormDesignerCanvas from './FormDesignerCanvas';
import FormDesignerLeftSidebar from './FormDesignerLeftSidebar';
import FormDesignerRightSidebar from './FormDesignerRightSidebar';
import FormDesignerSidebarFormEdit from './FormDesignerSidebarFormEdit';
import useFormDesignerSave from './useFormDesignerSave';
import LayoutChooserModal from './LayoutChooserModal';

const WrapperBox = styled(Box)(({theme}) => ({
    margin: theme.spacing(-2),
    height: `calc(100% + ${theme.spacing(4)})`,
}));


export default function FormDesignerUi({ onSaveComplete }: {
    onSaveComplete: () => void;
}) {
    const { formConfiguration, templateLayoutHid, templateLayoutLabel } = useFormDesignerState();
    const dispatch = useFormDesignerDispatch();
    const { user } = useUserState();
    const [activeDragData, setActiveDragData] = useState<Record<string, unknown> | null>(null);
    const canvasRef = useRef<HTMLDivElement>(null);
    const formSettingsActionRef = useRef<FormActionRef>(null);
    const [formSettingsOpen, setFormSettingsOpen] = useState(false);
    const [layoutChooserOpen, setLayoutChooserOpen] = useState(false);
    const isTemplateMode = !!templateLayoutHid;

    // Keyboard shortcuts (undo/redo)
    useLayoutDesignerKeyboardShortcuts();

    // Save
    const { save, saveState, resetSave } = useFormDesignerSave(onSaveComplete);

    // DnD sensors
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(KeyboardSensor),
    );

    // Collision detection: merged from layout + field-aware slot detection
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

        // Layout element drags: same logic as LayoutDesigner
        // Also match sub-layout prefixed IDs (sub:X:drop:..., sub:X:gap:...)
        const isLayoutDropId = (id: string) => id.startsWith('drop:') || /^sub:[^:]+:drop:/.test(id);
        const isLayoutGapId = (id: string) => id.startsWith('gap:') || /^sub:[^:]+:gap:/.test(id);

        const isInRect = (r: { left: number; top: number; width: number; height: number }) =>
            pointer.x >= r.left && pointer.x <= r.left + r.width &&
            pointer.y >= r.top && pointer.y <= r.top + r.height;

        const containers = args.droppableContainers.filter(c => {
            const id = String(c.id);
            return isLayoutDropId(id) || isLayoutGapId(id);
        });

        let innermostRegion: { id: string | number; data: any; area: number } | null = null;
        for (const container of containers) {
            const id = String(container.id);
            if (!isLayoutDropId(id)) continue;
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
            if (!isLayoutGapId(id)) continue;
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
        const activeId = String(active.id);
        const overId = String(over.id);
        const overData = (over.data.current ?? {}) as Record<string, unknown>;

        // Helper: parse sub-layout prefix from DnD ID
        const parseSubPrefix = (id: string) => {
            const m = id.match(/^sub:([^:]+):(.+)$/);
            return m ? { fieldHid: m[1], innerId: m[2] } : { fieldHid: undefined, innerId: id };
        };

        // Drop on delete zone
        if (overId === 'delete-zone') {
            if (activeData.type === 'canvas-element') {
                const { fieldHid } = parseSubPrefix(activeId);
                if (fieldHid) {
                    dispatch({ type: 'SUB_LAYOUT_UPDATE', fieldHid, action: { type: 'ELEMENT_REMOVE', path: activeData.path as ElementPath } });
                } else {
                    dispatch({ type: 'ELEMENT_REMOVE', path: activeData.path as ElementPath });
                }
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
                // Also delete the field element (it's no longer assigned anywhere)
                dispatch({
                    type: 'FIELD_DELETE',
                    id: activeData.fieldId as string,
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
            const { fieldHid: overFieldHid } = parseSubPrefix(overId);
            const regionPath = overData.regionPath as ElementPath;
            const toIndex = overData.index as number;

            if (activeData.type === 'palette') {
                const elementType = activeData.elementType as LayoutElementType;
                const element = createDefaultElement(elementType, {
                    regionLayout: activeData.regionLayout as 'stack' | 'grid' | undefined,
                });
                if (overFieldHid) {
                    dispatch({ type: 'SUB_LAYOUT_UPDATE', fieldHid: overFieldHid, action: { type: 'ELEMENT_ADD', parentPath: regionPath, element, index: toIndex } });
                } else {
                    dispatch({ type: 'ELEMENT_ADD', parentPath: regionPath, element, index: toIndex });
                }
            } else if (activeData.type === 'canvas-element') {
                const { fieldHid: activeFieldHid } = parseSubPrefix(activeId);
                // Only allow moves within same context
                if (activeFieldHid === overFieldHid) {
                    if (overFieldHid) {
                        dispatch({ type: 'SUB_LAYOUT_UPDATE', fieldHid: overFieldHid, action: { type: 'ELEMENT_MOVE', fromPath: activeData.path as ElementPath, toParentPath: regionPath, toIndex } });
                    } else {
                        dispatch({ type: 'ELEMENT_MOVE', fromPath: activeData.path as ElementPath, toParentPath: regionPath, toIndex });
                    }
                }
            }
            return;
        }

        // Layout palette → region (fallback: append)
        if (activeData.type === 'palette' && overData.type === 'region') {
            const { fieldHid: overFieldHid } = parseSubPrefix(overId);
            const elementType = activeData.elementType as LayoutElementType;
            const element = createDefaultElement(elementType, {
                regionLayout: activeData.regionLayout as 'stack' | 'grid' | undefined,
            });
            if (overFieldHid) {
                dispatch({ type: 'SUB_LAYOUT_UPDATE', fieldHid: overFieldHid, action: { type: 'ELEMENT_ADD', parentPath: overData.path as ElementPath, element } });
            } else {
                dispatch({ type: 'ELEMENT_ADD', parentPath: overData.path as ElementPath, element });
            }
            return;
        }

        // Move canvas element to region (fallback: append)
        if (activeData.type === 'canvas-element' && overData.type === 'region') {
            const { fieldHid: overFieldHid } = parseSubPrefix(overId);
            const { fieldHid: activeFieldHid } = parseSubPrefix(activeId);
            // Only allow moves within same context
            if (activeFieldHid === overFieldHid) {
                if (overFieldHid) {
                    dispatch({ type: 'SUB_LAYOUT_UPDATE', fieldHid: overFieldHid, action: { type: 'ELEMENT_MOVE', fromPath: activeData.path as ElementPath, toParentPath: overData.path as ElementPath, toIndex: 999 } });
                } else {
                    dispatch({ type: 'ELEMENT_MOVE', fromPath: activeData.path as ElementPath, toParentPath: overData.path as ElementPath, toIndex: 999 });
                }
            }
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
                        id="formDesignerSettings"
                        open={true}
                        sidebar={
                            <Box onMouseDown={e => e.stopPropagation()}>
                                <FormDesignerRightSidebar />
                            </Box>
                        }
                    >
                        <WrapperBox>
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
                                    <FormDesignerLeftSidebar onOpenLayoutChooser={() => setLayoutChooserOpen(true)} />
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
                                        name="formDesignerPreview"
                                        _hid="formDesignerPreview"
                                        layouts={[]}
                                        schema={{}}
                                        values={{ _hid: '' }}
                                        user={user}
                                    >
                                        <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                                            <FormDesignerCanvas />
                                        </Box>
                                    </FormProvider>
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
                                            : activeDragData.type === 'field'
                                                ? (activeDragData.item as any)?.configuration?.label ?? 'Field'
                                                : activeDragData.type === 'slot-field'
                                                    ? activeDragData.fieldId ?? 'Field'
                                                    : activeDragData.elementKey
                                                        ? ELEMENT_TYPE_LABELS[activeDragData.elementKey as LayoutElementType]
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
                    <FormDesignerSidebarFormEdit actionRef={formSettingsActionRef} onSaved={() => setFormSettingsOpen(false)} />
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
                onSelectTemplate={(template) => {
                    dispatch({
                        type: 'SET_LAYOUT_TEMPLATE',
                        templateLayoutHid: template._hid.toString(),
                        root: template.root,
                        label: template.label,
                    });
                }}
                onSelectCustom={() => {
                    dispatch({ type: 'CLEAR_LAYOUT_TEMPLATE' });
                }}
            />
        </Section>
    );
}
