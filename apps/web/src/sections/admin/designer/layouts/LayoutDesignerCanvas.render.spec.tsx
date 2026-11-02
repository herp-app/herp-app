import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom';
import React, { useEffect } from 'react';
import { render, act } from '@testing-library/react';
import { DndContext } from '@dnd-kit/core';
import type { ILayoutRegion } from 'herp-types';
import { HistoryProvider } from '../_shared/history/HistoryProvider';
import { LayoutDesignerProvider, useLayoutDesignerDispatch, type LayoutDesignerAction } from './LayoutDesignerContext';
import LayoutDesignerCanvas from './LayoutDesignerCanvas';
import { PageAreaTargetProvider } from '../../../../ui/section/PageAreaTargetContext';

/**
 * @file Render specs of the layout designer canvas's page areas: view A shows a page area inline
 * in the tree, view B leaves a placeholder in place and portals the frame into the canvas page
 * preview; the canvas never portals into a runtime host's targets around the designer.
 */

const ROOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    elements: [
        { heading: { id: 'h-1', props: { text: 'Main', level: 2 } } },
        { pageArea: { id: 'rail-1', props: { area: 'rail', region: { id: 'rail-region', layout: 'stack', elements: [{ heading: { id: 'h-2', props: { text: 'Side', level: 3 } } }] } } } },
    ],
};

function DispatchBridge({ dispatchRef }: { dispatchRef: { current: ((a: LayoutDesignerAction) => void) | null } }) {
    const dispatch = useLayoutDesignerDispatch();
    useEffect(() => { dispatchRef.current = dispatch; });
    return null;
}

function setup(outerRail?: HTMLElement) {
    const dispatchRef: { current: ((a: LayoutDesignerAction) => void) | null } = { current: null };
    const canvas = (
        <HistoryProvider>
            <LayoutDesignerProvider root={ROOT} name="t" label="T" bundle="Bundle.t">
                <DndContext>
                    <DispatchBridge dispatchRef={dispatchRef} />
                    <LayoutDesignerCanvas />
                </DndContext>
            </LayoutDesignerProvider>
        </HistoryProvider>
    );
    const view = render(outerRail ? <PageAreaTargetProvider value={{ rail: outerRail }}>{canvas}</PageAreaTargetProvider> : canvas);
    const dispatch = (a: LayoutDesignerAction) => act(() => dispatchRef.current?.(a));
    return { ...view, dispatch };
}

describe('LayoutDesignerCanvas page areas', () => {
    it('view A renders the page area inline, even inside a runtime host with a rail', () => {
        const outerRail = document.createElement('div');
        document.body.appendChild(outerRail);
        const { container } = setup(outerRail);
        const frame = container.querySelector('[data-page-area="rail"]');
        expect(frame).not.toBeNull();
        expect(frame).toHaveTextContent('Page area · Rail');
        expect(frame).toHaveTextContent('Side');
        expect(outerRail).toBeEmptyDOMElement();
        outerRail.remove();
    });

    it('view B portals the frame into the canvas rail and leaves a placeholder', () => {
        const { container, dispatch } = setup();
        dispatch({ type: 'TOGGLE_PAGE_AREA_PREVIEW' });
        const frames = container.querySelectorAll('[data-page-area="rail"]');
        expect(frames).toHaveLength(1);
        const frame = frames[0];
        // The frame sits in the page preview's rail column, not inside the main column.
        expect(frame.parentElement?.className).toMatch(/pageFrameRail/);
        expect(frame).toHaveTextContent('Side');

        dispatch({ type: 'TOGGLE_PAGE_AREA_PREVIEW' });
        expect(container.querySelector('[data-page-area="rail"]')?.parentElement?.className ?? '').not.toMatch(/pageFrameRail/);
    });
});
