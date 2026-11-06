import type { IForm, ILayoutSlotElement, ILayoutSlotMapping, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import type { PlacedField } from '../_shared/layout/placedField';
import { getHid } from '../../../../utils/helper';
import { normalizeSlotElementRefs } from '../../../../components/layout/elementUtils';
import { extractActionHids } from '../views/viewSidebar/extractActionHids';

/**
 * @file Pushes the form designer's edits (layout choice, slot assignments,
 * form settings) as one `form:update` into DesignerSave.
 */

/** Coerce a loaded form's `layouts` (populated by the backend to depth 1 —
 *  `layout` is an embedded ILayout object, `slots[].element` / `.widget` may
 *  also be populated) into the same Block-shape wire form `expectedFormData`
 *  carries. Without this normalization `isEqual` always returns false on
 *  initial load and FormSync emits a phantom `form:update` op before the
 *  user has done anything. */
function normalizeLoadedFormLayouts(form: IForm): IValues['layouts'] {
    const layouts = (form as IForm & { layouts?: unknown[] }).layouts ?? [];
    return layouts.map((entry) => {
        const e = entry as { layout?: unknown; slots?: unknown[]; visibilityGroups?: unknown };
        return {
            layout: typeof e.layout === 'string'
                ? e.layout
                : (e.layout ? getHid(e.layout as Parameters<typeof getHid>[0]) : ''),
            // Structural visibility groups round-trip as-is (filters are JSON
            // strings; members are plain id strings).
            ...(Array.isArray(e.visibilityGroups) && e.visibilityGroups.length
                ? { visibilityGroups: e.visibilityGroups }
                : {}),
            slots: (e.slots ?? []).map((slot) => {
                const s = slot as { slotId?: string; element?: unknown; widget?: unknown; condition?: unknown };
                // Backend populates `element` to depth 1 — could be an embedded
                // Block (`{ field: { fieldReference: { _hid, ... } } }`) or the
                // legacy string. `asSlotElementBlock` collapses both into the
                // Block shape with bare hid strings inside the `*Reference`
                // slots, matching the shape `expectedFormData` produces below.
                const element = normalizeSlotElementRefs(s.element as ILayoutSlotElement | undefined);
                const widget = s.widget
                    ? (typeof s.widget === 'string'
                        ? s.widget
                        : getHid(s.widget as Parameters<typeof getHid>[0]))
                    : undefined;
                return {
                    slotId: s.slotId ?? '',
                    element,
                    ...(widget ? { widget } : {}),
                    // Per-placement visibility condition is a plain document
                    // (filter is a JSON string) — pass through unchanged.
                    ...(s.condition ? { condition: s.condition } : {}),
                };
            }),
        };
    }) as IValues['layouts'];
}

// Loaded `slot.element` normalization (collapse populated `*Reference` fields to
// bare hids) is the shared, variant-agnostic `normalizeSlotElementRefs`.

/**
 * Side-effect-only sync that watches the active layout choice and the
 * ElementPlacer's slot assignments, builds the form's `layouts` snapshot,
 * and pushes a single `form:update` ChangeOp into DesignerSave.
 *
 * Mounts inside ElementPlacer so it can read placer state via
 * `useElementPlacer<PlacedField>()`. Pushes are de-duped against the current
 * pending op via `isEqual` to avoid update-loops.
 *
 * Wire format:
 *   - `entity`           → hid string (not the embedded entity object)
 *   - `layouts[].layout` → hid string of the chosen layout
 *   - `layouts[].slots[].element` → Block-shape (one variant key set;
 *     `field.fieldReference` / `embeddedLayout.embeddedReference` / …).
 * TempHids are rewritten to real hids by `references.ts` at save time.
 */
export function FormSync({
    form, formHid, entityHid, chosenLayoutHid, loadedForm,
}: {
    form: IForm;
    formHid: string;
    entityHid: string;
    chosenLayoutHid?: string;
    /** Pristine loaded form (pre-edit) used as the change-detection baseline,
     *  so edits to non-layout fields (headerTitle, actions, actionLayout,
     *  metadata) are detected rather than compared against themselves.
     *  Defaults to `form`. */
    loadedForm?: IForm;
}) {
    const baseline = loadedForm ?? form;
    const { pushChange } = useDesignerSave();
    const placer = useElementPlacer<PlacedField>();
    const formChange = useChange('form', formHid);

    const slots = useMemo<ILayoutSlotMapping[]>(() => {
        const out: ILayoutSlotMapping[] = [];
        for (const [slotId, ids] of Object.entries(placer.state.slotAssignments)) {
            for (const id of ids) {
                const el = placer.state.elements.find((e) => e.id === id);
                if (!el) continue;
                // Placement carries the Block-shape element directly — same
                // shape as `slot.element` on the wire. Pass through. Unset
                // overrides go as null, never omitted: the API keeps an omitted
                // key's previous value per array index, so after a reorder a
                // placement would inherit the widget of whatever sat there before.
                out.push({
                    slotId,
                    element: el.element,
                    widget: el.widget ?? null,
                    condition: el.condition ?? null,
                });
            }
        }
        return out;
    }, [placer.state.slotAssignments, placer.state.elements]);

    const visibilityGroups = useMemo(
        () => placer.state.visibilityGroups ?? [],
        [placer.state.visibilityGroups],
    );

    const expectedFormData = useMemo<IValues>(() => {
        return {
            ...form,
            entity: entityHid,
            layouts: chosenLayoutHid
                ? [{ layout: chosenLayoutHid, slots, ...(visibilityGroups.length ? { visibilityGroups } : {}) }]
                : [],
        } as unknown as IValues;
    }, [form, entityHid, chosenLayoutHid, slots, visibilityGroups]);

    useEffect(() => {
        const current: IValues = formChange?.kind === 'update'
            ? (formChange.data as IValues)
            : ({
                ...form,
                entity: entityHid,
                layouts: chosenLayoutHid
                    ? [{ layout: chosenLayoutHid, slots, ...(visibilityGroups.length ? { visibilityGroups } : {}) }]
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
                // Built from the PRISTINE loaded form (not the edited one) so
                // header-title / action / actionLayout / metadata edits show
                // up as a diff against the baseline.
                const initialFormData = {
                    ...baseline,
                    entity: entityHid,
                    actions: extractActionHids(baseline.actions),
                    layouts: normalizeLoadedFormLayouts(baseline),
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
    }, [expectedFormData, formChange, form, baseline, formHid, entityHid, chosenLayoutHid, slots, visibilityGroups, pushChange]);

    return null;
}
