import type { ReactNode } from 'react';
import { DndContext, DragOverlay } from '@dnd-kit/core';
import { Box, Chip, styled } from '@mui/material';
import { ELEMENT_TYPE_LABELS, type LayoutElementType, useLayoutDesignerKeyboardShortcuts } from '../layouts/LayoutDesignerContext';
import SidebarRight from '../../../../ui/SidebarRight';
import { useElementPlacerState, useElementPlacerDispatch, type IPlacedElement, type ElementPlacerAction } from './ElementPlacerContext';
import ElementPlacerCanvas, { ElementPreviewContext, type ElementPreviewRenderer } from './ElementPlacerCanvas';
import { useElementPlacerDnd, type ElementPlacerDndConfig } from './useElementPlacerDnd';

const WrapperBox = styled(Box)(({ theme }) => ({
    margin: theme.spacing(-2),
    height: `calc(100% + ${theme.spacing(4)})`,
}));

export interface ElementPlacerUiProps<T extends IPlacedElement = IPlacedElement> {
    /** Render the left sidebar content (element palette + layout palette) */
    renderLeftSidebar: () => ReactNode;
    /** Render the right sidebar content (element editor + layout element settings) */
    renderRightSidebar: () => ReactNode;
    /** Render the element preview inside a slot */
    renderElementPreview: ElementPreviewRenderer<T>;
    /** DnD configuration for element drops */
    dndConfig?: ElementPlacerDndConfig<T>;
    /** Label for the drag overlay when dragging an element */
    getDragLabel?: (dragData: Record<string, unknown>) => string;
    /** Label for empty slots */
    emptySlotLabel?: string;
    /** Optional header content (above the canvas) */
    header?: ReactNode;
}

export default function ElementPlacerUi<T extends IPlacedElement>({
    renderLeftSidebar,
    renderRightSidebar,
    renderElementPreview,
    dndConfig,
    getDragLabel,
    emptySlotLabel,
    header,
}: ElementPlacerUiProps<T>) {
    const dispatch = useElementPlacerDispatch();

    // Keyboard shortcuts (undo/redo)
    useLayoutDesignerKeyboardShortcuts();

    // DnD
    const {
        sensors,
        collisionDetection,
        activeDragData,
        setActiveDragData,
        canvasRef,
        handleDragStart,
        handleDragEnd,
    } = useElementPlacerDnd(dispatch as (action: ElementPlacerAction<T>) => void, dndConfig);

    const defaultGetDragLabel = (data: Record<string, unknown>) => {
        if (data.type === 'palette') return ELEMENT_TYPE_LABELS[data.elementType as LayoutElementType] ?? 'Element';
        if (data.type === 'element') return (data as any).label ?? 'Element';
        if (data.type === 'slot-element') return (data as any).elementId ?? 'Element';
        if (data.elementKey) return ELEMENT_TYPE_LABELS[data.elementKey as LayoutElementType] ?? 'Element';
        return 'Element';
    };

    const labelFn = getDragLabel ?? defaultGetDragLabel;

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={collisionDetection}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={() => setActiveDragData(null)}
        >
            <SidebarRight
                id="elementPlacerSettings"
                open={true}
                sidebar={
                    <Box onMouseDown={e => e.stopPropagation()}>
                        {renderRightSidebar()}
                    </Box>
                }
            >
                <WrapperBox>
                    <Box sx={{ display: 'flex', height: '100%' }}>
                        {/* Left sidebar */}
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
                            {renderLeftSidebar()}
                        </Box>
                        {/* Center: canvas */}
                        <Box ref={canvasRef} sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minWidth: 0 }}>
                            {header}
                            <ElementPreviewContext.Provider value={renderElementPreview as ElementPreviewRenderer}>
                                <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                                    <ElementPlacerCanvas emptyLabel={emptySlotLabel} />
                                </Box>
                            </ElementPreviewContext.Provider>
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
                            label={labelFn(activeDragData)}
                            size="small"
                            color={
                                activeDragData.type === 'element' || activeDragData.type === 'slot-element'
                                    ? 'secondary'
                                    : 'primary'
                            }
                        />
                    </Box>
                )}
            </DragOverlay>
        </DndContext>
    );
}
