import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom';
import { createElement, useEffect } from 'react';
import { render, act } from '@testing-library/react';
import type { IDisplay, ILayoutRegion, ILayoutSlotMapping } from 'herp-types';

import { DisplaySync } from './DisplaySync';
import ElementPlacer, { useElementPlacer, type ElementPlacerAction } from '../_shared/layout/ElementPlacer';
import { HistoryProvider } from '../_shared/history/HistoryProvider';
import { LayoutDesignerProvider } from '../layouts/LayoutDesignerContext';
import { DesignerSave } from '../_shared/save/DesignerSave';
import type { DesignerChange } from '../_shared/save/references';
import {
    buildPlacementSlotMappings,
    normalizeLoadedHostLayouts,
    placementOverridesFromSlot,
    type PlacedField,
} from '../_shared/layout/placedField';
import { getSlotElementKind, normalizeSlotElementRefs } from '../../../../components/layout/elementUtils';

/**
 * @file Specs of DisplaySync's wire round-trip: a freshly loaded display whose placements are
 * seeded the way DisplayDesignerInner seeds them (every per-placement override, populated
 * references collapsed) pushes no `display:update`; editing a placement's label placement or field
 * design pushes exactly those keys, a cleared one goes as null, a saved read widget survives, and
 * the display's presentation defaults and `hideEmptyFields` reach the pushed display.
 */

const ROOT: ILayoutRegion = { id: 'root', layout: 'stack', elements: [{ slot: { id: 'main' } }] };

/** A loaded display as the API returns it: layout and references populated to depth 1. */
const LOADED_DISPLAY = {
    _hid: 'Display.test',
    type: 'display',
    bundle: 'Bundle.test',
    name: 'testDisplay',
    label: 'Test display',
    entity: { _hid: 'Entity.test', name: 'thing' },
    actions: [],
    defaultFieldDesign: 'none',
    layouts: [{
        layout: { _hid: 'Layout.test', name: 'testLayout', root: ROOT },
        slots: [
            {
                slotId: 'main',
                element: { field: { fieldReference: { _hid: 'Field.title', name: 'title' } } },
                widget: { _hid: 'FieldWidget.display', widgetType: 'FieldWidgetType.plain' },
                displayWidget: 'FieldWidget.read',
                fieldDesign: 'none',
                labelPlacement: 'left',
            },
            {
                slotId: 'main',
                element: { text: { body: 'Hello' } },
                widget: null,
                condition: { filter: '{"status":{"$eq":"open"}}' },
            },
        ],
    }],
} as unknown as IDisplay;

/** Placements seeded exactly like DisplayDesignerInner does it. */
function seedPlacements(display: IDisplay): { elements: PlacedField[]; slotAssignments: Record<string, string[]> } {
    const elements: PlacedField[] = [];
    const slotAssignments: Record<string, string[]> = {};
    (display.layouts?.[0]?.slots ?? []).forEach((slot, index) => {
        const element = normalizeSlotElementRefs(slot.element);
        if (!getSlotElementKind(element)) return;
        const id = `p${index}`;
        elements.push({ id, element, ...placementOverridesFromSlot(slot) });
        (slotAssignments[slot.slotId] ??= []).push(id);
    });
    return { elements, slotAssignments };
}

type PlacerApi = ReturnType<typeof useElementPlacer<PlacedField>>;

function PlacerBridge({ apiRef }: { apiRef: { current: PlacerApi | null } }) {
    const placer = useElementPlacer<PlacedField>();
    useEffect(() => {
        apiRef.current = placer;
    });
    return null;
}

/** Mounts DisplaySync inside a dry-run DesignerSave and the placer, seeded from the loaded display;
 *  `edits` stand for the designer's metadata edits merged into the edited display. */
function mount(display: IDisplay, edits: Partial<IDisplay> = {}) {
    const pushes: DesignerChange[][] = [];
    const apiRef: { current: PlacerApi | null } = { current: null };
    const seeded = seedPlacements(display);
    // The designer hands DisplaySync the edited display with header actions as bare hids.
    const edited = { ...display, ...edits, actions: [] } as unknown as IDisplay;
    render(createElement(HistoryProvider, {
        children: createElement(DesignerSave, {
            dryRun: true,
            onChange: (changes: DesignerChange[]) => { pushes.push(changes); },
            children: createElement(LayoutDesignerProvider, {
                root: ROOT, name: 'testLayout', label: 'Test', bundle: 'Bundle.test',
                children: createElement(ElementPlacer<PlacedField>, {
                    initialElements: seeded.elements,
                    initialSlotAssignments: seeded.slotAssignments,
                    children: [
                        createElement(DisplaySync, {
                            key: 'sync',
                            display: edited,
                            loadedDisplay: display,
                            displayHid: 'Display.test',
                            entityHid: 'Entity.test',
                            chosenLayoutHid: 'Layout.test',
                        }),
                        createElement(PlacerBridge, { key: 'bridge', apiRef }),
                    ],
                }),
            }),
        }),
    }));
    const dispatch = (action: ElementPlacerAction<PlacedField>) => act(() => {
        apiRef.current?.dispatch(action);
    });
    return { pushes, dispatch };
}

/** The last pushed `display:update` payload, or undefined when nothing was pushed. */
function lastPushedDisplay(pushes: DesignerChange[][]): (IDisplay & { layouts: Array<{ slots: ILayoutSlotMapping[] }> }) | undefined {
    const last = pushes.at(-1)?.find((c) => c.type === 'display');
    if (!last || last.op.kind !== 'update') return undefined;
    return last.op.data as unknown as IDisplay & { layouts: Array<{ slots: ILayoutSlotMapping[] }> };
}

function lastPushedSlots(pushes: DesignerChange[][]): ILayoutSlotMapping[] | undefined {
    return lastPushedDisplay(pushes)?.layouts[0]?.slots;
}

async function flush(): Promise<void> {
    await act(async () => { await Promise.resolve(); });
}

describe('display placement wire builders', () => {
    it('seeding then writing reproduces the normalized loaded layouts exactly', () => {
        const written = buildPlacementSlotMappings(seedPlacements(LOADED_DISPLAY));
        expect(written).toEqual(normalizeLoadedHostLayouts(LOADED_DISPLAY)[0].slots);
    });

    it('keeps a standalone placement and its condition, overrides as null', () => {
        const [, text] = normalizeLoadedHostLayouts(LOADED_DISPLAY)[0].slots;
        expect(text).toEqual({
            slotId: 'main',
            element: { text: { body: 'Hello' } },
            widget: null,
            displayWidget: null,
            fieldDesign: null,
            labelPlacement: null,
            condition: { filter: '{"status":{"$eq":"open"}}' },
        });
    });
});

describe('DisplaySync', () => {
    it('pushes nothing for a freshly loaded display', async () => {
        const { pushes } = mount(LOADED_DISPLAY);
        await flush();
        expect(lastPushedDisplay(pushes)).toBeUndefined();
    });

    it('round-trips an edited label placement and field design and keeps the read widget', async () => {
        const { pushes, dispatch } = mount(LOADED_DISPLAY);
        await flush();
        dispatch({ type: 'PLACED_UPDATE', id: 'p0', data: { labelPlacement: 'top', fieldDesign: 'box' } });
        await flush();
        expect(lastPushedSlots(pushes)?.[0]).toEqual({
            slotId: 'main',
            element: { field: { fieldReference: 'Field.title' } },
            widget: 'FieldWidget.display',
            displayWidget: 'FieldWidget.read',
            fieldDesign: 'box',
            labelPlacement: 'top',
            condition: null,
        });
    });

    it('sends a cleared override as null, never omitted', async () => {
        const { pushes, dispatch } = mount(LOADED_DISPLAY);
        await flush();
        dispatch({ type: 'PLACED_UPDATE', id: 'p0', data: { fieldDesign: undefined, widget: undefined } });
        await flush();
        const first = lastPushedSlots(pushes)?.[0];
        expect(first).toHaveProperty('fieldDesign', null);
        expect(first).toHaveProperty('widget', null);
        expect(first).toHaveProperty('labelPlacement', 'left');
    });

    it('pushes the presentation defaults and hideEmptyFields of the edited display', async () => {
        const { pushes } = mount(LOADED_DISPLAY, { defaultLabelPlacement: 'left', hideEmptyFields: true });
        await flush();
        expect(lastPushedDisplay(pushes)).toMatchObject({
            defaultFieldDesign: 'none',
            defaultLabelPlacement: 'left',
            hideEmptyFields: true,
        });
    });
});
