import type { IForm, ILayoutSlotMapping, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import type { PlacedField } from '../_shared/layout/placedField';

/**
 * Side-effect-only sync that watches the active layout choice and the
 * ElementPlacer's slot assignments, builds the form's `layouts` snapshot,
 * and pushes a single `form:update` ChangeOp into DesignerSave.
 *
 * Mounts inside ElementPlacer so it can read placer state via
 * `useElementPlacer<PlacedField>()`. Pushes are de-duped against the current
 * pending op via `isEqual` to avoid update-loops.
 *
 * Wire format (matching legacy `useFormDesignerSave` payload):
 *   - `entity`           → hid string (not the embedded entity object)
 *   - `layouts[].layout` → hid string of the chosen layout
 *   - `layouts[].slots[].element` → field/embedded hid string
 * TempHids are rewritten to real hids by `references.ts` at save time.
 */
export function FormSync({
    form, formHid, entityHid, chosenLayoutHid,
}: {
    form: IForm;
    formHid: string;
    entityHid: string;
    chosenLayoutHid?: string;
}) {
    const { pushChange } = useDesignerSave();
    const placer = useElementPlacer<PlacedField>();
    const formChange = useChange('form', formHid);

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

    const expectedFormData = useMemo<IValues>(() => {
        return {
            ...form,
            entity: entityHid,
            layouts: chosenLayoutHid
                ? [{ layout: chosenLayoutHid, slots }]
                : [],
        } as unknown as IValues;
    }, [form, entityHid, chosenLayoutHid, slots]);

    useEffect(() => {
        const current: IValues = formChange?.kind === 'update'
            ? (formChange.data as IValues)
            : ({
                ...form,
                entity: entityHid,
                layouts: chosenLayoutHid
                    ? [{ layout: chosenLayoutHid, slots }]
                    : [],
            } as unknown as IValues);
        // Skip if the snapshot we'd push is already what's pending — without
        // this guard, push → useChange ref-changes → effect re-runs → loop.
        if (isEqual(current, expectedFormData)) {
            // Special case: no pending form change yet AND data matches the
            // initial loaded form; we still want a push so save sees our
            // form-level changes (slot mappings, layout choice). But if the
            // user hasn't changed anything, skip the push so we don't dirty
            // the change-set unnecessarily.
            if (!formChange) {
                const initialFormData = {
                    ...form,
                    entity: entityHid,
                    layouts: form.layouts ?? [],
                } as unknown as IValues;
                if (isEqual(initialFormData, expectedFormData)) return;
            } else {
                return;
            }
        }
        pushChange({
            type: 'form',
            op: { kind: 'update', hid: formHid, data: expectedFormData },
        });
    }, [expectedFormData, formChange, form, formHid, entityHid, chosenLayoutHid, slots, pushChange]);

    return null;
}
