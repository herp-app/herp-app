import type { ILayoutRegion, ILayoutElement, ILayoutPageAreaData, ILayoutTabsData, LayoutGridSpan } from 'herp-types';
import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, Text, Tooltip } from 'herp-ui';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { gapClassOf, gridTemplateColumnsOf } from '../../../../components/layout/LayoutUtils';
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
 * live layout does. Built on herp-ui (handover 10.10): boxes, drop lines and resize handles are
 * CSS-module classes with data attributes; region gaps use the live layout's gap classes.
 */

// ── Slot Render Context (pluggable by consumers) ─────────────────────

/** When provided, slot elements delegate rendering to this callback */
export type CanvasSlotRenderer = (slotData: { id: string; [key: string]: any }, path: ElementPath) => React.ReactNode;
export const CanvasSlotContext = createContext<CanvasSlotRenderer | null>(null);

/** Prefix for all DnD IDs — used by sub-layouts to namespace their IDs */
export const CanvasIdPrefixContext = createContext<string>('');

// ── Icons for element types ───────────────────────────────────────────

const ELEMENT_ICONS: Record<string, string> = {
    slot: 'check_box_outline_blank',
    heading: 'title',
    region: 'view_column',
    tabs: 'tab',
    collapse: 'unfold_less',
    fieldset: 'crop_free',
    wrapper: 'web_asset',
    fixToTop: 'vertical_align_top',
    pageArea: 'view_sidebar',
};

/** The heading element's level as the Text variant of the same name. */
const HEADING_VARIANTS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;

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

    return (
        <div
            ref={setNodeRef}
            className={styles.dropIndicator}
            data-direction={direction}
            data-position={position}
            data-over={isOver ? '' : undefined}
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
        <div className={styles.withIndicators}>
            <DropIndicator regionPath={regionPath} index={index} direction={direction} position="before" />
            {children}
            {isLast && (
                <DropIndicator regionPath={regionPath} index={index + 1} direction={direction} position="after" />
            )}
        </div>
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
        <div
            ref={handleRef}
            onPointerDown={stopPointer}
            onMouseDown={onMouseDown}
            className={styles.resizeHandle}
            style={{ left: `${leftPercent}%` }}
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
    const gapClass = gapClassOf(region.gap);
    const direction = isGrid ? 'horizontal' as const : 'vertical' as const;
    // `elements` is optional on ILayoutRegion — a fresh region created
    // without children leaves it undefined. Treat missing as empty.
    const elements = region.elements ?? [];
    const lastIdx = elements.length - 1;
    const isEmpty = elements.length === 0;

    return (
        <div
            ref={setNodeRef}
            className={styles.region}
            data-empty={isEmpty ? '' : undefined}
            data-over={isOver ? '' : undefined}
        >
            {isGrid && region.columns ? (
                <div className={styles.gridWrap}>
                    <div
                        className={`${styles.grid} ${gapClass}`}
                        style={{ gridTemplateColumns: gridTemplateColumnsOf(region.columns) }}
                    >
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
                    </div>
                    {/* Column resize handles between columns */}
                    {region.columns.length > 1 && region.columns.slice(0, -1).map((_, idx) => (
                        <GridColumnResizeHandle
                            key={`resize-${idx}`}
                            regionPath={path}
                            columns={region.columns!}
                            dividerIdx={idx}
                        />
                    ))}
                </div>
            ) : (
                <div className={`${styles.stack} ${gapClass}`}>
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
                </div>
            )}

            {isEmpty && (
                <div className={styles.emptyHint}>
                    Drop elements here
                </div>
            )}
        </div>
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
                    <div className={styles.inner}>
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
                    </div>
                );
            case 'collapse':
                return (
                    <div className={styles.inner}>
                        <LayoutFieldsetRaw _hid="" label={data.props.title} collapsed={!data.props.defaultOpen}>
                            <DroppableRegion
                                region={data.props.region}
                                path={[...path, key, 'props', 'region']}
                            />
                        </LayoutFieldsetRaw>
                    </div>
                );
            case 'fieldset':
                return (
                    <div className={styles.inner}>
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
                    </div>
                );
            case 'wrapper':
                return (
                    <div className={styles.inner}>
                        <LayoutWrapperRaw variant={data.props.variant}>
                            <DroppableRegion
                                region={data.props.region}
                                path={[...path, key, 'props', 'region']}
                            />
                        </LayoutWrapperRaw>
                    </div>
                );
            case 'fixToTop':
                return (
                    <div className={styles.inner}>
                        <LayoutFixToTop enable={true}>
                            <DroppableRegion
                                region={data.props.region}
                                path={[...path, key, 'props', 'region']}
                            />
                        </LayoutFixToTop>
                    </div>
                );
            case 'pageArea':
                return <CanvasPageArea data={data as ILayoutPageAreaData} path={path} />;
            case 'heading':
                return (
                    <Text className={styles.inner} variant={HEADING_VARIANTS[Math.min(Math.max(Number(data.props.level) || 1, 1), 6) - 1]}>
                        {data.props.text}
                    </Text>
                );
            case 'slot':
                if (slotRenderer) {
                    return slotRenderer(data, path);
                }
                // A narrow column cuts the slot's name with an ellipsis (the full name as a tooltip)
                // instead of letting it run into its neighbours.
                return (
                    <Text className={styles.slotName} variant="body2" color="muted" title={data.id}>
                        {data.id}
                    </Text>
                );
            default:
                return null;
        }
    };

    return (
        <div
            ref={setDragRef}
            {...listeners}
            {...attributes}
            className={styles.element}
            data-selected={isSelected ? '' : undefined}
            data-advanced={advancedMode ? '' : undefined}
            data-dragging={isDragging ? '' : undefined}
            onClick={(e) => { e.stopPropagation(); dispatch({ type: 'SELECT', path }); }}
        >
            {advancedMode && (
                <div className={styles.elementHead}>
                    <Icon
                        name={key === 'region' ? (data.layout === 'grid' ? 'view_column' : 'table_rows') : (ELEMENT_ICONS[key] ?? 'crop_free')}
                        size="md"
                    />
                    <Text className={styles.elementType} variant="caption">
                        {ELEMENT_TYPE_LABELS[key]}
                    </Text>
                    {key === 'region' && (
                        <Text variant="caption" color="muted">
                            {data.id} ({data.layout}{data.layout === 'grid' && data.columns ? ` ${data.columns.map((c: any) => c.span).join('-')}` : ''})
                        </Text>
                    )}
                    {isConditional && (
                        <Tooltip title="Conditional visibility" placement="top">
                            <Icon name="visibility" size="sm" className={styles.conditionalMark} />
                        </Tooltip>
                    )}
                </div>
            )}
            {/* The canvas page-area targets are for the root page areas only: the content of
                every other root element renders runtime layouts inline. */}
            {isRootChildPath(path) && key !== 'pageArea'
                ? <PageAreaTargetProvider value={null}>{renderInner()}</PageAreaTargetProvider>
                : renderInner()}
        </div>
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
        <div onClick={handleCanvasClickAway} className={styles.canvas}>
            {/* The page: the layout root and, right of it, the layout's sidebar rail. */}
            <div className={styles.page}>
                <div
                    onClick={(e) => { e.stopPropagation(); dispatch({ type: 'SELECT', path: ['root'] }); }}
                    className={styles.root}
                    data-selected={selectedPath?.length === 1 && selectedPath[0] === 'root' ? '' : undefined}
                >
                    <Text className={styles.rootCaption} variant="subtitle2" color="muted">
                        Root ({root.layout}{root.gap ? `, gap: ${root.gap}` : ''})
                    </Text>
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
                </div>
                {/* The rail's slots render runtime previews: they get no page targets either. */}
                {sidebarRail && <PageAreaTargetProvider value={null}><CanvasSidebarRail /></PageAreaTargetProvider>}
            </div>
        </div>
        </TranslationProvider>
    );
}
