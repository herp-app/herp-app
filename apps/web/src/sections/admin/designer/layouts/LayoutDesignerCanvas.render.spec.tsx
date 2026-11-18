import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom';
import React, { useEffect } from 'react';
import { render, act, fireEvent } from '@testing-library/react';
import { DndContext } from '@dnd-kit/core';
import type { ILayoutRegion, ILayoutSidebarRail } from 'herp-types';
import { HistoryProvider } from '../_shared/history/HistoryProvider';
import {
    LayoutDesignerProvider,
    useLayoutDesignerDispatch,
    useLayoutDesignerState,
    type ILayoutDesignerState,
    type LayoutDesignerAction,
} from './LayoutDesignerContext';
import LayoutDesignerCanvas from './LayoutDesignerCanvas';
import { PageAreaTargetProvider } from '../../../../ui/section/PageAreaTargetContext';

/**
 * @file Render specs of the layout designer canvas: view A shows a page area inline in the tree,
 * view B leaves a placeholder in place and portals the frame into the canvas page preview; the
 * canvas never portals into a runtime host's targets around the designer. The layout's sidebar
 * rail is a column right of the root with its sections and their slots; a click selects it; a rail
 * that is switched off is an "off" tab; a canvas of an embedded layout shows none.
 */

const ROOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    elements: [
        { heading: { id: 'h-1', props: { text: 'Main', level: 2 } } },
        { pageArea: { id: 'meta-1', props: { area: 'headerMeta', region: { id: 'meta-region', layout: 'stack', elements: [{ heading: { id: 'h-2', props: { text: 'Side', level: 3 } } }] } } } },
    ],
};

const RAIL: ILayoutSidebarRail = {
    enabled: true,
    sections: [{ id: 'timeline', label: 'Activity', icon: 'history' }, { id: 'documents', label: 'Documents' }],
};

function Bridge({ dispatchRef, stateRef }: {
    dispatchRef: { current: ((a: LayoutDesignerAction) => void) | null };
    stateRef: { current: ILayoutDesignerState | null };
}) {
    const dispatch = useLayoutDesignerDispatch();
    const state = useLayoutDesignerState();
    useEffect(() => { dispatchRef.current = dispatch; });
    stateRef.current = state;
    return null;
}

function setup(options: { outerMeta?: HTMLElement; sidebarRail?: ILayoutSidebarRail; embedded?: boolean } = {}) {
    const dispatchRef: { current: ((a: LayoutDesignerAction) => void) | null } = { current: null };
    const stateRef: { current: ILayoutDesignerState | null } = { current: null };
    const canvas = (
        <HistoryProvider>
            <LayoutDesignerProvider root={ROOT} sidebarRail={options.sidebarRail} name="t" label="T" bundle="Bundle.t">
                <DndContext>
                    <Bridge dispatchRef={dispatchRef} stateRef={stateRef} />
                    <LayoutDesignerCanvas sidebarRail={!options.embedded} />
                </DndContext>
            </LayoutDesignerProvider>
        </HistoryProvider>
    );
    const view = render(options.outerMeta ? <PageAreaTargetProvider value={{ headerMeta: options.outerMeta }}>{canvas}</PageAreaTargetProvider> : canvas);
    const dispatch = (a: LayoutDesignerAction) => act(() => dispatchRef.current?.(a));
    return { ...view, dispatch, stateRef };
}

describe('LayoutDesignerCanvas page areas', () => {
    it('view A renders the page area inline, even inside a runtime host with a target', () => {
        const outerMeta = document.createElement('div');
        document.body.appendChild(outerMeta);
        const { container } = setup({ outerMeta });
        const frame = container.querySelector('[data-page-area="headerMeta"]');
        expect(frame).not.toBeNull();
        expect(frame).toHaveTextContent('Page area · Header meta line');
        expect(frame).toHaveTextContent('Side');
        expect(outerMeta).toBeEmptyDOMElement();
        outerMeta.remove();
    });

    it('view B portals the frame into the canvas page preview and leaves a placeholder', () => {
        const { container, dispatch } = setup();
        dispatch({ type: 'TOGGLE_PAGE_AREA_PREVIEW' });
        const frames = container.querySelectorAll('[data-page-area="headerMeta"]');
        expect(frames).toHaveLength(1);
        const frame = frames[0];
        // The frame sits in the page preview's meta line, not inside the main column.
        expect(frame.parentElement?.className).toMatch(/pageFrameMeta/);
        expect(frame).toHaveTextContent('Side');

        dispatch({ type: 'TOGGLE_PAGE_AREA_PREVIEW' });
        expect(container.querySelector('[data-page-area="headerMeta"]')?.parentElement?.className ?? '').not.toMatch(/pageFrameMeta/);
    });
});

describe('LayoutDesignerCanvas sidebar rail', () => {
    it('shows the sections of an enabled rail with their slots and selects the rail on click', () => {
        const { getByText, stateRef } = setup({ sidebarRail: RAIL });
        expect(getByText('Activity')).toBeInTheDocument();
        expect(getByText('Documents')).toBeInTheDocument();
        expect(getByText('slot:timeline')).toBeInTheDocument();
        act(() => { fireEvent.click(getByText('Sidebar rail')); });
        expect(stateRef.current?.selectedPath).toEqual(['sidebarRail']);
    });

    it('shows an "off" tab for a layout without a rail, which selects the rail settings', () => {
        const { getByText, queryByText, stateRef } = setup();
        expect(queryByText('Activity')).toBeNull();
        act(() => { fireEvent.click(getByText('Sidebar rail · off')); });
        expect(stateRef.current?.selectedPath).toEqual(['sidebarRail']);
    });

    it('keeps the sections of a rail that is switched off out of the canvas', () => {
        const { queryByText, getByText } = setup({ sidebarRail: { ...RAIL, enabled: false } });
        expect(queryByText('Activity')).toBeNull();
        expect(getByText('Sidebar rail · off')).toBeInTheDocument();
    });

    it('shows no rail on the canvas of an embedded layout', () => {
        const { queryByText } = setup({ sidebarRail: RAIL, embedded: true });
        expect(queryByText('Activity')).toBeNull();
        expect(queryByText('Sidebar rail')).toBeNull();
    });

    it('updates the rail through SIDEBAR_RAIL_UPDATE and ignores a remove of the rail path', () => {
        const { dispatch, stateRef, getByText } = setup({ sidebarRail: RAIL });
        dispatch({ type: 'SIDEBAR_RAIL_UPDATE', sidebarRail: { enabled: true, sections: [{ id: 'notes', label: 'Notes' }] } });
        expect(getByText('Notes')).toBeInTheDocument();
        dispatch({ type: 'ELEMENT_REMOVE', path: ['sidebarRail'] });
        expect(stateRef.current?.sidebarRail?.sections).toEqual([{ id: 'notes', label: 'Notes' }]);
        expect(stateRef.current?.root.elements).toHaveLength(2);
    });
});
