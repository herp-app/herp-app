import type { IForm, ILayoutSlotMapping, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import type { PlacedField } from '../_shared/layout/placedField';
import { getHid } from '../../../../utils/helper';

/** Coerce a loaded form's `layouts` (populated by the backend to depth 1 —
 *  `layout` is an embedded ILayout object, `slots[].element` / `.widget` may
 *  also be populated) into the same hid-string wire shape `expectedFormData`
 *  carries. Without this normalization `isEqual` always returns false on
 *  initial load and FormSync emits a phantom `form:update` op before the
 *  user has done anything. */
function normalizeLoadedFormLayouts(form: IForm): IValues['layouts'] {
    const layouts = (form as IForm & { layouts?: unknown[] }).layouts ?? [];
    return layouts.map((entry) => {
        const e = entry as { layout?: unknown; slots?: unknown[] };
        return {
            layout: typeof e.layout === 'string'
                ? e.layout
                : (e.layout ? getHid(e.layout as Parameters<typeof getHid>[0]) : ''),
            slots: (e.slots ?? []).map((slot) => {
                const s = slot as { slotId?: string; element?: unknown; widget?: unknown };
                const element = typeof s.element === 'string'
                    ? s.element
                    : (s.element ? getHid(s.element as Parameters<typeof getHid>[0]) : '');
                const widget = s.widget
                    ? (typeof s.widget === 'string'
                        ? s.widget
                        : getHid(s.widget as Parameters<typeof getHid>[0]))
                    : undefined;
                return {
                    slotId: s.slotId ?? '',
                    element,
                    ...(widget ? { widget } : {}),
                };
            }),
        };
    }) as IValues['layouts'];
}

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
                // Compare wire shapes on both sides — `form.layouts` carries
                // embedded Layout objects from the API's depth-1 population
                // while `expectedFormData.layouts` carries hid strings.
                // Without normalization the deep-equal would always be false
                // on a freshly-loaded form and FormSync would push a phantom
                // `form:update` before the user has changed anything.
                const initialFormData = {
                    ...form,
                    entity: entityHid,
                    layouts: normalizeLoadedFormLayouts(form),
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
