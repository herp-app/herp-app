import type { ILayoutRegion, ILayoutElement, ILayoutTabsData, LayoutGridSpan } from 'herp-types';
import React, { createContext, useCallback, useContext, useRef } from 'react';
import { Box, Tooltip, Typography } from '@mui/material';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { getGap, gridTemplateColumnsOf } from '../../../../components/layout/LayoutUtils';
import ViewColumnIcon from '@mui/icons-material/ViewColumn';
import TableRowsIcon from '@mui/icons-material/TableRows';
import TabIcon from '@mui/icons-material/Tab';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import CropFreeIcon from '@mui/icons-material/CropFree';
import WebAssetIcon from '@mui/icons-material/WebAsset';
import VerticalAlignTopIcon from '@mui/icons-material/VerticalAlignTop';
import TitleIcon from '@mui/icons-material/Title';
import CheckBoxOutlineBlankIcon from '@mui/icons-material/CheckBoxOutlineBlank';
import {
    useLayoutDesignerState,
    useLayoutDesignerDispatch,
    getElementKey,
    getElementData,
    ELEMENT_TYPE_LABELS,
    type ElementPath,
} from './LayoutDesignerContext';
import { LayoutFieldsetRaw } from '../../../../components/layout/components/LayoutFieldset';
import { LayoutWrapperRaw } from '../../../../components/layout/LayoutWrapper';
import { useSelectionOptional } from '../_shared/SelectionContext';
import { TranslationProvider } from '../../../../components/translation/Translation';
import { useElementPlacerStateOptional } from '../_shared/layout/ElementPlacer';
import { LayoutTabsRaw } from '../../../../components/layout/components/LayoutTabs';
import LayoutFixToTop from '../../../../components/layout/components/LayoutFixToTop';
import _ from 'lodash';

/**
 * @file The canvas of the layout designer: renders the layout tree with drop zones, drag handles
 * and selection. Grid regions use the same column shares as the live layout, and tabs show their
 * icons and open the default tab like the live layout does.
 */

// ── Slot Render Context (pluggable by consumers) ─────────────────────

/** When provided, slot elements delegate rendering to this callback */
export type CanvasSlotRenderer = (slotData: { id: string; [key: string]: any }, path: ElementPath) => React.ReactNode;
export const CanvasSlotContext = createContext<CanvasSlotRenderer | null>(null);

/** Prefix for all DnD IDs — used by sub-layouts to namespace their IDs */
export const CanvasIdPrefixContext = createContext<string>('');

// ── Icons for element types ───────────────────────────────────────────

const ELEMENT_ICONS: Record<string, React.ReactElement> = {
    slot: <CheckBoxOutlineBlankIcon fontSize="small" />,
    heading: <TitleIcon fontSize="small" />,
    region: <ViewColumnIcon fontSize="small" />,
    tabs: <TabIcon fontSize="small" />,
    collapse: <UnfoldLessIcon fontSize="small" />,
    fieldset: <CropFreeIcon fontSize="small" />,
    wrapper: <WebAssetIcon fontSize="small" />,
    fixToTop: <VerticalAlignTopIcon fontSize="small" />,
};

// ── Drop Indicator (blue line between elements) ──────────────────────

function DropIndicator({ regionPath, index, direction, position }: {
    regionPath: ElementPath;
    index: number;
    direction: 'horizontal' | 'vertical';
    position: 'before' | 'after';
}) {
    const prefix = useContext(CanvasIdPrefixContext);
    const { isOver, setNodeRef } = useDroppable({
        id: `${prefix}gap:${regionPath.join('.')}.elements:${index}`,
        data: { type: 'gap', regionPath, index },
    });

    const isHorizontal = direction === 'horizontal';

    return (
        <Box
            ref={setNodeRef}
            sx={{
                position: 'absolute',
                zIndex: 2,
                ...(isHorizontal
                    ? {
                        top: 0,
                        bottom: 0,
                        width: 12,
                        ...(position === 'before'
                            ? { left: -6 }
                            : { right: -6 }
                        ),
                    }
                    : {
                        left: 0,
                        right: 0,
                        height: 12,
                        ...(position === 'before'
                            ? { top: -6 }
                            : { bottom: -6 }
                        ),
                    }
                ),
                '&::after': isOver ? {
                    content: '""',
                    position: 'absolute',
                    ...(isHorizontal
                        ? { top: 0, bottom: 0, left: '50%', width: 3, transform: 'translateX(-50%)' }
                        : { left: 0, right: 0, top: '50%', height: 3, transform: 'translateY(-50%)' }
                    ),
                    bgcolor: 'primary.main',
                    borderRadius: 1,
                } : undefined,
            }}
        />
    );
}

/** Wraps an element with drop indicators on its edges */
function ElementWithIndicators({ children, regionPath, index, direction, isLast }: {
    children: React.ReactNode;
    regionPath: ElementPath;
    index: number;
    direction: 'horizontal' | 'vertical';
    isLast: boolean;
}) {
    return (
        <Box sx={{ position: 'relative' }}>
            <DropIndicator regionPath={regionPath} index={index} direction={direction} position="before" />
            {children}
            {isLast && (
                <DropIndicator regionPath={regionPath} index={index + 1} direction={direction} position="after" />
            )}
        </Box>
    );
}

// ── Grid Column Resize Handle ────────────────────────────────────────

function GridColumnResizeHandle({ regionPath, columns, dividerIdx }: {
    regionPath: ElementPath;
    columns: Array<{ span: LayoutGridSpan }>;
    dividerIdx: number;
}) {
    const dispatch = useLayoutDesignerDispatch();
    const handleRef = useRef<HTMLDivElement>(null);

    const totalSpan = columns.reduce((s, c) => s + c.span, 0);
    const leftSpan = columns[dividerIdx].span;
    const rightSpan = columns[dividerIdx + 1].span;
    const combinedSpan = leftSpan + rightSpan;

    const onMouseDown = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();

        const handle = handleRef.current;
        if (!handle) return;
        // Find the grid container (parent of the handle)
        const gridContainer = handle.parentElement;
        if (!gridContainer) return;

        const gridWidth = gridContainer.getBoundingClientRect().width;
        const pixelsPerUnit = gridWidth / totalSpan;
        const startX = e.clientX;

        const onMouseMove = (ev: MouseEvent) => {
            const dx = ev.clientX - startX;
            const deltaUnits = Math.round(dx / pixelsPerUnit);
            const newLeft = Math.max(1, Math.min(combinedSpan - 1, leftSpan + deltaUnits)) as LayoutGridSpan;
            const newRight = (combinedSpan - newLeft) as LayoutGridSpan;

            if (newLeft !== columns[dividerIdx].span) {
                const next = [...columns];
                next[dividerIdx] = { span: newLeft };
                next[dividerIdx + 1] = { span: newRight };
                dispatch({ type: 'REGION_UPDATE', path: regionPath, region: { columns: next } });
            }
        };

        const onMouseUp = () => {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
        };

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    }, [dispatch, regionPath, columns, dividerIdx, totalSpan, leftSpan, combinedSpan]);

    // Calculate left position: sum of spans before + the left column span
    const spansBefore = columns.slice(0, dividerIdx + 1).reduce((s, c) => s + c.span, 0);
    const leftPercent = (spansBefore / totalSpan) * 100;

    const stopPointer = useCallback((e: React.PointerEvent) => {
        e.stopPropagation();
    }, []);

    return (
        <Box
            ref={handleRef}
            onPointerDown={stopPointer}
            onMouseDown={onMouseDown}
            sx={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${leftPercent}%`,
                width: 12,
                transform: 'translateX(-50%)',
                cursor: 'col-resize',
                zIndex: 3,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                '&::after': {
                    content: '""',
                    width: 3,
                    height: '100%',
                    borderRadius: 1,
                    opacity: 0,
                    bgcolor: 'primary.main',
                    transition: 'opacity 0.15s',
                },
                '&:hover::after': {
                    opacity: 0.6,
                },
            }}
        />
    );
}

// ── Droppable Region ──────────────────────────────────────────────────

function DroppableRegion({ region, path }: {
    region: ILayoutRegion;
    path: ElementPath;
}) {
    const prefix = useContext(CanvasIdPrefixContext);
    const { isOver, setNodeRef } = useDroppable({
        id: `${prefix}drop:${path.join('.')}`,
        data: { type: 'region', path },
    });

    const isGrid = region.layout === 'grid';
    const gap = getGap(region.gap);
    const direction = isGrid ? 'horizontal' as const : 'vertical' as const;
    // `elements` is optional on ILayoutRegion — a fresh region created
    // without children leaves it undefined. Treat missing as empty.
    const elements = region.elements ?? [];
    const lastIdx = elements.length - 1;
    const isEmpty = elements.length === 0;

    return (
        <Box
            ref={setNodeRef}
            sx={{
                ...(isEmpty ? {
                    border: '1px dashed',
                    borderColor: isOver ? 'primary.main' : 'divider',
                    borderRadius: 1,
                    p: 1,
                    minHeight: 48,
                } : {
                    minHeight: 0,
                }),
                bgcolor: isOver ? 'action.hover' : 'transparent',
                transition: 'all 0.15s ease',
            }}
        >
            {isGrid && region.columns ? (
                <Box sx={{ position: 'relative' }}>
                    <Box sx={{
                        display: 'grid',
                        gridTemplateColumns: gridTemplateColumnsOf(region.columns),
                        gap,
                        alignItems: 'start',
                    }}>
                        {elements.map((element, idx) => (
                            <ElementWithIndicators
                                key={`${path.join('.')}.elements.${idx}`}
                                regionPath={path}
                                index={idx}
                                direction={direction}
                                isLast={idx === lastIdx}
                            >
                                <CanvasElement
                                    element={element}
                                    path={[...path, 'elements', idx]}
                                    index={idx}
                                />
                            </ElementWithIndicators>
                        ))}
                    </Box>
                    {/* Column resize handles between columns */}
                    {region.columns.length > 1 && region.columns.slice(0, -1).map((_, idx) => (
                        <GridColumnResizeHandle
                            key={`resize-${idx}`}
                            regionPath={path}
                            columns={region.columns!}
                            dividerIdx={idx}
                        />
                    ))}
                </Box>
            ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap }}>
                    {elements.map((element, idx) => (
                        <ElementWithIndicators
                            key={`${path.join('.')}.elements.${idx}`}
                            regionPath={path}
                            index={idx}
                            direction={direction}
                            isLast={idx === lastIdx}
                        >
                            <CanvasElement
                                element={element}
                                path={[...path, 'elements', idx]}
                                index={idx}
                            />
                        </ElementWithIndicators>
                    ))}
                </Box>
            )}

            {isEmpty && (
                <Box sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    minHeight: 40,
                    color: 'text.disabled',
                    fontSize: '0.75rem',
                }}>
                    Drop elements here
                </Box>
            )}
        </Box>
    );
}

// ── Draggable Element on Canvas ───────────────────────────────────────

function CanvasElement({ element, path, index }: {
    element: ILayoutElement;
    path: ElementPath;
    index: number;
}) {
    const key = getElementKey(element);
    const data = getElementData(element);
    const dispatch = useLayoutDesignerDispatch();
    const { selectedPath, advancedMode } = useLayoutDesignerState();
    const slotRenderer = useContext(CanvasSlotContext);
    const prefix = useContext(CanvasIdPrefixContext);
    const isSelected = selectedPath && _.isEqual(selectedPath, path);

    // Structural conditional-visibility affordance: flag a node that a
    // visibility group gates (member = node id) so it's clear it's conditional.
    const placer = useElementPlacerStateOptional();
    const isConditional = !!data?.id
        && !!placer?.state.visibilityGroups?.some((g) => g.members?.includes(data.id));

    const { attributes, listeners, setNodeRef: setDragRef, isDragging } = useDraggable({
        id: `${prefix}canvas:${path.join('.')}`,
        data: { type: 'canvas-element', path, elementKey: key },
    });

    // Container elements render their inner regions
    const renderInner = () => {
        switch (key) {
            case 'region':
                return (
                    <DroppableRegion
                        region={data}
                        path={[...path, key]}
                    />
                );
            case 'tabs':
                return (
                    <Box sx={{ mt: 0.5 }}>
                        <LayoutTabsRaw
                            label={`designer-tabs-${data.id}`}
                            defaultTab={data.props.defaultTab}
                            tabs={(data.props as ILayoutTabsData["props"]).tabs.map((tab, tabIdx) => ({
                                id: tab.id,
                                label: tab.label,
                                icon: tab.icon,
                                children: (
                                    <DroppableRegion
                                        region={tab.region}
                                        path={[...path, key, 'props', 'tabs', tabIdx, 'region']}
                                    />
                                ),
                            }))}
                        />
                    </Box>
                );
            case 'collapse':
                return (
                    <Box sx={{ mt: 0.5 }}>
                        <LayoutFieldsetRaw _hid="" label={data.props.title} collapsed={!data.props.defaultOpen}>
                            <DroppableRegion
                                region={data.props.region}
                                path={[...path, key, 'props', 'region']}
                            />
                        </LayoutFieldsetRaw>
                    </Box>
                );
            case 'fieldset':
                return (
                    <Box sx={{ mt: 0.5 }}>
                        <LayoutFieldsetRaw
                            _hid=""
                            label={data.props.label}
                            variant={data.props.variant}
                            labelVariant={data.props.labelVariant}
                            collapsible={data.props.collapsible}
                            defaultOpen={data.props.defaultOpen}
                            iconExpanded={data.props.iconExpanded}
                            iconCollapsed={data.props.iconCollapsed}
                            hideToggleIcon={data.props.hideToggleIcon}
                        >
                            <DroppableRegion
                                region={data.props.region}
                                path={[...path, key, 'props', 'region']}
                            />
                        </LayoutFieldsetRaw>
                    </Box>
                );
            case 'wrapper':
                return (
                    <Box sx={{ mt: 0.5 }}>
                        <LayoutWrapperRaw variant={data.props.variant}>
                            <DroppableRegion
                                region={data.props.region}
                                path={[...path, key, 'props', 'region']}
                            />
                        </LayoutWrapperRaw>
                    </Box>
                );
            case 'fixToTop':
                return (
                    <Box sx={{ mt: 0.5 }}>
                        <LayoutFixToTop enable={true}>
                            <DroppableRegion
                                region={data.props.region}
                                path={[...path, key, 'props', 'region']}
                            />
                        </LayoutFixToTop>
                    </Box>
                );
            case 'heading':
                return (
                    <Typography variant={`h${Math.min(data.props.level, 6)}` as any} sx={{ mt: 0.5 }}>
                        {data.props.text}
                    </Typography>
                );
            case 'slot':
                if (slotRenderer) {
                    return slotRenderer(data, path);
                }
                return (
                    <Typography variant="body2" sx={{ color: 'text.secondary', fontStyle: 'italic' }}>
                        {data.id}
                    </Typography>
                );
            default:
                return null;
        }
    };

    return (
        <Box
            ref={setDragRef}
            {...listeners}
            {...attributes}
            className="canvas-element"
            onClick={(e) => { e.stopPropagation(); dispatch({ type: 'SELECT', path }); }}
            sx={{
                border: '1px solid',
                borderColor: isSelected ? 'primary.main' : advancedMode ? 'divider' : 'transparent',
                borderRadius: 1,
                bgcolor: isDragging ? 'action.disabledBackground' : 'background.paper',
                opacity: isDragging ? 0.4 : 1,
                p: advancedMode ? 1 : 0.5,
                cursor: 'grab',
                '&:hover:not(:has(.canvas-element:hover))': {
                    borderColor: isSelected ? 'primary.main' : 'grey.400',
                    bgcolor: 'action.hover',
                },
                transition: 'all 0.15s ease',
            }}
        >
            {advancedMode && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    {key === 'region'
                        ? (data.layout === 'grid' ? <ViewColumnIcon fontSize="small" /> : <TableRowsIcon fontSize="small" />)
                        : ELEMENT_ICONS[key]
                    }
                    <Typography variant="caption" sx={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                        {ELEMENT_TYPE_LABELS[key]}
                    </Typography>
                    {key === 'region' && (
                        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            {data.id} ({data.layout}{data.layout === 'grid' && data.columns ? ` ${data.columns.map((c: any) => c.span).join('-')}` : ''})
                        </Typography>
                    )}
                    {isConditional && (
                        <Tooltip title="Conditional visibility" placement="top" arrow>
                            <VisibilityOutlinedIcon sx={{ fontSize: 13, color: 'warning.main', ml: 'auto' }} />
                        </Tooltip>
                    )}
                </Box>
            )}
            {renderInner()}
        </Box>
    );
}

// ── Main Canvas Export ────────────────────────────────────────────────

export default function LayoutDesignerCanvas() {
    const { root, selectedPath } = useLayoutDesignerState();
    const dispatch = useLayoutDesignerDispatch();
    // Optional — `LayoutDesigner` is also used standalone (no
    // SelectionProvider). When mounted inside Form/Display designer it
    // clears the field selection on canvas click-away too, so a click
    // on empty canvas actually deselects everything (previously only
    // the layout-element selection was cleared; the FieldEdit sidebar
    // stayed open).
    const selectionCtx = useSelectionOptional();

    const handleCanvasClickAway = useCallback(() => {
        dispatch({ type: 'DESELECT' });
        selectionCtx?.setSelection({});
    }, [dispatch, selectionCtx]);

    // Reporting off for the whole canvas: fieldset / tab / badge labels are
    // authored right here, so every keystroke would otherwise be reported as an
    // untranslated string. Translations still apply for the preview.
    return (
        <TranslationProvider enabled={false}>
        <Box
            onClick={handleCanvasClickAway}
            sx={{ p: 2, height: '100%', overflow: 'auto' }}
        >
            <Box
                onClick={(e) => { e.stopPropagation(); dispatch({ type: 'SELECT', path: ['root'] }); }}
                sx={{
                    border: '2px solid',
                    borderColor: selectedPath?.length === 1 && selectedPath[0] === 'root' ? 'primary.main' : 'divider',
                    borderRadius: 2,
                    p: 2,
                    bgcolor: 'background.default',
                    minHeight: 200,
                    cursor: 'pointer',
                }}
            >
                <Typography variant="subtitle2" sx={{ mb: 1, color: 'text.secondary' }}>
                    Root ({root.layout}{root.gap ? `, gap: ${root.gap}` : ''})
                </Typography>
                <DroppableRegion
                    region={root}
                    path={['root']}
                />
            </Box>
        </Box>
        </TranslationProvider>
    );
}
