import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom';
import React, { useEffect } from 'react';
import { render, act } from '@testing-library/react';
import type { ILayoutRegion } from 'herp-types';

import ElementPlacer, {
    useElementPlacer,
    type ElementPlacerAction,
} from './ElementPlacer';
import { HistoryProvider } from '../history/HistoryProvider';
import {
    LayoutDesignerProvider,
    useLayoutDesignerDispatch,
    type LayoutDesignerAction,
} from '../../layouts/LayoutDesignerContext';

/**
 * @file Basic tests of the ElementPlacer: placing elements into slots, and
 * keeping them in their slots when slots are renamed or inserted. Extend later.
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

interface ApiHandles {
    placerDispatch: (a: ElementPlacerAction) => void;
    layoutDispatch: (a: LayoutDesignerAction) => void;
    placerState: ReturnType<typeof useElementPlacer>['state'];
}

function ApiBridge({ apiRef }: { apiRef: { current: ApiHandles | null } }) {
    const placer = useElementPlacer();
    const layoutDispatch = useLayoutDesignerDispatch();
    useEffect(() => {
        apiRef.current = {
            placerDispatch: placer.dispatch,
            layoutDispatch,
            placerState: placer.state,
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
});
