import type { IField, ILayoutSlotMapping } from 'herp-types';
import { getHid } from '../../../../../utils/helper';
import { asSlotElementBlock } from '../../../../../components/layout/elementUtils';
import { fieldPlacementElement, placementOverridesFromSlot, placementToSlotMapping, type PlacedField } from './placedField';

/**
 * @file The two directions between a layout-capable widget's slot mappings
 * (`widget.configuration.layout.slots`) and the element placer of the embedded layout editor: the
 * placements it starts with, and the slot mappings it writes back. Both keep every per-placement
 * override (widget, read widget, label placement, visibility) through the shared reader and writer
 * of `placedField`, like every other host. Unlike a host's slots they carry no stable id.
 */

/** The placer's start: one placement per slot mapping, and which slot holds it. */
export interface IDocumentPlacements {
    initialElements: PlacedField[];
    initialSlotAssignments: Record<string, string[]>;
}

/**
 * Seed side: the placements of the widget's slot mappings. `slot.element` may be a Block
 * (post-migration) or a legacy hid string; widget configs only carry `field` and `embeddedLayout`
 * placements today.
 */
export function placementsFromWidgetSlots(
    slots: ILayoutSlotMapping[] | undefined,
    fieldsByHid: Record<string, IField>,
): IDocumentPlacements {
    const widgetSlots = (slots ?? [])
        .map((s) => {
            const block = asSlotElementBlock(s.element as ILayoutSlotMapping['element']);
            const ref = block.field?.fieldReference
                ?? block.embeddedLayout?.embeddedReference;
            const element = typeof ref === 'string'
                ? ref
                : ref
                    ? getHid(ref as Parameters<typeof getHid>[0])
                    : '';
            return { slotId: String(s.slotId), element, overrides: placementOverridesFromSlot(s) };
        })
        .filter((s) => s.slotId && s.element);

    const initialElements: PlacedField[] = [];
    const initialSlotAssignments: Record<string, string[]> = {};
    let counter = 0;
    for (const slot of widgetSlots) {
        const sub = fieldsByHid[slot.element];
        const id = `placed-${++counter}`;
        initialElements.push({
            id,
            element: fieldPlacementElement(slot.element),
            ...(sub?.name ? { fieldName: sub.name } : {}),
            label: sub?.label,
            ...slot.overrides,
        });
        (initialSlotAssignments[slot.slotId] ??= []).push(id);
    }
    return { initialElements, initialSlotAssignments };
}

/** Write side: the slot mappings of the placer's placements, in slot order. */
export function widgetSlotsFromPlacements(
    slotAssignments: Record<string, string[]>,
    elements: PlacedField[],
): ILayoutSlotMapping[] {
    const out: ILayoutSlotMapping[] = [];
    for (const [slotId, ids] of Object.entries(slotAssignments)) {
        for (const id of ids) {
            const el = elements.find((e) => e.id === id);
            if (!el) continue;
            // The slots of a widget configuration carry no stable id (only a host's `layouts` do), so
            // no placement can name a card there either: no `parent`.
            const { _hid: _itemHid, parent: _parent, ...mapping } = placementToSlotMapping(slotId, el);
            out.push(mapping);
        }
    }
    return out;
}
