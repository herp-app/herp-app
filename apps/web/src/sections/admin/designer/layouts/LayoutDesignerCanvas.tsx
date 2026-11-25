import type { ILayoutRegion, ILayoutElement, ILayoutPageAreaData, ILayoutTabsData, LayoutGridSpan } from 'herp-types';
import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
import ViewSidebarIcon from '@mui/icons-material/ViewSidebar';
import {
    useLayoutDesignerState,
    useLayoutDesignerDispatch,
    getElementKey,
    getElementData,
    isPageAreaElement,
    ELEMENT_TYPE_LABELS,
    PAGE_AREA_LABELS,
    type ElementPath,
} from './LayoutDesignerContext';
import { LayoutFieldsetRaw } from '../../../../components/layout/components/LayoutFieldset';
import { LayoutWrapperRaw } from '../../../../components/layout/LayoutWrapper';
import { useSelectionOptional } from '../_shared/SelectionContext';
import T, { TranslationProvider, useT } from '../../../../components/translation/Translation';
import { useElementPlacerStateOptional } from '../_shared/layout/ElementPlacer';
import { LayoutTabsRaw } from '../../../../components/layout/components/LayoutTabs';
import LayoutFixToTop from '../../../../components/layout/components/LayoutFixToTop';
import {
    PageAreaTargetProvider,
    usePageAreaTargets,
    type PageAreaTargets,
} from '../../../../ui/section/PageAreaTargetContext';
import _ from 'lodash';
import CanvasSidebarRail from './CanvasSidebarRail';
import styles from './LayoutDesignerCanvas.module.css';

/**
 * @file Canvas of the layout designer: the layout tree as droppable regions and draggable
 * elements (regions, tabs, fieldsets, wrappers, fixToTop, page areas, headings, slots — slots
 * render through the consumer's slot renderer), with the layout's sidebar rail as a column right
 * of the root (`CanvasSidebarRail`). Page areas have two views, switched by the session-only
 * preview toggle: view A shows them inline where they sit in the tree; view B leaves a
 * placeholder in place and portals their frame into a page preview (header media and meta line
 * at the top). Drop zones, drag handles and selection on every element; grid regions use the same
 * column shares as the live layout, and tabs show their icons and open the default tab like the
 * live layout does.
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
    pageArea: <ViewSidebarIcon fontSize="small" />,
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
        // minWidth 0: a grid cell may get narrower than its content (a long slot name is cut).
        <Box sx={{ position: 'relative', minWidth: 0 }}>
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

// ── Page Area ─────────────────────────────────────────────────────────

/** Whether an element path points at a direct child of the root (`['root','elements',i]`). */
function isRootChildPath(path: ElementPath): boolean {
    return path.length === 3 && path[0] === 'root' && path[1] === 'elements';
}

/**
 * A page area on the canvas: a dashed frame with its caption around its droppable region. In
 * view A (no targets) the frame sits inline; in view B a root page area leaves a placeholder in
 * place and portals the frame into its page-preview target — still a React child of the canvas,
 * so selection, drag and drop work as inline. Runtime layouts inside never see the canvas targets.
 */
function CanvasPageArea({ data, path }: { data: ILayoutPageAreaData; path: ElementPath }) {
    const targets = usePageAreaTargets();
    const t = useT();
    const { area, label, region } = data.props;
    const caption = `${t('Page area')} · ${t(label || PAGE_AREA_LABELS[area] || area)}`;
    const frame = (
        <div className={styles.pageArea} data-page-area={area}>
            <div className={styles.pageAreaCaption}>{caption}</div>
            <PageAreaTargetProvider value={null}>
                <DroppableRegion region={region} path={[...path, 'pageArea', 'props', 'region']} />
            </PageAreaTargetProvider>
        </div>
    );
    const target = isRootChildPath(path) && targets ? targets[area] : undefined;
    if (target === undefined) return frame;
    return (
        <>
            <div className={styles.pageAreaPlaceholder}>{caption}</div>
            {target && createPortal(frame, target)}
        </>
    );
}

/** View B of the canvas: a page preview with the targets of the root page areas (header media
 *  beside a title placeholder and the meta line). */
function CanvasPageFrame({ children, onTargets }: {
    children: React.ReactNode;
    onTargets: {
        setMedia: (el: HTMLDivElement | null) => void;
        setMeta: (el: HTMLDivElement | null) => void;
    };
}) {
    return (
        <div className={styles.pageFrame}>
            <div ref={onTargets.setMedia} className={styles.pageFrameMedia} />
            <div className={styles.pageFrameHeader}>
                <div className={styles.pageFrameTitle}><T>Page title</T></div>
                <div ref={onTargets.setMeta} className={styles.pageFrameMeta} />
            </div>
            <div className={styles.pageFrameMain}>{children}</div>
        </div>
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
                            icon={data.props.icon}
                            description={data.props.description}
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
            case 'pageArea':
                return <CanvasPageArea data={data as ILayoutPageAreaData} path={path} />;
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
                // A narrow column cuts the slot's name with an ellipsis (the full name as a tooltip)
                // instead of letting it run into its neighbours.
                return (
                    <Typography
                        variant="body2"
                        title={data.id}
                        sx={{ color: 'text.secondary', fontStyle: 'italic', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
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
                minWidth: 0,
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
            {/* The canvas page-area targets are for the root page areas only: the content of
                every other root element renders runtime layouts inline. */}
            {isRootChildPath(path) && key !== 'pageArea'
                ? <PageAreaTargetProvider value={null}>{renderInner()}</PageAreaTargetProvider>
                : renderInner()}
        </Box>
    );
}

// ── Main Canvas Export ────────────────────────────────────────────────

export default function LayoutDesignerCanvas({ sidebarRail = true }: {
    /** Show the layout's sidebar rail beside the root. Off for layouts that are only ever embedded
     *  (the sub-layout of a document field): they never render a rail. */
    sidebarRail?: boolean;
} = {}) {
    const { root, selectedPath, pageAreaPreview } = useLayoutDesignerState();
    const dispatch = useLayoutDesignerDispatch();

    // View B (page-area preview): the root page areas portal into the page-frame targets,
    // attached through callback refs so the targets update once they mount.
    const hasPageAreas = (root.elements ?? []).some(isPageAreaElement);
    const preview = !!pageAreaPreview && hasPageAreas;
    const [media, setMedia] = useState<HTMLDivElement | null>(null);
    const [meta, setMeta] = useState<HTMLDivElement | null>(null);
    const targets = useMemo<PageAreaTargets>(
        () => ({ headerMedia: media, headerMeta: meta }),
        [media, meta],
    );
    const frameTargets = useMemo(() => ({ setMedia, setMeta }), []);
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
            {/* The page: the layout root and, right of it, the layout's sidebar rail. */}
            <div className={styles.page}>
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
                        flex: '1 1 0',
                        minWidth: 0,
                    }}
                >
                    <Typography variant="subtitle2" sx={{ mb: 1, color: 'text.secondary' }}>
                        Root ({root.layout}{root.gap ? `, gap: ${root.gap}` : ''})
                    </Typography>
                    {/* Explicit `null` in view A: the designer itself runs inside a tab panel
                        and page host, whose runtime targets must never receive canvas content. */}
                    <PageAreaTargetProvider value={preview ? targets : null}>
                        {preview ? (
                            <CanvasPageFrame onTargets={frameTargets}>
                                <DroppableRegion region={root} path={['root']} />
                            </CanvasPageFrame>
                        ) : (
                            <DroppableRegion region={root} path={['root']} />
                        )}
                    </PageAreaTargetProvider>
                </Box>
                {/* The rail's slots render runtime previews: they get no page targets either. */}
                {sidebarRail && <PageAreaTargetProvider value={null}><CanvasSidebarRail /></PageAreaTargetProvider>}
            </div>
        </Box>
        </TranslationProvider>
    );
}
