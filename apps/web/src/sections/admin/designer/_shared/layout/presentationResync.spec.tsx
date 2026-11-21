import type { ILayoutRegion, ILayoutSlotData, IValues } from 'herp-types';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useEffect } from 'react';

/**
 * @file Specs that the presentation panels of a placement and of a slot never show a stale label
 * position: after an undo they show the undone value, so the next edit does not write it back.
 * The Form is a stand-in that, like the real one, takes its values on mount and on a new
 * `resetSignal` only, and otherwise shows what the user entered.
 */

vi.mock('../../../../../components/translation/Translation', () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
vi.mock('../../../../../utils/useConfiguration', () => ({
    default: () => ({ data: { slot: { labelPlacement: { fieldType: 'enumeration' } } } }),
}));

type FormProps = { values: IValues; resetSignal?: number; onChange: (values: IValues) => void };
const form = vi.hoisted(() => ({
    shown: null as Record<string, unknown> | null,
    seededAt: undefined as number | undefined,
    onChange: null as ((values: IValues) => void) | null,
}));
vi.mock('../../../../../components/forms/Form', () => ({
    default: (props: FormProps) => {
        if (form.shown === null || form.seededAt !== props.resetSignal) {
            form.shown = props.values as unknown as Record<string, unknown>;
            form.seededAt = props.resetSignal;
        }
        form.onChange = props.onChange;
        return null;
    },
}));

const { HistoryProvider, useHistory } = await import('../history/HistoryProvider');
const { LayoutDesignerProvider, useLayoutDesignerState } = await import('../../layouts/LayoutDesignerContext');
const { default: ElementPlacer, useElementPlacer } = await import('./ElementPlacer');
const { PlacementPresentationSection } = await import('./PlacementPresentationSection');
const { SlotPresentationSettings } = await import('../../layouts/LayoutDesignerElementSettings');
const { fieldPlacementElement } = await import('./placedField');

const ROOT: ILayoutRegion = { id: 'root', layout: 'stack', elements: [{ slot: { id: 'main', labelPlacement: 'top' } }] };
const SLOT_PATH = ['root', 'elements', 0];

/** Hands the central undo and the placer's placements to the test. */
function Bridge({ undo, labelOf }: { undo: { current: (() => void) | null }; labelOf: { current: (() => unknown) | null } }) {
    const history = useHistory();
    const placer = useElementPlacer();
    useEffect(() => {
        undo.current = history.undo;
        labelOf.current = () => placer.state.elements[0]?.labelPlacement;
    });
    return null;
}

/** The slot panel on the slot as the layout state holds it. */
function SlotPanel() {
    const { root } = useLayoutDesignerState();
    const slot = (root.elements[0] as { slot: ILayoutSlotData }).slot;
    return <SlotPresentationSettings data={slot} path={SLOT_PATH} />;
}

function setup(panel: 'placement' | 'slot') {
    const undo: { current: (() => void) | null } = { current: null };
    const labelOf: { current: (() => unknown) | null } = { current: null };
    let layoutRoot: { current: ILayoutRegion | null } = { current: null };
    function RootProbe() {
        layoutRoot = { current: useLayoutDesignerState().root };
        return null;
    }
    render(<HistoryProvider>
        <LayoutDesignerProvider root={ROOT} name="t" label="T" bundle="Bundle.t">
            <ElementPlacer
                initialElements={[{ id: 'p1', element: fieldPlacementElement('Field__string.6afe9fd3284639ff10f01874'), labelPlacement: 'top' }]}
                initialSlotAssignments={{ main: ['p1'] }}
            >
                <Bridge undo={undo} labelOf={labelOf} />
                <RootProbe />
                {panel === 'placement' ? <PlacementPresentationSection placementId="p1" /> : <SlotPanel />}
            </ElementPlacer>
        </LayoutDesignerProvider>
    </HistoryProvider>);
    return { undo, labelOf, slotLabel: () => (layoutRoot.current?.elements[0] as { slot: ILayoutSlotData } | undefined)?.slot.labelPlacement };
}

/** The user edits the form: it shows the new values and reports them. */
function edit(next: Record<string, unknown>) {
    act(() => {
        form.shown = next;
        form.onChange?.(next as unknown as IValues);
    });
}

beforeEach(() => {
    form.shown = null;
    form.seededAt = undefined;
    form.onChange = null;
});
afterEach(() => cleanup());

describe('presentation panels after an undo', () => {
    it('the placement panel shows the undone label position', () => {
        const { undo, labelOf } = setup('placement');
        edit({ ...form.shown, labelPlacement: 'left' });
        expect(labelOf.current?.()).toBe('left');

        act(() => undo.current?.());
        expect(labelOf.current?.()).toBe('top');
        expect(form.shown?.labelPlacement).toBe('top');
    });

    it('the slot panel shows the undone label position', () => {
        const { undo, slotLabel } = setup('slot');
        edit({ ...form.shown, labelPlacement: 'left' });
        expect(slotLabel()).toBe('left');

        act(() => undo.current?.());
        expect(slotLabel()).toBe('top');
        expect(form.shown?.labelPlacement).toBe('top');
    });
});
