import type { IField, ILayoutSlotMapping } from 'herp-types';
import { describe, expect, it } from 'vitest';
import { placementsFromWidgetSlots, widgetSlotsFromPlacements } from './documentLayoutSlots';

/**
 * @file Spec that the embedded layout editor of a layout-capable widget keeps every per-placement
 * override on the way in and back out: widget, read widget, label placement and visibility, in the
 * wire shape every other host writes (`placementToSlotMapping`).
 */

const STREET = 'Field__string.6526b7e0f1c2a3b4c5d6e790';
const CITY = 'Field__string.6526b7e0f1c2a3b4c5d6e791';
const FIELDS: Record<string, IField> = {
    [STREET]: { _hid: STREET, type: 'field', fieldType: 'string', bundle: 'b', name: 'street', label: 'Street' } as IField,
    [CITY]: { _hid: CITY, type: 'field', fieldType: 'string', bundle: 'b', name: 'city', label: 'City' } as IField,
};

describe('embedded layout slots', () => {
    it('keeps every override of a placement through the editor', () => {
        const saved: ILayoutSlotMapping[] = [
            {
                slotId: 'main',
                element: { field: { fieldReference: STREET } },
                widget: 'FieldWidget.6526b7e0f1c2a3b4c5d6e792',
                displayWidget: 'FieldWidget.6526b7e0f1c2a3b4c5d6e793',
                labelPlacement: 'left',
                condition: { field: 'city', operator: '$exists', value: true } as unknown as ILayoutSlotMapping['condition'],
            },
            { slotId: 'main', element: { field: { fieldReference: CITY } } },
        ];

        const { initialElements, initialSlotAssignments } = placementsFromWidgetSlots(saved, FIELDS);
        const written = widgetSlotsFromPlacements(initialSlotAssignments, initialElements);

        expect(written).toEqual([
            {
                slotId: 'main',
                element: { field: { fieldReference: STREET } },
                widget: 'FieldWidget.6526b7e0f1c2a3b4c5d6e792',
                displayWidget: 'FieldWidget.6526b7e0f1c2a3b4c5d6e793',
                labelPlacement: 'left',
                condition: { field: 'city', operator: '$exists', value: true },
            },
            {
                slotId: 'main',
                element: { field: { fieldReference: CITY } },
                widget: null, displayWidget: null, labelPlacement: null, condition: null,
            },
        ]);
    });
});
