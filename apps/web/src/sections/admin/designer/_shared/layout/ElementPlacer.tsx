import type { ILayoutRegion, ILayoutSlotData, ILayoutSlotElement, IVisibilityGroup } from 'herp-types';
import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { produce } from 'immer';
import { containerSlotKey, containerSlotsOf, isContainerElement, isContainerKind, layoutSlotRegion, parseContainerSlotKey } from 'herp-types/utils';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { Box } from '@mui/material';
import { Text } from 'herp-ui';
import { useLayoutDesignerState } from '../../layouts/LayoutDesignerContext';
import { CanvasSlotContext, type CanvasSlotRenderer } from '../../layouts/LayoutDesignerCanvas';
import { getGap } from '../../../../../components/layout/LayoutUtils';
import { slotModuleBox, slotPresentationProposal } from '../../../../../components/layout/LayoutElement';
import { FieldPresentationProvider } from '../../../../../components/fields/fieldPresentation';
import {
    collectSlotIds,
    computeSlotRenames,
    remapSlotAssignments,
} from './elementPlacerReducer';
import { newPlacementId, newPlacementItemHid } from './placementId';
import { createScopedReducerStore } from '../history/createScopedReducerStore';
import { useHistory, useHistoryFlags } from '../history/HistoryProvider';
import { usePlacerRegistryRef } from './useDesignerDnd';
import cardStyles from './PlacedCard.module.css';

/**
 * @file New-architecture ElementPlacer. Its slot boxes on the canvas mirror the runtime slot
 * (stack, grid by columns, auto-fit grid, wrapping inline row) and re-provide the slot's
 * presentation proposal to the placements inside.
 *
 * Mounts inside an outer `<LayoutDesignerProvider>` (e.g. via `<LayoutDesigner>`'s
 * `children` prop) and reads the layout root from there. Maintains its own
 * placer-only state in a separate scoped jotai history store. No bridge: layout
 * actions stay in LayoutDesigner; placer actions stay here.
 *
 * Drag-and-drop wiring lives in `useDesignerDnd` (one level up). ElementPlacer
 * exposes its dispatch + onPaletteDrop callback via `ElementPlacerExtensionContext`
 * so the shared DnD hook can route placer drops without a bridge.
 *
 * Slot remapping: when the layout's slots change (e.g. user adds/removes slots or sections of
 * the sidebar rail, which are slots too), placer state is rebalanced via `remapSlotAssignments`.
 *
 * Placed cards (container placements, `fieldset`): the content of a card sits under its inner slot
 * (`<card id>/content`), which the canvas shows as a drop zone below the card's chip. A card goes into
 * no card, and a deleted card leaves its content in its place.
 */

// ── Types ────────────────────────────────────────────────────────────

export interface IPlacedElement {
    id: string;
    label?: string;
    [key: string]: unknown;
}

export interface IElementPlacerState<T extends IPlacedElement = IPlacedElement> {
    elements: T[];
    slotAssignments: Record<string, string[]>;
    editElementId?: string;
    /** Consumer-side structural visibility.
     *  Each group gates the node ids / slotIds it lists; serialized onto the
     *  layout config's `visibilityGroups`, never into the reusable layout tree. */
    visibilityGroups?: IVisibilityGroup[];
}

export type ElementPlacerAction<T extends IPlacedElement = IPlacedElement> =
    | { type: 'PLACED_SET'; element: T }
    | { type: 'PLACED_UPDATE'; id: string; data: Partial<T> }
    | { type: 'PLACED_DELETE'; id: string }
    | { type: 'SLOT_ASSIGN'; slotId: string; elementId: string; index?: number }
    | { type: 'SLOT_UNASSIGN'; slotId: string; elementId: string }
    | { type: 'SLOT_REORDER'; slotId: string; elementId: string; toIndex: number }
    | { type: 'SLOT_MOVE'; elementId: string; fromSlotId: string; toSlotId: string; toIndex?: number }
    | { type: 'EDIT_ELEMENT'; id: string }
    | { type: 'CLOSE_EDIT_ELEMENT' }
    | { type: 'SET_VISIBILITY_GROUPS'; visibilityGroups: IVisibilityGroup[] }
    | {
        type: 'REMAP_SLOTS';
        newRoot: ILayoutRegion;
        /** Optional `oldId → newId` map for renamed slots; their assignments
         *  migrate instead of falling back to the last slot. */
        renames?: Record<string, string>;
    }
    | { type: 'UNDO' }
    | { type: 'REDO' };

// ── Reducer ──────────────────────────────────────────────────────────

const NON_HISTORY_ACTIONS = new Set<string>([
    'EDIT_ELEMENT',
    'CLOSE_EDIT_ELEMENT',
    'REMAP_SLOTS',
    'UNDO',
    'REDO',
]);

const PRESERVE_ON_UNDO_REDO: (keyof IElementPlacerState)[] = ['editElementId'];

const getCoalesceKey = (action: ElementPlacerAction): string | null => {
    if (action.type === 'PLACED_UPDATE') return `PLACED_UPDATE:${action.id}`;
    return null;
};

/** The slot element of a placed element (a `PlacedField` carries it as `element`). */
function slotElementOf(element: IPlacedElement | undefined): ILayoutSlotElement | undefined {
    const value = element?.element;
    return value && typeof value === 'object' ? value as ILayoutSlotElement : undefined;
}

/** The stable id of a placed element (`PlacedField.itemHid`), when it has one. */
function itemHidOf(element: IPlacedElement | undefined): string | undefined {
    const value = element?.itemHid;
    return typeof value === 'string' && value ? value : undefined;
}

/** The name an inner slot shows on the canvas: the tab's label for placed tabs, none for a card. */
function innerSlotLabel(element: ILayoutSlotElement | undefined, inner: string): string | undefined {
    if (!element?.tabs) return undefined;
    return element.tabs.tabs.find((tab) => tab.id === inner)?.label || inner;
}

/** Whether the element may go into the slot `slotId`: a card goes into no card (one level). */
function mayEnterSlot(elements: ReadonlyArray<IPlacedElement>, elementId: string, slotId: string): boolean {
    if (!parseContainerSlotKey(slotId)) return true;
    return !isContainerElement(slotElementOf(elements.find((e) => e.id === elementId)));
}

function placerInnerReducer<T extends IPlacedElement>(
    state: IElementPlacerState<T>,
    action: ElementPlacerAction<T>,
): IElementPlacerState<T> {
    return produce(state, (draft) => {
        switch (action.type) {
            case 'PLACED_SET': {
                const idx = draft.elements.findIndex((e) => e.id === action.element.id);
                if (idx >= 0) {
                    (draft.elements as IPlacedElement[])[idx] = action.element;
                } else {
                    (draft.elements as IPlacedElement[]).push(action.element);
                }
                break;
            }
            case 'PLACED_UPDATE': {
                const e = draft.elements.find((e) => e.id === action.id);
                if (!e) break;
                Object.assign(e, action.data, { id: e.id });
                // A container that lost an inner slot (a removed tab): its content goes to the end
                // of the first inner slot left, or after the container without one.
                const hid = itemHidOf(e as IPlacedElement);
                if (!hid) break;
                const inner = containerSlotsOf(slotElementOf(e as IPlacedElement));
                const orphans: string[] = [];
                for (const key of Object.keys(draft.slotAssignments)) {
                    const parsed = parseContainerSlotKey(key);
                    if (parsed?.placement !== hid || inner.includes(parsed.slot)) continue;
                    orphans.push(...draft.slotAssignments[key]);
                    delete draft.slotAssignments[key];
                }
                if (orphans.length === 0) break;
                if (inner.length > 0) {
                    const first = containerSlotKey(hid, inner[0]);
                    draft.slotAssignments[first] = [...(draft.slotAssignments[first] ?? []), ...orphans];
                    break;
                }
                for (const ids of Object.values(draft.slotAssignments)) {
                    const i = ids.indexOf(e.id);
                    if (i >= 0) { ids.splice(i + 1, 0, ...orphans); break; }
                }
                break;
            }
            case 'PLACED_DELETE': {
                // A deleted card leaves its content in its place.
                const deleted = draft.elements.find((e) => e.id === action.id) as IPlacedElement | undefined;
                const cardHid = itemHidOf(deleted);
                const content: string[] = [];
                if (cardHid) {
                    for (const inner of containerSlotsOf(slotElementOf(deleted))) {
                        const key = containerSlotKey(cardHid, inner);
                        content.push(...(draft.slotAssignments[key] ?? []));
                        delete draft.slotAssignments[key];
                    }
                }
                for (const ids of Object.values(draft.slotAssignments)) {
                    const i = ids.indexOf(action.id);
                    if (i >= 0) ids.splice(i, 1, ...content);
                }
                draft.elements = draft.elements.filter((e) => e.id !== action.id) as typeof draft.elements;
                if (draft.editElementId === action.id) delete draft.editElementId;
                break;
            }
            case 'SLOT_ASSIGN': {
                if (!mayEnterSlot(draft.elements as IPlacedElement[], action.elementId, action.slotId)) break;
                for (const ids of Object.values(draft.slotAssignments)) {
                    const i = ids.indexOf(action.elementId);
                    if (i >= 0) ids.splice(i, 1);
                }
                if (!draft.slotAssignments[action.slotId]) draft.slotAssignments[action.slotId] = [];
                const arr = draft.slotAssignments[action.slotId];
                arr.splice(action.index ?? arr.length, 0, action.elementId);
                break;
            }
            case 'SLOT_UNASSIGN': {
                const arr = draft.slotAssignments[action.slotId];
                if (arr) {
                    const i = arr.indexOf(action.elementId);
                    if (i >= 0) arr.splice(i, 1);
                }
                break;
            }
            case 'SLOT_REORDER': {
                const arr = draft.slotAssignments[action.slotId];
                if (!arr) break;
                const f = arr.indexOf(action.elementId);
                if (f < 0) break;
                arr.splice(f, 1);
                arr.splice(Math.min(action.toIndex, arr.length), 0, action.elementId);
                break;
            }
            case 'SLOT_MOVE': {
                if (!mayEnterSlot(draft.elements as IPlacedElement[], action.elementId, action.toSlotId)) break;
                const fromArr = draft.slotAssignments[action.fromSlotId];
                if (fromArr) {
                    const i = fromArr.indexOf(action.elementId);
                    if (i >= 0) fromArr.splice(i, 1);
                }
                if (!draft.slotAssignments[action.toSlotId]) draft.slotAssignments[action.toSlotId] = [];
                const toArr = draft.slotAssignments[action.toSlotId];
                toArr.splice(action.toIndex ?? toArr.length, 0, action.elementId);
                break;
            }
            case 'EDIT_ELEMENT': {
                draft.editElementId = action.id;
                break;
            }
            case 'CLOSE_EDIT_ELEMENT': {
                delete draft.editElementId;
                break;
            }
            case 'SET_VISIBILITY_GROUPS': {
                draft.visibilityGroups = action.visibilityGroups;
                break;
            }
            case 'REMAP_SLOTS': {
                draft.slotAssignments = remapSlotAssignments(draft.slotAssignments, action.newRoot, action.renames);
                break;
            }
        }
    });
}

const Store = createScopedReducerStore<IElementPlacerState, ElementPlacerAction>({
    reducer: placerInnerReducer as (s: IElementPlacerState, a: ElementPlacerAction) => IElementPlacerState,
    name: 'ElementPlacerV2',
});

const MODULE_ID = 'placer';

// ── React contexts ───────────────────────────────────────────────────

interface ElementPlacerContextValue<T extends IPlacedElement = IPlacedElement> {
    state: IElementPlacerState<T>;
    dispatch: (action: ElementPlacerAction<T>) => void;
    /** Slot ids derived from the outer LayoutDesigner's current root. */
    slotIds: string[];
    /** Reactive: re-renders when the placer's history past changes. */
    canUndo: boolean;
    /** Reactive: re-renders when the placer's history future changes. */
    canRedo: boolean;
}

const ElementPlacerCtx = createContext<ElementPlacerContextValue | null>(null);

export function useElementPlacer<T extends IPlacedElement = IPlacedElement>(): ElementPlacerContextValue<T> {
    const ctx = useContext(ElementPlacerCtx);
    if (!ctx) throw new Error('useElementPlacer must be used within <ElementPlacer>');
    return ctx as unknown as ElementPlacerContextValue<T>;
}

/**
 * Null-safe read of the placer context. Returns null when no `<ElementPlacer>`
 * is mounted in the tree. Use for optional integrations (e.g. unified history
 * buttons that should also work in layout-only setups).
 */
export function useElementPlacerStateOptional<T extends IPlacedElement = IPlacedElement>(): ElementPlacerContextValue<T> | null {
    const ctx = useContext(ElementPlacerCtx);
    return ctx as unknown as ElementPlacerContextValue<T> | null;
}

/**
 * DnD extension exposed by ElementPlacer to the shared `useDesignerDnd` hook.
 * Returns null when no placer is mounted in the tree. History routing is
 * handled centrally by `<HistoryProvider>`; the extension only carries DnD
 * concerns now.
 */
export interface ElementPlacerDndExtension {
    dispatch: (action: ElementPlacerAction) => void;
    /**
     * Called when a palette element (`activeData.type === 'element'`) is dropped
     * on a slot or slot-gap. The consumer should create a new placed element
     * and dispatch `PLACED_SET` + `SLOT_ASSIGN`.
     */
    onPaletteDrop?: (activeData: Record<string, unknown>, slotId: string, index?: number) => void;
}

const ElementPlacerExtensionCtx = createContext<ElementPlacerDndExtension | null>(null);

/** Returns the placer DnD extension if an ElementPlacer is mounted in the tree, else null. */
export function useElementPlacerOptional(): ElementPlacerDndExtension | null {
    return useContext(ElementPlacerExtensionCtx);
}

// ── Provider ─────────────────────────────────────────────────────────

export interface ElementPlacerProps<T extends IPlacedElement = IPlacedElement> {
    /** Initial placed elements (e.g. from preloaded data). */
    initialElements?: T[];
    /** Initial slot assignments (slotId → ordered element ids). */
    initialSlotAssignments?: Record<string, string[]>;
    /** Initial structural visibility groups (from the loaded layout config). */
    initialVisibilityGroups?: IVisibilityGroup[];
    /** Renders one placed element inside its slot. Receives the element and slot id. */
    renderElement?: (element: T, slotId: string) => ReactNode;
    /** Whether a placed card offers its inner slot as a drop zone. Default true; off where the
     *  placements carry no stable id to name a card by (the slots of a document widget). */
    containers?: boolean;
    /**
     * Called when a palette item (drag data type:'element') is dropped onto a slot.
     * Should create a new placed element and dispatch `PLACED_SET` + `SLOT_ASSIGN`.
     * Receives the active drag data, the target slot id, an optional insert
     * index, and the placer's `dispatch` so the host can mix in side-effects
     * (e.g. push a `field:create` to DesignerSave) before placing the element.
     */
    onPaletteDrop?: (
        activeData: Record<string, unknown>,
        slotId: string,
        index: number | undefined,
        dispatch: (action: ElementPlacerAction) => void,
    ) => void;
    /**
     * Called BEFORE the placer dispatches `PLACED_DELETE` (e.g. drop on the
     * delete-zone). Receives the full element so the host can clean up
     * associated change-set entries — typically cancelling the
     * `field:create` and any recursive sub-resource creates so a
     * just-added field can be undone as if it never existed. Existing
     * (real-hid) placements simply come off the layout; the host's handler
     * is responsible for that distinction.
     */
    onPlacedDelete?: (element: T) => void;
    children: ReactNode;
}

export default function ElementPlacer<T extends IPlacedElement = IPlacedElement>({
    initialElements,
    initialSlotAssignments,
    initialVisibilityGroups,
    renderElement,
    containers = true,
    onPaletteDrop,
    onPlacedDelete,
    children,
}: ElementPlacerProps<T>) {
    const initial = useMemo<IElementPlacerState<T>>(
        () => ({
            elements: initialElements ?? [],
            slotAssignments: initialSlotAssignments ?? {},
            visibilityGroups: initialVisibilityGroups ?? [],
        }),
        [], // intentional: initial-only
    );

    return (
        <Store.Provider initialState={initial as IElementPlacerState}>
            <ElementPlacerInner<T>
                renderElement={renderElement}
                containers={containers}
                onPaletteDrop={onPaletteDrop}
                onPlacedDelete={onPlacedDelete}
            >
                {children}
            </ElementPlacerInner>
        </Store.Provider>
    );
}

function ElementPlacerInner<T extends IPlacedElement>({
    renderElement,
    containers,
    onPaletteDrop,
    onPlacedDelete,
    children,
}: {
    renderElement?: (element: T, slotId: string) => ReactNode;
    containers: boolean;
    onPlacedDelete?: (element: T) => void;
    onPaletteDrop?: (
        activeData: Record<string, unknown>,
        slotId: string,
        index: number | undefined,
        dispatch: (action: ElementPlacerAction) => void,
    ) => void;
    children: ReactNode;
}) {
    const rawState = Store.useState();
    const state = (rawState ?? { elements: [], slotAssignments: {} }) as IElementPlacerState<T>;
    const rawDispatch = Store.useDispatch() as (action: ElementPlacerAction<T>) => void;
    const instanceId = useContext(Store.InstanceContext);
    const history = useHistory();
    const { getCurrentState, setCurrentState } = Store.useStateAccess();
    const flags = useHistoryFlags();

    // Register the state setter for undo/redo restore. UI-only `editElementId`
    // is preserved against the current state so undoing a value change doesn't
    // collapse the edit panel.
    useEffect(() => {
        if (!instanceId) return;
        return history.registerSetter(MODULE_ID, (incoming) => {
            const incomingState = incoming as IElementPlacerState;
            const current = getCurrentState(instanceId);
            const merged: IElementPlacerState = {
                ...incomingState,
                editElementId: current?.editElementId,
            };
            setCurrentState(instanceId, merged);
        });
    }, [history, instanceId, getCurrentState, setCurrentState]);

    // Wrapped dispatch: history-eligible actions get recorded as snapshots.
    // `EDIT_ELEMENT`, `CLOSE_EDIT_ELEMENT` and `REMAP_SLOTS` (synthetic, fired
    // from layout updates) pass through unrecorded.
    const dispatch = useMemo<(action: ElementPlacerAction<T>) => void>(() => {
        return (action) => {
            if (!instanceId || NON_HISTORY_ACTIONS.has(action.type)) {
                rawDispatch(action);
                return;
            }
            const prev = getCurrentState(instanceId);
            rawDispatch(action);
            const next = getCurrentState(instanceId);
            if (!prev || !next || prev === next) return;
            history.push({
                moduleId: MODULE_ID,
                prevState: prev,
                nextState: next,
                mergeKey: getCoalesceKey(action as ElementPlacerAction) ?? undefined,
                debounceMs: 500,
            });
        };
    }, [history, instanceId, rawDispatch, getCurrentState]);

    // The slots of the layout: those of its tree and one per section of its sidebar rail (in
    // front, so the fallback slot for placements whose slot vanished stays one of the page). A rail
    // that is switched off keeps its slots, so its placements stay where they are.
    const { root: treeRoot, sidebarRail } = useLayoutDesignerState();
    const layoutRoot = useMemo(() => layoutSlotRegion(treeRoot, sidebarRail), [treeRoot, sidebarRail]);

    // Track previous root so slot renames can be detected (path-stable id changes)
    // and migrated explicitly, instead of treating them as delete + add (which
    // would drop placements into the last slot).
    const prevRootRef = useRef<typeof layoutRoot | null>(null);
    useEffect(() => {
        const prev = prevRootRef.current;
        prevRootRef.current = layoutRoot;
        if (prev === null) {
            // First mount — sync initial assignments to the layout's slot ids.
            dispatch({ type: 'REMAP_SLOTS', newRoot: layoutRoot } as ElementPlacerAction<T>);
            return;
        }
        if (prev === layoutRoot) return;
        const renames = computeSlotRenames(prev, layoutRoot);
        dispatch({ type: 'REMAP_SLOTS', newRoot: layoutRoot, renames } as ElementPlacerAction<T>);
    }, [layoutRoot, dispatch]);

    const slotIds = useMemo(() => collectSlotIds(layoutRoot), [layoutRoot]);

    const ctxValue = useMemo<ElementPlacerContextValue<T>>(
        () => ({ state, dispatch, slotIds, canUndo: flags.canUndo, canRedo: flags.canRedo }),
        [state, dispatch, slotIds, flags.canUndo, flags.canRedo],
    );

    // Extension exposed to the shared DnD hook. The hook calls `onPaletteDrop`
    // with 3 args (activeData/slotId/index); the user-supplied callback gets a
    // 4th `dispatch` arg so it can mix in side-effects (e.g. push field:create
    // to DesignerSave) before placing. The default builds an element from the
    // drag's activeData (minus `type`) and dispatches PLACED_SET + SLOT_ASSIGN.
    //
    // PLACED_DELETE actions are also intercepted: the dispatch wrapper looks
    // up the element from the latest store snapshot (via instance ref) and
    // calls `onPlacedDelete(element)` BEFORE the reducer removes the element
    // from state. Hosts use this to cancel any pending `field:create` (and
    // recursive sub-resource creates) for the just-deleted placement.
    const stateRef = useRef(state);
    stateRef.current = state;
    const wrappedDispatch = useMemo<(action: ElementPlacerAction<T>) => void>(() => {
        return (action) => {
            if (action.type === 'PLACED_DELETE' && onPlacedDelete) {
                const elem = stateRef.current.elements.find((e) => e.id === action.id);
                if (elem) onPlacedDelete(elem);
            }
            dispatch(action);
        };
    }, [dispatch, onPlacedDelete]);
    const extension = useMemo<ElementPlacerDndExtension>(
        () => ({
            dispatch: wrappedDispatch as (action: ElementPlacerAction) => void,
            onPaletteDrop: (activeData, slotId, index) => {
                // A card goes into no card (one level).
                if (parseContainerSlotKey(slotId) && typeof activeData.layoutElementKind === 'string' && isContainerKind(activeData.layoutElementKind)) return;
                if (onPaletteDrop) {
                    onPaletteDrop(activeData, slotId, index, wrappedDispatch as (action: ElementPlacerAction) => void);
                    return;
                }
                const id = newPlacementId();
                const { type: _t, ...rest } = activeData;
                // A new placement gets its stable id here; a host that saves none (a widget's slots) drops it.
                const element = { id, itemHid: newPlacementItemHid(), ...(rest as object) } as unknown as T;
                wrappedDispatch({ type: 'PLACED_SET', element } as ElementPlacerAction<T>);
                wrappedDispatch({ type: 'SLOT_ASSIGN', slotId, elementId: id, index } as ElementPlacerAction<T>);
            },
        }),
        [wrappedDispatch, onPaletteDrop],
    );

    // Register this placer's extension into the registry ref provided by the
    // outer DesignerDndShell. The DnD handler reads the ref at drop-time,
    // bypassing the fact that we mount below the shell in the React tree.
    const registryRef = usePlacerRegistryRef();
    useEffect(() => {
        if (!registryRef) return;
        registryRef.current = extension;
        return () => {
            if (registryRef.current === extension) registryRef.current = null;
        };
    }, [registryRef, extension]);

    const slotRenderer = useCallback<CanvasSlotRenderer>(
        (slotData) => {
            return (
                <SlotDroppable
                    slotId={slotData.id}
                    slotData={slotData as ILayoutSlotData}
                    elementIds={state.slotAssignments[slotData.id] ?? []}
                    elements={state.elements}
                    slotAssignments={containers ? state.slotAssignments : undefined}
                    renderElement={renderElement}
                />
            );
        },
        [state.elements, state.slotAssignments, renderElement, containers],
    );

    return (
        <ElementPlacerCtx.Provider value={ctxValue as unknown as ElementPlacerContextValue}>
            <ElementPlacerExtensionCtx.Provider value={extension}>
                <CanvasSlotContext.Provider value={slotRenderer}>{children}</CanvasSlotContext.Provider>
            </ElementPlacerExtensionCtx.Provider>
        </ElementPlacerCtx.Provider>
    );
}

// ── Slot droppable + draggable slot-elements ─────────────────────────

function SlotDroppable<T extends IPlacedElement>({
    slotId,
    slotData,
    elementIds,
    elements,
    slotAssignments,
    renderElement,
}: {
    slotId: string;
    /** Slot configuration from the layout root — `layout` ('stack' | 'grid' |
     *  'inline'), `columns`, `minColumnWidth`, `gap` and the presentation
     *  proposal. The canvas must mirror what the runtime renderer does in
     *  `LayoutElement.tsx`'s `case 'slot'` so users see the configuration take
     *  effect immediately. */
    slotData?: ILayoutSlotData;
    elementIds: string[];
    elements: T[];
    /** Every slot assignment, for the inner slots of the cards in this slot; unset = cards offer none. */
    slotAssignments?: Record<string, string[]>;
    renderElement?: (element: T, slotId: string) => ReactNode;
}) {
    const { setNodeRef, isOver } = useDroppable({ id: `slot:${slotId}`, data: { type: 'slot', slotId } });
    // `inline` row and auto-fit grid (`minColumnWidth`) come from the runtime's CSS Module box,
    // so the canvas draws exactly what LayoutElement renders; the legacy boxes stay MUI.
    const moduleBox = slotData ? slotModuleBox(slotData) : undefined;
    const isGrid = !moduleBox && slotData?.layout === 'grid' && !!slotData.columns?.length;
    // Grid cells and wrapping rows skip the horizontal gap droppables.
    const isRowOrGrid = isGrid || !!moduleBox;
    const gridGap = getGap(slotData?.gap);
    const align = slotData?.align;
    const proposal = slotData ? slotPresentationProposal(slotData) : undefined;
    const box = (
        <Box
            ref={setNodeRef}
            className={moduleBox?.className}
            style={moduleBox?.style}
            data-slot-layout={moduleBox?.layout}
            data-align={moduleBox ? align : undefined}
            sx={{
                minHeight: 36,
                width: '100%',
                p: 0.5,
                borderRadius: 1,
                outline: isOver ? '2px dashed' : '1px dashed',
                outlineColor: isOver ? 'primary.main' : 'divider',
                outlineOffset: -1,
                bgcolor: isOver ? 'action.hover' : 'transparent',
                ...(moduleBox
                    ? {}
                    : isGrid
                    ? {
                        display: 'grid',
                        gridTemplateColumns: slotData!.columns!.map((c) => `${c.span}fr`).join(' '),
                        gap: gridGap,
                        ...(align ? { justifyItems: align === 'center' ? 'center' : align === 'right' ? 'end' : 'start' } : {}),
                    }
                    : {
                        display: 'flex',
                        flexDirection: 'column',
                        ...(align ? { alignItems: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start' } : {}),
                    }),
            }}
        >
            {elementIds.length === 0 && (
                <Box
                    sx={{
                        px: 1,
                        py: 0.5,
                        fontSize: 12,
                        color: 'text.disabled',
                        textAlign: 'center',
                        ...(isRowOrGrid ? { gridColumn: '1 / -1' } : {}),
                    }}
                >
                    drop here · slot:{slotId}
                </Box>
            )}
            {/* Grid and inline modes skip the inline gap droppables — they're
                horizontal bars that would each take a grid cell / row item and
                break the layout. Reordering inside such a slot still works via
                the element-level drag/drop targets. */}
            {!isRowOrGrid && elementIds.length > 0 && <SlotGapDroppable slotId={slotId} index={0} />}
            {elementIds.map((id, index) => {
                const el = elements.find((e) => e.id === id);
                if (!el) return null;
                return (
                    <Fragment key={id}>
                        <SlotElementDraggable<T>
                            slotId={slotId}
                            index={index}
                            element={el}
                            elements={elements}
                            slotAssignments={slotAssignments}
                            renderElement={renderElement}
                        />
                        {!isRowOrGrid && <SlotGapDroppable slotId={slotId} index={index + 1} />}
                    </Fragment>
                );
            })}
        </Box>
    );
    // The slot's presentation proposal reaches the placements' previews, as at runtime.
    if (!proposal) return box;
    return (
        <FieldPresentationProvider labelPlacement={proposal.labelPlacement}>
            {box}
        </FieldPresentationProvider>
    );
}

/**
 * Insert-position droppable rendered between each pair of elements (plus
 * before the first and after the last). On hover shows a blue line; on drop
 * the shared DnD handler dispatches SLOT_REORDER (same slot) or SLOT_MOVE
 * (cross-slot) — see `useDesignerDnd`'s `slot-gap:<slotId>:<index>` branch.
 */
function SlotGapDroppable({ slotId, index }: { slotId: string; index: number }) {
    const { setNodeRef, isOver } = useDroppable({
        id: `slot-gap:${slotId}:${index}`,
        data: { type: 'slot-gap', slotId, index },
    });
    return (
        <Box
            ref={setNodeRef}
            sx={{
                height: 6,
                width: '100%',
                bgcolor: isOver ? 'primary.main' : 'transparent',
                borderRadius: 0.5,
                transition: 'background-color 0.1s',
            }}
        />
    );
}

function SlotElementDraggable<T extends IPlacedElement>({
    slotId,
    index,
    element,
    elements,
    slotAssignments,
    renderElement,
}: {
    slotId: string;
    index: number;
    element: T;
    elements: T[];
    slotAssignments?: Record<string, string[]>;
    renderElement?: (element: T, slotId: string) => ReactNode;
}) {
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: `slot-element:${slotId}:${element.id}`,
        data: { type: 'slot-element', slotId, elementId: element.id, index, label: element.label },
    });
    // A placed container shows its inner slots below its chip (tabs: one per tab, named); only the
    // chip drags the container.
    const cardHid = slotAssignments ? itemHidOf(element) : undefined;
    const innerSlots = cardHid ? containerSlotsOf(slotElementOf(element)) : [];
    const chip = renderElement ? renderElement(element, slotId) : <span data-element-id={element.id}>{element.label ?? element.id}</span>;
    if (!cardHid || innerSlots.length === 0) {
        return (
            <Box
                ref={setNodeRef}
                {...attributes}
                {...listeners}
                sx={{ opacity: isDragging ? 0.4 : 1, cursor: 'grab' }}
            >
                {chip}
            </Box>
        );
    }
    return (
        <div ref={setNodeRef} className={cardStyles.card} data-dragging={isDragging ? '' : undefined}>
            <div {...attributes} {...listeners} className={cardStyles.chip}>{chip}</div>
            {innerSlots.map((inner) => {
                const key = containerSlotKey(cardHid, inner);
                const label = innerSlotLabel(slotElementOf(element), inner);
                return (
                    <div key={key} className={cardStyles.content}>
                        {label !== undefined && <Text variant="caption" color="muted" className={cardStyles.innerLabel}>{label}</Text>}
                        <SlotDroppable<T>
                            slotId={key}
                            elementIds={slotAssignments?.[key] ?? []}
                            elements={elements}
                            renderElement={renderElement}
                        />
                    </div>
                );
            })}
        </div>
    );
}
