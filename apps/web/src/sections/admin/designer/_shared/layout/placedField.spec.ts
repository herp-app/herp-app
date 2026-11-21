import type { ILayoutSlotMapping } from 'herp-types';
import { describe, expect, it } from 'vitest';
import {
    buildPlacementSlotMappings, normalizeLoadedHostLayouts, placementOverridesFromSlot, placementToSlotMapping, type PlacedField,
} from './placedField';
import { placementsFromWidgetSlots, widgetSlotsFromPlacements } from './documentLayoutSlots';
import { newPlacementItemHid } from './placementId';

/**
 * @file Spec of the stable id of a placement in the layout designers. A slot mapping of a form,
 * display or dashboard carries an `_hid` (`Item.<24 hex>`), which the API pairs updates and the
 * core merges deliveries by. The designer keeps it from the load to the save, through a move to
 * another slot too, a new placement gets one when it is made, and a freshly loaded host compares
 * equal to what the designer would write. The slots of a widget configuration carry no such id.
 */

const FIELD = 'Field__string.6526b7e0f1c2a3b4c5d6e790';
const OTHER = 'Field__string.6526b7e0f1c2a3b4c5d6e791';
const ID = 'Item.6526b7e0f1c2a3b4c5d6e7aa';
const LAYOUT = 'Layout.6526b7e0f1c2a3b4c5d6e7bb';

const element = (field: string): ILayoutSlotMapping['element'] => ({ field: { fieldReference: field } });

describe('stable placement ids', () => {
    it('reads the id of a saved slot mapping and writes it back', () => {
        const overrides = placementOverridesFromSlot({ slotId: 'main', element: element(FIELD), _hid: ID });
        expect(overrides).toEqual({ itemHid: ID });

        const placed: PlacedField = { id: 'placed-1', element: element(FIELD), ...overrides };
        expect(placementToSlotMapping('main', placed)).toEqual({
            _hid: ID, slotId: 'main', element: element(FIELD), widget: null, displayWidget: null, labelPlacement: null, condition: null,
        });
    });

    it('writes no id for a placement that has none', () => {
        expect(placementToSlotMapping('main', { id: 'placed-1', element: element(FIELD) })).not.toHaveProperty('_hid');
    });

    it('keeps the id of a placement that moves to another slot', () => {
        const elements: PlacedField[] = [{ id: 'a', element: element(FIELD), itemHid: ID }, { id: 'b', element: element(OTHER) }];
        const written = buildPlacementSlotMappings({ elements, slotAssignments: { side: ['a'], main: ['b'] } });
        expect(written.map((slot) => [slot.slotId, slot._hid])).toEqual([['side', ID], ['main', undefined]]);
    });

    it('compares a freshly loaded host equal to what the designer writes for it', () => {
        const loaded = { layouts: [{ layout: LAYOUT, slots: [{ _hid: ID, slotId: 'main', element: element(FIELD) }] }] };
        const placed: PlacedField = { id: 'placed-1', element: element(FIELD), ...placementOverridesFromSlot(loaded.layouts[0].slots[0]) };

        expect(normalizeLoadedHostLayouts(loaded)[0].slots).toEqual(buildPlacementSlotMappings({ elements: [placed], slotAssignments: { main: ['placed-1'] } }));
    });

    it('makes the id of a new placement in the shape the API mints', () => {
        expect(newPlacementItemHid()).toMatch(/^Item\.[0-9a-f]{24}$/);
        expect(newPlacementItemHid()).not.toBe(newPlacementItemHid());
    });

    it('never writes an id into the slots of a widget configuration', () => {
        const { initialElements, initialSlotAssignments } = placementsFromWidgetSlots(
            [{ _hid: ID, slotId: 'main', element: element(FIELD) } as ILayoutSlotMapping],
            { [FIELD]: { _hid: FIELD, type: 'field', fieldType: 'string', bundle: 'b', name: 'street', label: 'Street' } as never },
        );
        expect(widgetSlotsFromPlacements(initialSlotAssignments, initialElements)[0]).not.toHaveProperty('_hid');
    });
});
