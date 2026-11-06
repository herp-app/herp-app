import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom';
import React, { useEffect } from 'react';
import { render, act } from '@testing-library/react';
import type { ILayoutRegion } from 'herp-types';

import { DesignerSave } from '../save/DesignerSave';
import { HistoryProvider } from '../history/HistoryProvider';
import { LayoutDesignerSync } from './LayoutDesigner';
import {
    LayoutDesignerProvider,
    useLayoutDesignerDispatch,
    type LayoutDesignerAction,
} from '../../layouts/LayoutDesignerContext';

/**
 * @file Basic tests of `LayoutDesignerSync`, which pushes layout changes into
 * DesignerSave. Only three for now, extend later.
 *
 * The full LayoutDesigner mounts canvas + sidebars + DnD; we don't need that
 * here. Driving the reducer directly via `useLayoutDesignerDispatch` exercises
 * `LayoutDesignerSync`, the part under test.
 */

const ROOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    elements: [{ slot: { id: 'main' } }],
};

function DispatchHarness({ dispatchRef }: { dispatchRef: React.MutableRefObject<((a: LayoutDesignerAction) => void) | null> }) {
    const dispatch = useLayoutDesignerDispatch();
    useEffect(() => {
        dispatchRef.current = dispatch;
    });
    return null;
}

function setup(props: { isNew?: boolean; initialHid?: string; onChange?: (changes: unknown[]) => void }) {
    const dispatchRef: React.MutableRefObject<((a: LayoutDesignerAction) => void) | null> = { current: null };
    render(
        <DesignerSave dryRun onChange={props.onChange}>
            <HistoryProvider>
                <LayoutDesignerProvider root={ROOT} name="t" label="T" bundle="Bundle.t">
                    <LayoutDesignerSync isNew={!!props.isNew} initialHid={props.initialHid} />
                    <DispatchHarness dispatchRef={dispatchRef} />
                </LayoutDesignerProvider>
            </HistoryProvider>
        </DesignerSave>,
    );
    return {
        dispatch: (action: LayoutDesignerAction) => act(() => dispatchRef.current!(action)),
    };
}

describe('LayoutDesignerSync', () => {
    it('renders without crashing inside DesignerSave', () => {
        setup({ isNew: false, initialHid: 'Layout.123' });
    });

    it('pushes an update op when an element is added', async () => {
        const onChange = vi.fn();
        const { dispatch } = setup({ initialHid: 'Layout.123', onChange });
        dispatch({
            type: 'ELEMENT_ADD',
            parentPath: ['root'],
            element: { slot: { id: 'extra' } },
        });
        await act(() => Promise.resolve());
        const last = onChange.mock.calls.at(-1)?.[0] as Array<{ type: string; op: { kind: string; hid?: string } }>;
        expect(last).toBeDefined();
        expect(last[0]).toMatchObject({ type: 'layout', op: { kind: 'update', hid: 'Layout.123' } });
    });

    it('does NOT push when only selection changes', async () => {
        const onChange = vi.fn();
        const { dispatch } = setup({ initialHid: 'Layout.123', onChange });
        dispatch({ type: 'SELECT', path: ['root', 'elements', 0] });
        await act(() => Promise.resolve());
        expect(onChange).not.toHaveBeenCalled();
    });
});
