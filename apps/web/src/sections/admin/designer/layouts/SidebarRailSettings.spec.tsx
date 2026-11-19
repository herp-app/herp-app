import type { IValues } from 'herp-types';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useEffect } from 'react';
import type { ILayoutRegion, ILayoutSidebarRail } from 'herp-types';

/**
 * @file Specs that the sidebar rail settings never show a stale state: switching the rail on for the
 * first time fills the form with the activity section (so the next edit keeps it), and an undo
 * fills the form with the undone state (so the next edit does not write the undone one back). The
 * Form is a stand-in that, like the real one, takes its values on mount and on a new `resetSignal`
 * only, and otherwise shows what the user entered.
 */

vi.mock('../../../../components/translation/Translation', () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
vi.mock('../../../../utils/useConfiguration', () => ({
    default: () => ({ data: { sidebarRail: { enabled: { fieldType: 'boolean' } } } }),
}));

type FormProps = { values: IValues; resetSignal?: number; onChange: (values: IValues) => void };
const form = vi.hoisted(() => ({
    shown: null as Record<string, unknown> | null,
    seededAt: undefined as number | undefined,
    onChange: null as ((values: IValues) => void) | null,
}));
vi.mock('../../../../components/forms/Form', () => ({
    default: (props: FormProps) => {
        if (form.shown === null || form.seededAt !== props.resetSignal) {
            form.shown = props.values as unknown as Record<string, unknown>;
            form.seededAt = props.resetSignal;
        }
        form.onChange = props.onChange;
        return null;
    },
}));

const { HistoryProvider, useHistory } = await import('../_shared/history/HistoryProvider');
const { LayoutDesignerProvider, useLayoutDesignerState } = await import('./LayoutDesignerContext');
const { default: SidebarRailSettings } = await import('./SidebarRailSettings');

type State = ReturnType<typeof useLayoutDesignerState>;

const ROOT: ILayoutRegion = { id: 'root', layout: 'stack', elements: [] };

/** Hands the designer state and the central undo to the test. */
function Bridge({ state, undo }: { state: { current: State | null }; undo: { current: (() => void) | null } }) {
    const current = useLayoutDesignerState();
    const history = useHistory();
    state.current = current;
    useEffect(() => { undo.current = history.undo; });
    return null;
}

function setup(sidebarRail?: ILayoutSidebarRail) {
    const state: { current: State | null } = { current: null };
    const undo: { current: (() => void) | null } = { current: null };
    render(<HistoryProvider>
        <LayoutDesignerProvider root={ROOT} sidebarRail={sidebarRail} name="t" label="T" bundle="Bundle.t">
            <Bridge state={state} undo={undo} />
            <SidebarRailSettings />
        </LayoutDesignerProvider>
    </HistoryProvider>);
    return { state, undo };
}

/** The user edits the form: it shows the new values and reports them. */
function edit(change: (shown: Record<string, unknown>) => Record<string, unknown>) {
    const next = change(form.shown ?? {});
    act(() => {
        form.shown = next;
        form.onChange?.(next as unknown as IValues);
    });
}

const sectionsShown = () => (form.shown?.sections as Array<{ label: string }> | undefined ?? []).map((section) => section.label);

beforeEach(() => {
    form.shown = null;
    form.seededAt = undefined;
    form.onChange = null;
});
afterEach(() => cleanup());

describe('<SidebarRailSettings>', () => {
    it('shows the activity section after the first switch-on, so the next edit keeps it', () => {
        const { state } = setup(undefined);
        edit((shown) => ({ ...shown, enabled: true }));
        expect(sectionsShown()).toEqual(['Activity']);

        edit((shown) => ({ ...shown, sections: [...(shown.sections as unknown[]), { label: 'Documents', id: '' }] }));
        expect(state.current?.sidebarRail?.sections?.map((section) => section.label)).toEqual(['Activity', 'Documents']);
    });

    it('shows the undone state after an undo, so the next edit does not write it back', () => {
        const { state, undo } = setup({ enabled: true, sections: [{ id: 'timeline', label: 'Activity', icon: 'history' }] });
        edit((shown) => ({ ...shown, sections: [...(shown.sections as unknown[]), { label: 'Documents', id: 'documents' }] }));
        expect(state.current?.sidebarRail?.sections).toHaveLength(2);

        act(() => undo.current?.());
        expect(state.current?.sidebarRail?.sections).toHaveLength(1);
        expect(sectionsShown()).toEqual(['Activity']);
    });
});
