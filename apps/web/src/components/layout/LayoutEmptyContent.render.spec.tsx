import type { ILayoutConfiguration, LayoutField } from 'herp-types';
import '@testing-library/jest-dom';
import { useEffect } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '../../../test/util/test-utils';
import Layout, { type ILayoutHostElement } from './Layout';
import { useLayoutEmptyContent } from './LayoutEmptyContent';

/**
 * @file Render specs of content that reports itself empty (an embedded view): where the layout
 * hides its empty fields the placement is hidden (still mounted), its fieldset shows only its
 * header with "+1 empty", and it comes back when it reports entries; where the layout hides nothing
 * (a form) it always shows. Hiding and showing must never mount the view again: a view that is
 * mounted again starts without data, reports "not empty", and the layout would flip for ever.
 */

vi.mock('../translation/Translation', () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string, values?: Record<string, unknown>) =>
        Object.entries(values ?? {}).reduce((text, [key, value]) => text.replace(key, String(value)), input),
}));

const state = vi.hoisted(() => ({ empty: true, mounts: 0, set: undefined as undefined | ((empty: boolean) => void) }));

// The embedded view: reports what the spec says and exposes its report function.
vi.mock('./LayoutView', () => ({
    default: function FakeView() {
        const content = useLayoutEmptyContent();
        const setEmpty = content?.setEmpty;
        useEffect(() => { state.mounts += 1; }, []);
        useEffect(() => {
            state.set = setEmpty;
            setEmpty?.(state.empty);
        }, [setEmpty]);
        return <span data-testid="view">rows</span>;
    },
}));

const FIELD_HID = 'Field__string.6a1f00000000000000000060';

const configuration: LayoutField = [{
    layout: {
        _hid: 'Layout.6a1f00000000000000000061', type: 'layout', bundle: '', name: 'l', label: 'l',
        root: { id: 'root', layout: 'stack', elements: [
            { slot: { id: 'main' } },
            { fieldset: { id: 'fs', props: { label: 'Variants', variant: 'card', collapsible: true, region: { id: 'r', layout: 'stack', elements: [{ slot: { id: 'list' } }] } } } },
        ] },
    },
    slots: [
        { slotId: 'main', element: { field: { fieldReference: FIELD_HID } } },
        { slotId: 'list', element: { view: { viewReference: 'View.6a1f00000000000000000062' } } },
    ],
} as unknown as ILayoutConfiguration];

const ELEMENTS: ILayoutHostElement[] = [{ hid: FIELD_HID, key: 'main', component: <span>main</span> }];

beforeEach(() => {
    state.empty = true;
    state.mounts = 0;
    state.set = undefined;
    localStorage.clear();
});

describe('LayoutEmptyContent', () => {
    it('hides a view without entries where the layout hides empty fields, and counts it', () => {
        render(<Layout configuration={configuration} elements={ELEMENTS} host="display" hideEmpty />);
        expect(screen.getByTestId('view')).not.toBeVisible();
        expect(screen.getByTestId('empty-fields-count')).toHaveTextContent('+1 empty');
        expect(screen.getByText('Variants')).toBeVisible();
    });

    it('shows the view again when it reports entries', () => {
        render(<Layout configuration={configuration} elements={ELEMENTS} host="display" hideEmpty />);
        act(() => { state.empty = false; state.set?.(false); });
        expect(screen.getByTestId('view')).toBeVisible();
        expect(screen.queryByTestId('empty-fields-count')).toBeNull();
    });

    it('keeps the view mounted while it hides it and shows it again', () => {
        render(<Layout configuration={configuration} elements={ELEMENTS} host="display" hideEmpty />);
        expect(screen.getByTestId('view')).not.toBeVisible();
        expect(state.mounts).toBe(1);
        act(() => { state.empty = false; state.set?.(false); });
        expect(screen.getByTestId('view')).toBeVisible();
        expect(state.mounts).toBe(1);
    });

    it('always shows the view where the layout hides nothing', () => {
        render(<Layout configuration={configuration} elements={ELEMENTS} host="form" />);
        expect(screen.getByTestId('view')).toBeVisible();
        expect(screen.queryByTestId('empty-fields-count')).toBeNull();
    });
});
