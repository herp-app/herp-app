import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom';
import React, { useEffect } from 'react';
import { render, act } from '@testing-library/react';
import type { ILayoutRegion } from 'herp-types';

import ElementPlacer, {
    useElementPlacer,
    type ElementPlacerAction,
} from './ElementPlacer';
import {
    LayoutDesignerProvider,
    useLayoutDesignerDispatch,
    type LayoutDesignerAction,
} from '../layouts/LayoutDesignerContext';

/**
 * Phase-3 seeds. Three tests only — extend later.
 */

const ROOT_ONE_SLOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    elements: [{ slot: { id: 'main' } }],
};

const ROOT_RENAMED_SLOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    elements: [{ slot: { id: 'renamed' } }],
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
        <LayoutDesignerProvider root={initialRoot} name="t" label="T" bundle="Bundle.t">
            <ElementPlacer>
                <ApiBridge apiRef={apiRef} />
            </ElementPlacer>
        </LayoutDesignerProvider>,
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

    it('placer state survives a layout swap (orphaned elements move to last slot)', () => {
        const { placerDispatch, layoutDispatch, getState } = setup();
        placerDispatch({ type: 'PLACED_SET', element: { id: 'e1', label: 'A' } });
        placerDispatch({ type: 'SLOT_ASSIGN', slotId: 'main', elementId: 'e1' });

        // Replace the layout root via the outer LayoutDesigner — the slot id changes.
        layoutDispatch({ type: 'ROOT_UPDATE', root: ROOT_RENAMED_SLOT });

        const s = getState();
        // Element still exists; it moved to the (only) remaining slot.
        expect(s.elements.map((e) => e.id)).toEqual(['e1']);
        expect(s.slotAssignments.renamed).toEqual(['e1']);
        expect(s.slotAssignments.main ?? []).toEqual([]);
    });
});
