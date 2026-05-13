import type { IDisplay, ILayoutSlotMapping, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import type { PlacedField } from '../_shared/layout/placedField';

/**
 * Side-effect-only sync that watches the active layout choice and the
 * ElementPlacer's slot assignments, builds the display's `layouts` snapshot,
 * and pushes a single `display:update` ChangeOp into DesignerSave.
 *
 * Mirrors `FormSync`. Wire format:
 *   - `entity`           → hid string
 *   - `layouts[].layout` → hid string of the chosen layout
 *   - `layouts[].slots[].element` → field hid string
 * TempHids on field/layout are rewritten by `references.ts` at save time.
 */
export function DisplaySync({
    display, displayHid, entityHid, chosenLayoutHid,
}: {
    display: IDisplay;
    displayHid: string;
    entityHid: string;
    chosenLayoutHid?: string;
}) {
    const { pushChange } = useDesignerSave();
    const placer = useElementPlacer<PlacedField>();
    const displayChange = useChange('display', displayHid);

    const slots = useMemo<ILayoutSlotMapping[]>(() => {
        const out: ILayoutSlotMapping[] = [];
        for (const [slotId, ids] of Object.entries(placer.state.slotAssignments)) {
            for (const id of ids) {
                const el = placer.state.elements.find((e) => e.id === id);
                if (!el) continue;
                out.push({
                    slotId,
                    element: el.fieldHid,
                    ...(el.widget ? { widget: el.widget } : {}),
                });
            }
        }
        return out;
    }, [placer.state.slotAssignments, placer.state.elements]);

    const expectedDisplayData = useMemo<IValues>(() => {
        return {
            ...display,
            entity: entityHid,
            layouts: chosenLayoutHid
                ? [{ layout: chosenLayoutHid, slots }]
                : [],
        } as unknown as IValues;
    }, [display, entityHid, chosenLayoutHid, slots]);

    useEffect(() => {
        const current: IValues = displayChange?.kind === 'update'
            ? (displayChange.data as IValues)
            : ({
                ...display,
                entity: entityHid,
                layouts: chosenLayoutHid
                    ? [{ layout: chosenLayoutHid, slots }]
                    : [],
            } as unknown as IValues);
        if (isEqual(current, expectedDisplayData)) {
            if (!displayChange) {
                const initialDisplayData = {
                    ...display,
                    entity: entityHid,
                    layouts: display.layouts ?? [],
                } as unknown as IValues;
                if (isEqual(initialDisplayData, expectedDisplayData)) return;
            } else {
                return;
            }
        }
        pushChange({
            type: 'display',
            op: { kind: 'update', hid: displayHid, data: expectedDisplayData },
        });
    }, [expectedDisplayData, displayChange, display, displayHid, entityHid, chosenLayoutHid, slots, pushChange]);

    return null;
}
