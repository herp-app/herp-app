import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom';
import { createElement, useEffect } from 'react';
import { render, act } from '@testing-library/react';
import type { IForm, ILayoutRegion, ILayoutSlotMapping } from 'herp-types';

import { FormSync } from './FormSync';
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
 * @file Specs of FormSync's wire round-trip: a freshly loaded form whose placements are seeded the
 * way FormDesignerInner seeds them (every per-placement override, populated references collapsed)
 * pushes no `form:update`; editing a placement's read widget or label placement pushes exactly
 * those keys, clearing one sends null instead of omitting it, and no field design is sent (it is gone).
 */

const ROOT: ILayoutRegion = { id: 'root', layout: 'stack', elements: [{ slot: { id: 'main' } }] };

/** A loaded form as the API returns it: layout and references populated to depth 1. */
const LOADED_FORM = {
    _hid: 'Form.test',
    type: 'form',
    bundle: 'Bundle.test',
    name: 'testForm',
    label: 'Test form',
    entity: { _hid: 'Entity.test', name: 'thing' },
    actions: [],
    layouts: [{
        layout: { _hid: 'Layout.test', name: 'testLayout', root: ROOT },
        slots: [
            {
                slotId: 'main',
                element: { field: { fieldReference: { _hid: 'Field.title', name: 'title' } } },
                widget: { _hid: 'FieldWidget.input', widgetType: 'FieldWidgetType.text' },
                displayWidget: { _hid: 'FieldWidget.read', widgetType: 'FieldWidgetType.plain' },
                labelPlacement: 'left',
                condition: null,
            },
            {
                slotId: 'main',
                element: { field: { fieldReference: 'Field.status' } },
            },
        ],
    }],
} as unknown as IForm;

/** Placements seeded exactly like FormDesignerInner does it. */
function seedPlacements(form: IForm): { elements: PlacedField[]; slotAssignments: Record<string, string[]> } {
    const elements: PlacedField[] = [];
    const slotAssignments: Record<string, string[]> = {};
    (form.layouts?.[0]?.slots ?? []).forEach((slot, index) => {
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

/** Mounts FormSync inside a dry-run DesignerSave and the placer, seeded from the loaded form. */
function mount(form: IForm) {
    const pushes: DesignerChange[][] = [];
    const apiRef: { current: PlacerApi | null } = { current: null };
    const seeded = seedPlacements(form);
    // The designer hands FormSync the edited form with header actions as bare hids.
    const edited = { ...form, actions: [] } as unknown as IForm;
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
                        createElement(FormSync, {
                            key: 'sync',
                            form: edited,
                            loadedForm: form,
                            formHid: 'Form.test',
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

/** Slots of the last pushed `form:update`, or undefined when nothing was pushed. */
function lastPushedSlots(pushes: DesignerChange[][]): ILayoutSlotMapping[] | undefined {
    const last = pushes.at(-1)?.find((c) => c.type === 'form');
    if (!last || last.op.kind !== 'update') return undefined;
    const data = last.op.data as unknown as { layouts: Array<{ slots: ILayoutSlotMapping[] }> };
    return data.layouts[0]?.slots;
}

async function flush(): Promise<void> {
    await act(async () => { await Promise.resolve(); });
}

describe('placement wire builders', () => {
    it('seeding then writing reproduces the normalized loaded layouts exactly', () => {
        const seeded = seedPlacements(LOADED_FORM);
        const written = buildPlacementSlotMappings(seeded);
        const loaded = normalizeLoadedHostLayouts(LOADED_FORM)[0];
        expect(written).toEqual(loaded.slots);
        expect(loaded.layout).toBe('Layout.test');
    });

    it('carries the read widget and label placement, unset ones as null', () => {
        const [first, second] = normalizeLoadedHostLayouts(LOADED_FORM)[0].slots;
        expect(first).toEqual({
            slotId: 'main',
            element: { field: { fieldReference: 'Field.title' } },
            widget: 'FieldWidget.input',
            displayWidget: 'FieldWidget.read',
            labelPlacement: 'left',
            condition: null,
            parent: null,
        });
        expect(second).toEqual({
            slotId: 'main',
            element: { field: { fieldReference: 'Field.status' } },
            widget: null,
            displayWidget: null,
            labelPlacement: null,
            condition: null,
            parent: null,
        });
    });

    it('seeds only the overrides that are set and ignores unknown values', () => {
        expect(placementOverridesFromSlot({ labelPlacement: 'right', widget: '' })).toEqual({});
        // The field design is gone: a stored one is not carried over.
        expect(placementOverridesFromSlot({ fieldDesign: 'none' } as unknown as Parameters<typeof placementOverridesFromSlot>[0])).toEqual({});
        expect(placementOverridesFromSlot({ displayWidget: 'FieldWidget.read', labelPlacement: 'top' }))
            .toEqual({ displayWidget: 'FieldWidget.read', labelPlacement: 'top' });
    });

    it('skips a slot without a recognised element, as the seeds do', () => {
        const form = {
            layouts: [{ layout: 'Layout.test', slots: [{ slotId: 'main', element: {} }] }],
        } as unknown as IForm;
        expect(normalizeLoadedHostLayouts(form)[0].slots).toEqual([]);
        expect(buildPlacementSlotMappings(seedPlacements(form))).toEqual([]);
    });
});

describe('FormSync', () => {
    it('pushes nothing for a freshly loaded form', async () => {
        const { pushes } = mount(LOADED_FORM);
        await flush();
        expect(lastPushedSlots(pushes)).toBeUndefined();
    });

    it('round-trips an edited read widget and label placement, with no field design', async () => {
        const { pushes, dispatch } = mount(LOADED_FORM);
        await flush();
        dispatch({
            type: 'PLACED_UPDATE',
            id: 'p1',
            data: { displayWidget: 'FieldWidget.statusRead', labelPlacement: 'left' },
        });
        await flush();
        const slots = lastPushedSlots(pushes);
        expect(slots?.[1]).toMatchObject({
            displayWidget: 'FieldWidget.statusRead',
            labelPlacement: 'left',
            widget: null,
        });
        expect(slots?.[1]).not.toHaveProperty('fieldDesign');
        // The other placement keeps its overrides.
        expect(slots?.[0]).toMatchObject({ displayWidget: 'FieldWidget.read', labelPlacement: 'left' });
    });

    it('sends a cleared override as null, never omitted', async () => {
        const { pushes, dispatch } = mount(LOADED_FORM);
        await flush();
        dispatch({ type: 'PLACED_UPDATE', id: 'p0', data: { displayWidget: undefined, labelPlacement: undefined } });
        await flush();
        const first = lastPushedSlots(pushes)?.[0];
        expect(first).toHaveProperty('displayWidget', null);
        expect(first).toHaveProperty('labelPlacement', null);
        expect(first).not.toHaveProperty('fieldDesign');
    });
});
