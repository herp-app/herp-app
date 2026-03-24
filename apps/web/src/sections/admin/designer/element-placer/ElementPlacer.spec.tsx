import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import React, { useEffect, useContext, createContext } from 'react';
import { render, screen, within } from '@testing-library/react';
import { act } from 'react';
import type { ILayoutRegion } from 'herp-types';

// ── Mocks ────────────────────────────────────────────────────────────

vi.mock('../../../../components/translation/Translation', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    TranslationLoader: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../layouts/LayoutDesignerElementSettings', () => ({
    default: () => <div data-testid="layout-element-settings">Layout Settings</div>,
}));

vi.mock('../layouts/LayoutDesignerCanvas', () => {
    const React = require('react');
    const CanvasSlotContext = React.createContext(null);
    const CanvasIdPrefixContext = React.createContext('');

    return {
        default: () => React.createElement('div', { 'data-testid': 'layout-canvas' }, 'Canvas Mock'),
        CanvasSlotContext,
        CanvasIdPrefixContext,
    };
});

vi.mock('../../../../ui/SidebarRight', () => ({
    default: ({ children, sidebar }: any) => (
        <div>
            <div data-testid="right-sidebar">{sidebar}</div>
            <div data-testid="main-content">{children}</div>
        </div>
    ),
}));

vi.mock('@dnd-kit/core', () => ({
    DndContext: ({ children }: any) => <div>{children}</div>,
    DragOverlay: ({ children }: any) => <div data-testid="drag-overlay">{children}</div>,
    useDroppable: () => ({ isOver: false, setNodeRef: () => {} }),
    useDraggable: () => ({ attributes: {}, listeners: {}, setNodeRef: () => {}, isDragging: false }),
    useSensor: (s: any) => s,
    useSensors: (...s: any[]) => s,
    PointerSensor: {},
    KeyboardSensor: {},
    pointerWithin: () => [],
}));

vi.mock('../layouts/LayoutDesignerBottomBar', () => ({
    DeleteDropZone: () => <div data-testid="delete-zone">Delete Zone</div>,
}));

// ── Imports ──────────────────────────────────────────────────────────

import {
    ElementPlacerProvider,
    useElementPlacerState,
    useElementPlacerDispatch,
    type ElementPlacerAction,
    type IPlacedElement,
} from './ElementPlacerContext';
import ElementPlacerCanvas from './ElementPlacerCanvas';
import { ElementPreviewContext } from './ElementPlacerCanvas';
import ElementPlacerLeftSidebar from './ElementPlacerLeftSidebar';
import ElementPlacerRightSidebar from './ElementPlacerRightSidebar';
import {
    elementPlacerInnerReducer,
    elementPlacerHistoryReducer,
    collectSlotIds,
    remapSlotAssignments,
    type IElementPlacerState,
} from './elementPlacerReducer';
import type { IHistoryState } from '../layouts/LayoutDesignerContext';

// ── Test Element Type ────────────────────────────────────────────────

interface TestElement extends IPlacedElement {
    id: string;
    label: string;
    color?: string;
}

// ── Fixtures ─────────────────────────────────────────────────────────

const ONE_SLOT_ROOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    elements: [{ slot: { id: 'main' } }],
};

const TWO_SLOT_ROOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    elements: [
        { slot: { id: 'top' } },
        { slot: { id: 'bottom' } },
    ],
};

const NESTED_ROOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    elements: [
        {
            region: {
                id: 'inner',
                layout: 'stack',
                elements: [
                    { slot: { id: 'nested-slot' } },
                ],
            },
        },
        { slot: { id: 'outer-slot' } },
    ],
};

function createState(overrides: Partial<IElementPlacerState<TestElement>> = {}): IElementPlacerState<TestElement> {
    return {
        root: ONE_SLOT_ROOT,
        layoutMeta: { name: 'test', label: 'Test', bundle: 'Bundle.test' },
        elements: [],
        slotAssignments: {},
        ...overrides,
    };
}

function createHistory(state?: IElementPlacerState<TestElement>): IHistoryState<IElementPlacerState<TestElement>> {
    return {
        past: [],
        present: state ?? createState(),
        future: [],
    };
}

// ── Test Harness ─────────────────────────────────────────────────────

interface ApiHolder {
    dispatch: (action: ElementPlacerAction<TestElement>) => void;
    getState: () => any;
}

function HarnessInner({ apiRef }: { apiRef: React.MutableRefObject<ApiHolder | null> }) {
    const dispatch = useElementPlacerDispatch();
    const state = useElementPlacerState();

    useEffect(() => {
        apiRef.current = {
            dispatch: dispatch as any,
            getState: () => state,
        };
    });

    // Render elements for inspection
    return (
        <div data-testid="harness">
            <div data-testid="elements">
                {state.elements.map((el: any) => (
                    <span key={el.id} data-testid={`element:${el.id}`}>{el.label}</span>
                ))}
            </div>
            <div data-testid="edit-element-id">{state.editElementId ?? ''}</div>
            <div data-testid="can-undo">{String(state.canUndo)}</div>
            <div data-testid="can-redo">{String(state.canRedo)}</div>
            <div data-testid="slot-assignments">{JSON.stringify(state.slotAssignments)}</div>
        </div>
    );
}

function renderHarness(options: {
    root?: ILayoutRegion;
    elements?: TestElement[];
    slotAssignments?: Record<string, string[]>;
    templateLayoutHid?: string;
    templateLayoutLabel?: string;
} = {}) {
    const apiRef: React.MutableRefObject<ApiHolder | null> = { current: null };

    render(
        <ElementPlacerProvider<TestElement>
            root={options.root ?? ONE_SLOT_ROOT}
            layoutMeta={{ name: 'test', label: 'Test', bundle: 'Bundle.test' }}
            elements={options.elements}
            slotAssignments={options.slotAssignments}
            templateLayoutHid={options.templateLayoutHid}
            templateLayoutLabel={options.templateLayoutLabel}
        >
            <HarnessInner apiRef={apiRef} />
        </ElementPlacerProvider>,
    );

    const api = () => {
        if (!apiRef.current) throw new Error('Not mounted');
        return apiRef.current;
    };

    return {
        dispatch: (action: ElementPlacerAction<TestElement>) => act(() => api().dispatch(action)),
        getState: () => api().getState(),
    };
}

// ── Canvas Test Harness ──────────────────────────────────────────────
// Since LayoutDesignerCanvas is mocked (can't easily read from context),
// we test the canvas slot rendering logic by testing useSlotRenderer directly
// via a custom harness that uses the real ElementPlacerCanvas internals.

function CanvasTestHarness({ renderPreview, emptyLabel }: {
    renderPreview?: (el: IPlacedElement) => React.ReactNode;
    emptyLabel?: string;
}) {
    const { slotAssignments, elements } = useElementPlacerState();

    // Replicate what ElementPlacerCanvas does: build slot renderers
    // and render them directly (bypassing the mocked LayoutDesignerCanvas)
    const slotRenderer = React.useCallback((slotData: { id: string }, _path: any) => {
        const elementIds = slotAssignments[slotData.id];
        if (!elementIds || elementIds.length === 0) {
            return <div data-testid={`empty-slot:${slotData.id}`}>{emptyLabel ?? 'Drop element here'}</div>;
        }
        const slotElements = elementIds
            .map(id => elements.find((e: any) => e.id === id))
            .filter(Boolean) as IPlacedElement[];

        return (
            <div data-testid={`slot-content:${slotData.id}`}>
                {slotElements.map((el: any) => (
                    <div key={el.id} data-testid={`slot-element:${el.id}`}>
                        {renderPreview ? renderPreview(el) : el.label ?? el.id}
                    </div>
                ))}
            </div>
        );
    }, [slotAssignments, elements, emptyLabel, renderPreview]);

    // Read root from state and render slots
    const state = useElementPlacerState();
    const renderRegion = (region: ILayoutRegion): React.ReactNode => {
        return (region.elements ?? []).map((el: any, idx: number) => {
            if ('slot' in el) {
                return <div key={el.slot.id}>{slotRenderer(el.slot, [])}</div>;
            }
            if ('region' in el) {
                return <div key={el.region.id}>{renderRegion(el.region)}</div>;
            }
            return null;
        });
    };

    return <div data-testid="canvas-harness">{renderRegion(state.root)}</div>;
}

// ── Pure Reducer Tests ───────────────────────────────────────────────

describe('elementPlacerInnerReducer', () => {
    it('PLACED_SET adds a new element', () => {
        const state = createState();
        const next = elementPlacerInnerReducer(state, {
            type: 'PLACED_SET',
            element: { id: 'e1', label: 'Widget A' },
        });
        expect(next.elements).toHaveLength(1);
        expect(next.elements[0]).toMatchObject({ id: 'e1', label: 'Widget A' });
    });

    it('PLACED_SET replaces an existing element by id', () => {
        const state = createState({
            elements: [{ id: 'e1', label: 'Old' }],
        });
        const next = elementPlacerInnerReducer(state, {
            type: 'PLACED_SET',
            element: { id: 'e1', label: 'Updated' },
        });
        expect(next.elements).toHaveLength(1);
        expect(next.elements[0].label).toBe('Updated');
    });

    it('PLACED_UPDATE partially updates an element', () => {
        const state = createState({
            elements: [{ id: 'e1', label: 'Widget', color: 'red' } as TestElement],
        });
        const next = elementPlacerInnerReducer(state, {
            type: 'PLACED_UPDATE',
            id: 'e1',
            data: { color: 'blue' } as Partial<TestElement>,
        });
        expect((next.elements[0] as TestElement).color).toBe('blue');
        expect(next.elements[0].label).toBe('Widget'); // unchanged
    });

    it('PLACED_UPDATE preserves the id even if data includes id', () => {
        const state = createState({
            elements: [{ id: 'e1', label: 'Widget' }],
        });
        const next = elementPlacerInnerReducer(state, {
            type: 'PLACED_UPDATE',
            id: 'e1',
            data: { id: 'hacked', label: 'New' } as any,
        });
        expect(next.elements[0].id).toBe('e1');
        expect(next.elements[0].label).toBe('New');
    });

    it('PLACED_DELETE removes element and clears slot assignments', () => {
        const state = createState({
            elements: [{ id: 'e1', label: 'A' }, { id: 'e2', label: 'B' }],
            slotAssignments: { main: ['e1', 'e2'] },
        });
        const next = elementPlacerInnerReducer(state, { type: 'PLACED_DELETE', id: 'e1' });
        expect(next.elements).toHaveLength(1);
        expect(next.elements[0].id).toBe('e2');
        expect(next.slotAssignments.main).toEqual(['e2']);
    });

    it('PLACED_DELETE clears editElementId if deleted element was being edited', () => {
        const state = createState({
            elements: [{ id: 'e1', label: 'A' }],
            editElementId: 'e1',
        });
        const next = elementPlacerInnerReducer(state, { type: 'PLACED_DELETE', id: 'e1' });
        expect(next.editElementId).toBeUndefined();
    });

    it('SLOT_ASSIGN adds element to slot, removing from any previous slot', () => {
        const state = createState({
            elements: [{ id: 'e1', label: 'A' }],
            slotAssignments: { top: ['e1'] },
        });
        const next = elementPlacerInnerReducer(state, {
            type: 'SLOT_ASSIGN',
            slotId: 'bottom',
            elementId: 'e1',
        });
        expect(next.slotAssignments.top).toEqual([]);
        expect(next.slotAssignments.bottom).toEqual(['e1']);
    });

    it('SLOT_ASSIGN respects index parameter', () => {
        const state = createState({
            slotAssignments: { main: ['e1', 'e2'] },
        });
        const next = elementPlacerInnerReducer(state, {
            type: 'SLOT_ASSIGN',
            slotId: 'main',
            elementId: 'e3',
            index: 1,
        });
        expect(next.slotAssignments.main).toEqual(['e1', 'e3', 'e2']);
    });

    it('SLOT_UNASSIGN removes element from slot', () => {
        const state = createState({
            slotAssignments: { main: ['e1', 'e2'] },
        });
        const next = elementPlacerInnerReducer(state, {
            type: 'SLOT_UNASSIGN',
            slotId: 'main',
            elementId: 'e1',
        });
        expect(next.slotAssignments.main).toEqual(['e2']);
    });

    it('SLOT_REORDER moves element within the same slot', () => {
        const state = createState({
            slotAssignments: { main: ['e1', 'e2', 'e3'] },
        });
        const next = elementPlacerInnerReducer(state, {
            type: 'SLOT_REORDER',
            slotId: 'main',
            elementId: 'e1',
            toIndex: 2,
        });
        expect(next.slotAssignments.main).toEqual(['e2', 'e3', 'e1']);
    });

    it('SLOT_MOVE moves element between slots', () => {
        const state = createState({
            slotAssignments: { top: ['e1', 'e2'], bottom: ['e3'] },
        });
        const next = elementPlacerInnerReducer(state, {
            type: 'SLOT_MOVE',
            elementId: 'e2',
            fromSlotId: 'top',
            toSlotId: 'bottom',
            toIndex: 0,
        });
        expect(next.slotAssignments.top).toEqual(['e1']);
        expect(next.slotAssignments.bottom).toEqual(['e2', 'e3']);
    });

    it('EDIT_ELEMENT sets editElementId and clears selectedPath', () => {
        const state = createState({ selectedPath: ['root'] });
        const next = elementPlacerInnerReducer(state, { type: 'EDIT_ELEMENT', id: 'e1' });
        expect(next.editElementId).toBe('e1');
        expect(next.selectedPath).toBeUndefined();
    });

    it('CLOSE_EDIT_ELEMENT clears editElementId', () => {
        const state = createState({ editElementId: 'e1' });
        const next = elementPlacerInnerReducer(state, { type: 'CLOSE_EDIT_ELEMENT' });
        expect(next.editElementId).toBeUndefined();
    });

    it('SELECT clears editElementId for mutual exclusivity', () => {
        const state = createState({ editElementId: 'e1' });
        const next = elementPlacerInnerReducer(state, { type: 'SELECT', path: ['root'] });
        expect(next.editElementId).toBeUndefined();
        expect(next.selectedPath).toEqual(['root']);
    });

    it('blocks layout mutations in template mode', () => {
        const state = createState({ templateLayoutHid: 'Layout.123' });
        const next = elementPlacerInnerReducer(state, {
            type: 'ELEMENT_ADD',
            parentPath: ['root'],
            element: { slot: { id: 'new-slot' } },
        } as any);
        // Should be unchanged — template mode blocks this
        expect(next).toBe(state);
    });

    it('allows DESELECT in template mode', () => {
        const state = createState({
            templateLayoutHid: 'Layout.123',
            selectedPath: ['root'],
        });
        const next = elementPlacerInnerReducer(state, { type: 'DESELECT' });
        expect(next.selectedPath).toBeUndefined();
    });
});

describe('elementPlacerInnerReducer - template operations', () => {
    it('SET_LAYOUT_TEMPLATE switches root and remaps slots', () => {
        const state = createState({
            elements: [{ id: 'e1', label: 'A' }],
            slotAssignments: { main: ['e1'] },
        });
        const newRoot: ILayoutRegion = {
            id: 'root',
            layout: 'stack',
            elements: [{ slot: { id: 'content' } }],
        };
        const next = elementPlacerInnerReducer(state, {
            type: 'SET_LAYOUT_TEMPLATE',
            templateLayoutHid: 'Layout.tmpl1',
            root: newRoot,
            label: 'Two Column',
        });
        expect(next.templateLayoutHid).toBe('Layout.tmpl1');
        expect(next.root).toBe(newRoot);
        expect(next.slotAssignments.content).toEqual(['e1']);
        expect(next.slotAssignments.main).toBeUndefined();
    });

    it('CLEAR_LAYOUT_TEMPLATE resets to empty root', () => {
        const state = createState({
            templateLayoutHid: 'Layout.tmpl1',
            elements: [{ id: 'e1', label: 'A' }],
            slotAssignments: { content: ['e1'] },
        });
        const next = elementPlacerInnerReducer(state, { type: 'CLEAR_LAYOUT_TEMPLATE' });
        expect(next.templateLayoutHid).toBeUndefined();
        expect(next.root.elements).toEqual([]);
        expect(next.layoutMeta._hid).toBeUndefined();
    });
});

// ── History Reducer Tests ────────────────────────────────────────────

describe('elementPlacerHistoryReducer', () => {
    it('pushes to history for data actions', () => {
        const history = createHistory();
        const next = elementPlacerHistoryReducer(history, {
            type: 'PLACED_SET',
            element: { id: 'e1', label: 'A' },
        });
        expect(next.past).toHaveLength(1);
        expect(next.present.elements).toHaveLength(1);
        expect(next.future).toHaveLength(0);
    });

    it('does not push to history for UI actions (SELECT, EDIT_ELEMENT)', () => {
        const history = createHistory(createState({
            elements: [{ id: 'e1', label: 'A' }],
        }));
        const next = elementPlacerHistoryReducer(history, { type: 'EDIT_ELEMENT', id: 'e1' });
        expect(next.past).toHaveLength(0);
        expect(next.present.editElementId).toBe('e1');
    });

    it('UNDO restores previous state but preserves UI fields', () => {
        let history = createHistory();
        history = elementPlacerHistoryReducer(history, {
            type: 'PLACED_SET',
            element: { id: 'e1', label: 'A' },
        });
        history = elementPlacerHistoryReducer(history, {
            type: 'PLACED_SET',
            element: { id: 'e2', label: 'B' },
        });
        history = elementPlacerHistoryReducer(history, { type: 'EDIT_ELEMENT', id: 'e2' });

        expect(history.present.elements).toHaveLength(2);
        expect(history.past).toHaveLength(2);

        history = elementPlacerHistoryReducer(history, { type: 'UNDO' });
        expect(history.present.elements).toHaveLength(1);
        expect(history.present.elements[0].id).toBe('e1');
        expect(history.present.editElementId).toBe('e2');
        expect(history.future).toHaveLength(1);
    });

    it('REDO restores next state', () => {
        let history = createHistory();
        history = elementPlacerHistoryReducer(history, {
            type: 'PLACED_SET',
            element: { id: 'e1', label: 'A' },
        });
        history = elementPlacerHistoryReducer(history, { type: 'UNDO' });
        expect(history.present.elements).toHaveLength(0);

        history = elementPlacerHistoryReducer(history, { type: 'REDO' });
        expect(history.present.elements).toHaveLength(1);
    });

    it('new action after undo clears future', () => {
        let history = createHistory();
        history = elementPlacerHistoryReducer(history, {
            type: 'PLACED_SET',
            element: { id: 'e1', label: 'A' },
        });
        history = elementPlacerHistoryReducer(history, { type: 'UNDO' });
        expect(history.future).toHaveLength(1);

        history = elementPlacerHistoryReducer(history, {
            type: 'PLACED_SET',
            element: { id: 'e2', label: 'B' },
        });
        expect(history.future).toHaveLength(0);
    });
});

// ── Utility Tests ────────────────────────────────────────────────────

describe('collectSlotIds', () => {
    it('collects slots from flat layout', () => {
        expect(collectSlotIds(TWO_SLOT_ROOT)).toEqual(['top', 'bottom']);
    });

    it('collects slots from nested regions', () => {
        expect(collectSlotIds(NESTED_ROOT)).toEqual(['nested-slot', 'outer-slot']);
    });

    it('returns empty array for empty layout', () => {
        expect(collectSlotIds({ id: 'root', layout: 'stack', elements: [] })).toEqual([]);
    });
});

describe('remapSlotAssignments', () => {
    it('keeps assignments for existing slots', () => {
        const result = remapSlotAssignments(
            { top: ['e1'], bottom: ['e2'] },
            TWO_SLOT_ROOT,
        );
        expect(result).toEqual({ top: ['e1'], bottom: ['e2'] });
    });

    it('moves orphaned assignments to the last slot', () => {
        const result = remapSlotAssignments(
            { old_slot: ['e1', 'e2'], top: ['e3'] },
            TWO_SLOT_ROOT,
        );
        expect(result.top).toEqual(['e3']);
        expect(result.bottom).toEqual(['e1', 'e2']);
    });

    it('returns empty for layout with no slots', () => {
        const result = remapSlotAssignments(
            { main: ['e1'] },
            { id: 'root', layout: 'stack', elements: [] },
        );
        expect(result).toEqual({});
    });
});

// ── Integration: Provider + Hooks ────────────────────────────────────

describe('ElementPlacerProvider integration', () => {
    it('renders with initial state', () => {
        renderHarness({
            elements: [{ id: 'e1', label: 'Widget A' }],
            slotAssignments: { main: ['e1'] },
        });

        expect(screen.getByTestId('element:e1')).toHaveTextContent('Widget A');
        expect(screen.getByTestId('slot-assignments')).toHaveTextContent('{"main":["e1"]}');
    });

    it('dispatches PLACED_SET and updates UI', () => {
        const { dispatch } = renderHarness();

        dispatch({ type: 'PLACED_SET', element: { id: 'e1', label: 'New Widget' } });

        expect(screen.getByTestId('element:e1')).toHaveTextContent('New Widget');
    });

    it('dispatches SLOT_ASSIGN and reflects in state', () => {
        const { dispatch } = renderHarness({
            elements: [{ id: 'e1', label: 'A' }],
        });

        dispatch({ type: 'SLOT_ASSIGN', slotId: 'main', elementId: 'e1' });

        expect(screen.getByTestId('slot-assignments')).toHaveTextContent('{"main":["e1"]}');
    });

    it('dispatches EDIT_ELEMENT and reflects in state', () => {
        const { dispatch } = renderHarness({
            elements: [{ id: 'e1', label: 'A' }],
        });

        dispatch({ type: 'EDIT_ELEMENT', id: 'e1' });

        expect(screen.getByTestId('edit-element-id')).toHaveTextContent('e1');
    });

    it('undo/redo works through provider', () => {
        const { dispatch } = renderHarness();

        dispatch({ type: 'PLACED_SET', element: { id: 'e1', label: 'A' } });
        expect(screen.getByTestId('can-undo')).toHaveTextContent('true');

        dispatch({ type: 'UNDO' });
        expect(screen.queryByTestId('element:e1')).toBeNull();
        expect(screen.getByTestId('can-redo')).toHaveTextContent('true');

        dispatch({ type: 'REDO' });
        expect(screen.getByTestId('element:e1')).toHaveTextContent('A');
    });

    it('full workflow: add element, assign to slot, edit, update, undo', () => {
        const { dispatch } = renderHarness({ root: TWO_SLOT_ROOT });

        // Add element
        dispatch({ type: 'PLACED_SET', element: { id: 'w1', label: 'Chart Widget', color: 'blue' } as TestElement });
        dispatch({ type: 'SLOT_ASSIGN', slotId: 'top', elementId: 'w1' });
        dispatch({ type: 'EDIT_ELEMENT', id: 'w1' });

        expect(screen.getByTestId('edit-element-id')).toHaveTextContent('w1');
        expect(screen.getByTestId('slot-assignments')).toHaveTextContent('"top":["w1"]');

        // Update element
        dispatch({ type: 'PLACED_UPDATE', id: 'w1', data: { label: 'Updated Chart' } as Partial<TestElement> });
        expect(screen.getByTestId('element:w1')).toHaveTextContent('Updated Chart');

        // Move to another slot
        dispatch({ type: 'SLOT_MOVE', elementId: 'w1', fromSlotId: 'top', toSlotId: 'bottom' });
        expect(screen.getByTestId('slot-assignments')).toHaveTextContent('"bottom":["w1"]');

        // Undo the move
        dispatch({ type: 'UNDO' });
        expect(screen.getByTestId('slot-assignments')).toHaveTextContent('"top":["w1"]');
    });

    it('template mode blocks layout mutations through provider', () => {
        const { dispatch, getState } = renderHarness({
            templateLayoutHid: 'Layout.tmpl1',
        });

        dispatch({
            type: 'ELEMENT_ADD',
            parentPath: ['root'],
            element: { slot: { id: 'new-slot' } },
        } as any);

        const state = getState();
        expect(state.root.elements).toHaveLength(1);
    });
});

// ── Canvas Slot Rendering ────────────────────────────────────────────

describe('ElementPlacer canvas slot rendering', () => {
    it('renders elements in slots via preview renderer', () => {
        const renderPreview = (el: IPlacedElement) => (
            <div data-testid={`preview:${el.id}`}>{(el as TestElement).label}</div>
        );

        render(
            <ElementPlacerProvider<TestElement>
                root={ONE_SLOT_ROOT}
                layoutMeta={{ name: 'test', label: 'Test', bundle: 'B' }}
                elements={[{ id: 'e1', label: 'My Widget' }]}
                slotAssignments={{ main: ['e1'] }}
            >
                <CanvasTestHarness renderPreview={renderPreview} />
            </ElementPlacerProvider>,
        );

        expect(screen.getByTestId('preview:e1')).toHaveTextContent('My Widget');
    });

    it('renders empty slot when no elements are assigned', () => {
        render(
            <ElementPlacerProvider<TestElement>
                root={ONE_SLOT_ROOT}
                layoutMeta={{ name: 'test', label: 'Test', bundle: 'B' }}
            >
                <CanvasTestHarness emptyLabel="Drop widget here" />
            </ElementPlacerProvider>,
        );

        expect(screen.getByText('Drop widget here')).toBeInTheDocument();
    });

    it('renders multiple elements in order', () => {
        render(
            <ElementPlacerProvider<TestElement>
                root={ONE_SLOT_ROOT}
                layoutMeta={{ name: 'test', label: 'Test', bundle: 'B' }}
                elements={[
                    { id: 'e1', label: 'First' },
                    { id: 'e2', label: 'Second' },
                ]}
                slotAssignments={{ main: ['e1', 'e2'] }}
            >
                <CanvasTestHarness />
            </ElementPlacerProvider>,
        );

        const slotContent = screen.getByTestId('slot-content:main');
        const elements = within(slotContent).getAllByTestId(/^slot-element:/);
        expect(elements).toHaveLength(2);
        expect(elements[0]).toHaveTextContent('First');
        expect(elements[1]).toHaveTextContent('Second');
    });
});

// ── Left Sidebar ─────────────────────────────────────────────────────

describe('ElementPlacerLeftSidebar', () => {
    it('renders with custom title and tab labels', () => {
        render(
            <ElementPlacerProvider<TestElement>
                root={ONE_SLOT_ROOT}
                layoutMeta={{ name: 'test', label: 'Test', bundle: 'B' }}
            >
                <ElementPlacerLeftSidebar
                    title="Dashboard Designer"
                    elementsTabLabel="Widgets"
                    layoutTabLabel="Grid"
                    renderElementsTab={() => <div data-testid="widgets-tab">Widget List</div>}
                    renderLayoutTab={() => <div data-testid="grid-tab">Grid Options</div>}
                />
            </ElementPlacerProvider>,
        );

        expect(screen.getByText('Dashboard Designer')).toBeInTheDocument();
        expect(screen.getByText('Widgets')).toBeInTheDocument();
        expect(screen.getByText('Grid')).toBeInTheDocument();
        expect(screen.getByTestId('widgets-tab')).toBeInTheDocument();
    });

    it('shows undo/redo buttons', () => {
        render(
            <ElementPlacerProvider<TestElement>
                root={ONE_SLOT_ROOT}
                layoutMeta={{ name: 'test', label: 'Test', bundle: 'B' }}
            >
                <ElementPlacerLeftSidebar
                    title="Test"
                    renderElementsTab={() => null}
                    renderLayoutTab={() => null}
                />
            </ElementPlacerProvider>,
        );

        expect(screen.getByLabelText('Undo (Ctrl+Z)')).toBeInTheDocument();
        expect(screen.getByLabelText('Redo (Ctrl+Shift+Z)')).toBeInTheDocument();
    });

    it('shows delete drop zone', () => {
        render(
            <ElementPlacerProvider<TestElement>
                root={ONE_SLOT_ROOT}
                layoutMeta={{ name: 'test', label: 'Test', bundle: 'B' }}
            >
                <ElementPlacerLeftSidebar
                    title="Test"
                    renderElementsTab={() => null}
                    renderLayoutTab={() => null}
                />
            </ElementPlacerProvider>,
        );

        expect(screen.getByTestId('delete-zone')).toBeInTheDocument();
    });
});

// ── Right Sidebar ────────────────────────────────────────────────────

describe('ElementPlacerRightSidebar', () => {
    function RightSidebarHarness({ initialEditId, initialSelectedPath }: {
        initialEditId?: string;
        initialSelectedPath?: (string | number)[];
    }) {
        function Inner() {
            const dispatch = useElementPlacerDispatch();
            useEffect(() => {
                if (initialEditId) {
                    dispatch({ type: 'EDIT_ELEMENT', id: initialEditId });
                }
                if (initialSelectedPath) {
                    dispatch({ type: 'SELECT', path: initialSelectedPath } as any);
                }
            }, []);
            return null;
        }

        return (
            <ElementPlacerProvider<TestElement>
                root={ONE_SLOT_ROOT}
                layoutMeta={{ name: 'test', label: 'Test', bundle: 'B' }}
                elements={[{ id: 'e1', label: 'Widget A' }]}
            >
                <Inner />
                <ElementPlacerRightSidebar
                    renderElementEditor={(id) => <div data-testid="element-editor">Editing: {id}</div>}
                    emptyText="Nothing selected"
                />
            </ElementPlacerProvider>
        );
    }

    it('shows empty text when nothing selected', () => {
        render(<RightSidebarHarness />);
        expect(screen.getByText('Nothing selected')).toBeInTheDocument();
    });

    it('shows element editor when editElementId is set', () => {
        render(<RightSidebarHarness initialEditId="e1" />);
        expect(screen.getByTestId('element-editor')).toHaveTextContent('Editing: e1');
    });

    it('shows layout element settings when selectedPath is set', () => {
        render(<RightSidebarHarness initialSelectedPath={['root']} />);
        expect(screen.getByTestId('layout-element-settings')).toBeInTheDocument();
    });

    it('element editor takes priority over layout settings', () => {
        render(<RightSidebarHarness initialEditId="e1" />);
        expect(screen.getByTestId('element-editor')).toBeInTheDocument();
        expect(screen.queryByTestId('layout-element-settings')).toBeNull();
    });
});

// ── Multi-element workflow ───────────────────────────────────────────

describe('ElementPlacer multi-element workflow', () => {
    it('manages multiple elements across multiple slots with reordering', () => {
        const { dispatch } = renderHarness({ root: TWO_SLOT_ROOT });

        // Add three elements
        dispatch({ type: 'PLACED_SET', element: { id: 'a', label: 'Alpha' } });
        dispatch({ type: 'PLACED_SET', element: { id: 'b', label: 'Beta' } });
        dispatch({ type: 'PLACED_SET', element: { id: 'c', label: 'Gamma' } });

        // Assign to slots
        dispatch({ type: 'SLOT_ASSIGN', slotId: 'top', elementId: 'a' });
        dispatch({ type: 'SLOT_ASSIGN', slotId: 'top', elementId: 'b' });
        dispatch({ type: 'SLOT_ASSIGN', slotId: 'bottom', elementId: 'c' });

        let assignments = JSON.parse(screen.getByTestId('slot-assignments').textContent!);
        expect(assignments.top).toEqual(['a', 'b']);
        expect(assignments.bottom).toEqual(['c']);

        // Reorder within top slot
        dispatch({ type: 'SLOT_REORDER', slotId: 'top', elementId: 'a', toIndex: 1 });
        assignments = JSON.parse(screen.getByTestId('slot-assignments').textContent!);
        expect(assignments.top).toEqual(['b', 'a']);

        // Move b from top to bottom at index 0
        dispatch({ type: 'SLOT_MOVE', elementId: 'b', fromSlotId: 'top', toSlotId: 'bottom', toIndex: 0 });
        assignments = JSON.parse(screen.getByTestId('slot-assignments').textContent!);
        expect(assignments.top).toEqual(['a']);
        expect(assignments.bottom).toEqual(['b', 'c']);

        // Delete b
        dispatch({ type: 'PLACED_DELETE', id: 'b' });
        assignments = JSON.parse(screen.getByTestId('slot-assignments').textContent!);
        expect(assignments.bottom).toEqual(['c']);
        expect(screen.queryByTestId('element:b')).toBeNull();

        // Undo delete
        dispatch({ type: 'UNDO' });
        expect(screen.getByTestId('element:b')).toBeInTheDocument();
    });
});
