import type { IForm, ILayoutSlotMapping, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import { buildPlacementSlotMappings, normalizeLoadedHostLayouts, type PlacedField } from '../_shared/layout/placedField';
import { extractActionHids } from '../views/viewSidebar/extractActionHids';

/**
 * @file FormSync: keeps the form designer's single `form:update` ChangeOp in step with the
 * placer state and the layout choice. Placements are serialised by the shared wire builders in
 * placedField.ts (`buildPlacementSlotMappings`, `normalizeLoadedHostLayouts`), like DisplaySync
 * and DashboardSync, so a fresh load compares equal and pushes nothing.
 */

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
 *     See notes/STANDALONE_LAYOUT_ELEMENTS.md for the design.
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

    const { slotAssignments, elements } = placer.state;
    const slots = useMemo<ILayoutSlotMapping[]>(
        () => buildPlacementSlotMappings({ slotAssignments, elements }),
        [slotAssignments, elements],
    );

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
                    layouts: normalizeLoadedHostLayouts(baseline),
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
