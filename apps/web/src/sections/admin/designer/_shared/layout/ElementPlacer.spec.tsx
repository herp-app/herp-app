import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom';
import React, { useEffect } from 'react';
import { render, act } from '@testing-library/react';
import type { ILayoutRegion } from 'herp-types';

import ElementPlacer, {
    useElementPlacer,
    type ElementPlacerAction,
} from './ElementPlacer';
import { HistoryProvider, useHistory } from '../history/HistoryProvider';
import {
    LayoutDesignerProvider,
    useLayoutDesignerDispatch,
    useLayoutDesignerState,
    type ILayoutDesignerContextState,
    type LayoutDesignerAction,
} from '../../layouts/LayoutDesignerContext';

/**
 * @file Specs of the element placer inside the layout designer provider: placing elements into
 * slots, and keeping placements in their slots when the layout changes (slot renames, inserted
 * slots, slots inside a page area moved within the root), plus the session-only page-area
 * preview flag surviving the central undo. A placed card keeps its content under its inner slot
 * (`<card id>/content`) through layout changes, a deleted card leaves its content in its place, and
 * a card never goes into a card. Placed tabs keep their content per tab (`<tabs id>/<tab id>`); the
 * content of a removed tab goes to the first tab left, or to the place of the tabs without a tab.
 */

const ROOT_ONE_SLOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    elements: [{ slot: { id: 'main' } }],
};

const ROOT_THREE_SLOTS: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    elements: [
        { slot: { id: 'a' } },
        { slot: { id: 'b' } },
        { slot: { id: 'c' } },
    ],
};

const ROOT_THREE_RENAMED_FIRST: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    elements: [
        { slot: { id: 'renamed-a' } }, // rename of 'a' (NOT the last slot)
        { slot: { id: 'b' } },
        { slot: { id: 'c' } },
    ],
};

const ROOT_THREE_WITH_INSERT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    elements: [
        { slot: { id: 'a' } },
        { slot: { id: 'inserted' } }, // new slot in the middle — shifts b/c paths
        { slot: { id: 'b' } },
        { slot: { id: 'c' } },
    ],
};

/** A header media page area holding slot `side`, after the `main` slot. */
const ROOT_WITH_MEDIA: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    elements: [
        { slot: { id: 'main' } },
        { pageArea: { id: 'media-1', props: { area: 'headerMedia', region: { id: 'media-region', layout: 'stack', elements: [{ slot: { id: 'side' } }] } } } },
    ],
};

/** The same layout with the header media moved before `main` (the `side` slot's path shifts). */
const ROOT_WITH_MEDIA_FIRST: ILayoutRegion = {
    ...ROOT_WITH_MEDIA,
    elements: [ROOT_WITH_MEDIA.elements[1], ROOT_WITH_MEDIA.elements[0]],
};

/** The same layout with the slot inside the header media renamed `side` → `aside`. */
const ROOT_WITH_MEDIA_RENAMED: ILayoutRegion = {
    ...ROOT_WITH_MEDIA,
    elements: [
        ROOT_WITH_MEDIA.elements[0],
        { pageArea: { id: 'media-1', props: { area: 'headerMedia', region: { id: 'media-region', layout: 'stack', elements: [{ slot: { id: 'aside' } }] } } } },
    ],
};

interface ApiHandles {
    placerDispatch: (a: ElementPlacerAction) => void;
    layoutDispatch: (a: LayoutDesignerAction) => void;
    placerState: ReturnType<typeof useElementPlacer>['state'];
    layoutState: ILayoutDesignerContextState;
    undo: () => void;
}

function ApiBridge({ apiRef }: { apiRef: { current: ApiHandles | null } }) {
    const placer = useElementPlacer();
    const layoutDispatch = useLayoutDesignerDispatch();
    const layoutState = useLayoutDesignerState();
    const history = useHistory();
    useEffect(() => {
        apiRef.current = {
            placerDispatch: placer.dispatch,
            layoutDispatch,
            placerState: placer.state,
            layoutState,
            undo: history.undo,
        };
    });
    return null;
}

function setup(initialRoot: ILayoutRegion = ROOT_ONE_SLOT) {
    const apiRef: { current: ApiHandles | null } = { current: null };
    render(
        <HistoryProvider>
            <LayoutDesignerProvider root={initialRoot} name="t" label="T" bundle="Bundle.t">
                <ElementPlacer>
                    <ApiBridge apiRef={apiRef} />
                </ElementPlacer>
            </LayoutDesignerProvider>
        </HistoryProvider>,
    );
    const get = () => {
        if (!apiRef.current) throw new Error('not mounted');
        return apiRef.current;
    };
    return {
        placerDispatch: (a: ElementPlacerAction) => act(() => get().placerDispatch(a)),
        layoutDispatch: (a: LayoutDesignerAction) => act(() => get().layoutDispatch(a)),
        getState: () => get().placerState,
        getLayoutState: () => get().layoutState,
        undo: () => act(() => get().undo()),
    };
}

describe('ElementPlacer', () => {
    it('renders without crashing inside LayoutDesignerProvider', () => {
        setup();
    });

    it('PLACED_SET + SLOT_ASSIGN puts an element into the slot', () => {
        const { placerDispatch, getState } = setup();
        placerDispatch({ type: 'PLACED_SET', element: { id: 'e1', label: 'A' } });
        placerDispatch({ type: 'SLOT_ASSIGN', slotId: 'main', elementId: 'e1' });
        const s = getState();
        expect(s.elements).toHaveLength(1);
        expect(s.slotAssignments.main).toEqual(['e1']);
    });

    it('renaming a slot keeps placed elements in that slot (not the last)', () => {
        const { placerDispatch, layoutDispatch, getState } = setup(ROOT_THREE_SLOTS);
        placerDispatch({ type: 'PLACED_SET', element: { id: 'e1', label: 'A' } });
        placerDispatch({ type: 'SLOT_ASSIGN', slotId: 'a', elementId: 'e1' });

        // Rename slot 'a' (the FIRST, not last). Path-based diff detects the
        // rename; without it the element would fall through to slot 'c' (last).
        layoutDispatch({ type: 'ROOT_UPDATE', root: ROOT_THREE_RENAMED_FIRST });

        const s = getState();
        expect(s.elements.map((e) => e.id)).toEqual(['e1']);
        expect(s.slotAssignments['renamed-a']).toEqual(['e1']);
        expect(s.slotAssignments.c ?? []).toEqual([]);
    });

    it('inserting a slot in the middle keeps elements in their original slots', () => {
        const { placerDispatch, layoutDispatch, getState } = setup(ROOT_THREE_SLOTS);
        placerDispatch({ type: 'PLACED_SET', element: { id: 'e1', label: 'A' } });
        placerDispatch({ type: 'SLOT_ASSIGN', slotId: 'b', elementId: 'e1' });

        // Insert a new slot before 'b'. The path shift must NOT be read as a
        // rename b→inserted — 'b' still exists, its elements stay on 'b'.
        layoutDispatch({ type: 'ROOT_UPDATE', root: ROOT_THREE_WITH_INSERT });

        const s = getState();
        expect(s.slotAssignments.b).toEqual(['e1']);
        expect(s.slotAssignments.inserted ?? []).toEqual([]);
    });

    it('a slot inside a page area keeps its placements when the page area moves', () => {
        const { placerDispatch, layoutDispatch, getState } = setup(ROOT_WITH_MEDIA);
        placerDispatch({ type: 'PLACED_SET', element: { id: 'e1', label: 'A' } });
        placerDispatch({ type: 'SLOT_ASSIGN', slotId: 'side', elementId: 'e1' });

        // REMAP_SLOTS must find `side` inside the page area; a walker without the
        // pageArea branch would drop it onto `main` (the last slot it sees).
        layoutDispatch({ type: 'ROOT_UPDATE', root: ROOT_WITH_MEDIA_FIRST });

        const s = getState();
        expect(s.slotAssignments.side).toEqual(['e1']);
        expect(s.slotAssignments.main ?? []).toEqual([]);
    });

    it('renaming a slot inside a page area moves its placements to the new id', () => {
        const { placerDispatch, layoutDispatch, getState } = setup(ROOT_WITH_MEDIA);
        placerDispatch({ type: 'PLACED_SET', element: { id: 'e1', label: 'A' } });
        placerDispatch({ type: 'SLOT_ASSIGN', slotId: 'side', elementId: 'e1' });

        layoutDispatch({ type: 'ROOT_UPDATE', root: ROOT_WITH_MEDIA_RENAMED });

        const s = getState();
        expect(s.slotAssignments.aside).toEqual(['e1']);
        expect(s.slotAssignments.main ?? []).toEqual([]);
    });

    it('the page-area preview flag is session state: no history entry, kept on undo', () => {
        const { layoutDispatch, getLayoutState, undo } = setup(ROOT_WITH_MEDIA);
        layoutDispatch({ type: 'TOGGLE_PAGE_AREA_PREVIEW' });
        expect(getLayoutState().pageAreaPreview).toBe(true);

        layoutDispatch({ type: 'ELEMENT_ADD', parentPath: ['root'], element: { slot: { id: 'extra' } } });
        expect(getLayoutState().root.elements).toHaveLength(3);
        undo();

        expect(getLayoutState().root.elements).toHaveLength(2);
        expect(getLayoutState().pageAreaPreview).toBe(true);
    });
});

describe('ElementPlacer: placed cards', () => {
    const CARD = 'Item.6526b7e0f1c2a3b4c5d6e7d1';
    const INNER = `${CARD}/content`;
    const card = (id: string, itemHid: string) => ({ id, itemHid, element: { fieldset: { label: 'Card', variant: 'card' } } });

    function withCard(root: ILayoutRegion = ROOT_THREE_SLOTS) {
        const api = setup(root);
        api.placerDispatch({ type: 'PLACED_SET', element: { id: 'x', label: 'X' } });
        api.placerDispatch({ type: 'PLACED_SET', element: card('card', CARD) });
        api.placerDispatch({ type: 'PLACED_SET', element: { id: 'y', label: 'Y' } });
        api.placerDispatch({ type: 'PLACED_SET', element: { id: 'e1', label: 'E1' } });
        api.placerDispatch({ type: 'PLACED_SET', element: { id: 'e2', label: 'E2' } });
        api.placerDispatch({ type: 'SLOT_ASSIGN', slotId: 'a', elementId: 'x' });
        api.placerDispatch({ type: 'SLOT_ASSIGN', slotId: 'a', elementId: 'card' });
        api.placerDispatch({ type: 'SLOT_ASSIGN', slotId: 'a', elementId: 'y' });
        api.placerDispatch({ type: 'SLOT_ASSIGN', slotId: INNER, elementId: 'e1' });
        api.placerDispatch({ type: 'SLOT_ASSIGN', slotId: INNER, elementId: 'e2' });
        return api;
    }

    it('keeps the content of a card when the layout changes', () => {
        const { layoutDispatch, getState } = withCard();
        layoutDispatch({ type: 'ROOT_UPDATE', root: ROOT_THREE_RENAMED_FIRST });
        const s = getState();
        expect(s.slotAssignments[INNER]).toEqual(['e1', 'e2']);
        expect(s.slotAssignments['renamed-a']).toEqual(['x', 'card', 'y']);
    });

    it('leaves the content of a deleted card in its place', () => {
        const { placerDispatch, getState } = withCard();
        placerDispatch({ type: 'PLACED_DELETE', id: 'card' });
        const s = getState();
        expect(s.slotAssignments.a).toEqual(['x', 'e1', 'e2', 'y']);
        expect(s.slotAssignments[INNER]).toBeUndefined();
        expect(s.elements.map((e) => e.id)).toEqual(['x', 'y', 'e1', 'e2']);
    });

    it('does not put a card into a card', () => {
        const { placerDispatch, getState } = withCard();
        placerDispatch({ type: 'PLACED_SET', element: card('card2', 'Item.6526b7e0f1c2a3b4c5d6e7d2') });
        placerDispatch({ type: 'SLOT_ASSIGN', slotId: 'b', elementId: 'card2' });
        placerDispatch({ type: 'SLOT_ASSIGN', slotId: INNER, elementId: 'card2' });
        placerDispatch({ type: 'SLOT_MOVE', elementId: 'card2', fromSlotId: 'b', toSlotId: INNER });
        const s = getState();
        expect(s.slotAssignments.b).toEqual(['card2']);
        expect(s.slotAssignments[INNER]).toEqual(['e1', 'e2']);
    });

    it('does not put a card into its own content', () => {
        const { placerDispatch, getState } = withCard();
        placerDispatch({ type: 'SLOT_MOVE', elementId: 'card', fromSlotId: 'a', toSlotId: INNER });
        expect(getState().slotAssignments.a).toEqual(['x', 'card', 'y']);
    });
});

describe('ElementPlacer: placed tabs', () => {
    const TABS = 'Item.6526b7e0f1c2a3b4c5d6e7e1';
    const SALES = `${TABS}/sales`;
    const PURCHASE = `${TABS}/purchase`;
    const tabsElement = (tabs: Array<{ id: string; label: string }>) => ({ tabs: { tabs } });
    const BOTH = [{ id: 'sales', label: 'Sales' }, { id: 'purchase', label: 'Purchase' }];

    function withTabs() {
        const api = setup(ROOT_THREE_SLOTS);
        api.placerDispatch({ type: 'PLACED_SET', element: { id: 'x', label: 'X' } });
        api.placerDispatch({ type: 'PLACED_SET', element: { id: 'tabs', itemHid: TABS, element: tabsElement(BOTH) } });
        api.placerDispatch({ type: 'PLACED_SET', element: { id: 'y', label: 'Y' } });
        api.placerDispatch({ type: 'PLACED_SET', element: { id: 'e1', label: 'E1' } });
        api.placerDispatch({ type: 'PLACED_SET', element: { id: 'e2', label: 'E2' } });
        api.placerDispatch({ type: 'SLOT_ASSIGN', slotId: 'a', elementId: 'x' });
        api.placerDispatch({ type: 'SLOT_ASSIGN', slotId: 'a', elementId: 'tabs' });
        api.placerDispatch({ type: 'SLOT_ASSIGN', slotId: 'a', elementId: 'y' });
        api.placerDispatch({ type: 'SLOT_ASSIGN', slotId: SALES, elementId: 'e1' });
        api.placerDispatch({ type: 'SLOT_ASSIGN', slotId: PURCHASE, elementId: 'e2' });
        return api;
    }

    it('puts elements into each tab', () => {
        const s = withTabs().getState();
        expect(s.slotAssignments[SALES]).toEqual(['e1']);
        expect(s.slotAssignments[PURCHASE]).toEqual(['e2']);
    });

    it('moves the content of a removed tab to the end of the first tab left', () => {
        const { placerDispatch, getState } = withTabs();
        placerDispatch({ type: 'PLACED_UPDATE', id: 'tabs', data: { element: tabsElement([BOTH[1]]) } });
        const s = getState();
        expect(s.slotAssignments[PURCHASE]).toEqual(['e2', 'e1']);
        expect(s.slotAssignments[SALES]).toBeUndefined();
    });

    it('leaves the content in the place of the tabs when the last tab is removed', () => {
        const { placerDispatch, getState } = withTabs();
        placerDispatch({ type: 'PLACED_UPDATE', id: 'tabs', data: { element: tabsElement([]) } });
        const s = getState();
        expect(s.slotAssignments.a).toEqual(['x', 'tabs', 'e1', 'e2', 'y']);
        expect(s.slotAssignments[SALES]).toBeUndefined();
        expect(s.slotAssignments[PURCHASE]).toBeUndefined();
    });

    it('leaves the content of all tabs in their place when the tabs are deleted', () => {
        const { placerDispatch, getState } = withTabs();
        placerDispatch({ type: 'PLACED_DELETE', id: 'tabs' });
        expect(getState().slotAssignments.a).toEqual(['x', 'e1', 'e2', 'y']);
    });

    it('puts no card and no tabs into a tab', () => {
        const { placerDispatch, getState } = withTabs();
        placerDispatch({ type: 'PLACED_SET', element: { id: 'card', itemHid: 'Item.6526b7e0f1c2a3b4c5d6e7e2', element: { fieldset: { label: 'Card' } } } });
        placerDispatch({ type: 'SLOT_ASSIGN', slotId: SALES, elementId: 'card' });
        placerDispatch({ type: 'SLOT_ASSIGN', slotId: SALES, elementId: 'tabs' });
        const s = getState();
        expect(s.slotAssignments[SALES]).toEqual(['e1']);
        expect(s.slotAssignments.a).toEqual(['x', 'tabs', 'y']);
    });
});
