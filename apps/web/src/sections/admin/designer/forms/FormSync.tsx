import type { IForm, ILayoutSlotElement, ILayoutSlotMapping, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import type { PlacedField } from '../_shared/layout/placedField';
import { getHid } from '../../../../utils/helper';
import { asSlotElementBlock } from '../../../../components/layout/elementUtils';

/** Coerce a loaded form's `layouts` (populated by the backend to depth 1 —
 *  `layout` is an embedded ILayout object, `slots[].element` / `.widget` may
 *  also be populated) into the same Block-shape wire form `expectedFormData`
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
                // Backend populates `element` to depth 1 — could be an embedded
                // Block (`{ field: { fieldReference: { _hid, ... } } }`) or the
                // legacy string. `asSlotElementBlock` collapses both into the
                // Block shape with bare hid strings inside the `*Reference`
                // slots, matching the shape `expectedFormData` produces below.
                const element = normalizeElement(s.element);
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

/** Normalize a single loaded `slot.element` into the wire Block shape used
 *  by `expectedFormData`. The API populates `*Reference` fields to depth 1,
 *  so each variant's reference can arrive as an embedded `{_hid, label, …}`
 *  object — collapse those back to a bare hid string so deep-equal against
 *  the in-memory snapshot succeeds. */
function normalizeElement(raw: unknown): ILayoutSlotElement {
    const block = asSlotElementBlock(raw as ILayoutSlotMapping['element']);
    const out: ILayoutSlotElement = {};
    if (block.field) {
        const ref = block.field.fieldReference as unknown;
        out.field = {
            ...block.field,
            fieldReference: typeof ref === 'string'
                ? ref
                : getHid(ref as Parameters<typeof getHid>[0]),
        };
    }
    if (block.embeddedLayout) {
        const ref = block.embeddedLayout.embeddedReference as unknown;
        out.embeddedLayout = {
            ...block.embeddedLayout,
            embeddedReference: typeof ref === 'string'
                ? ref
                : getHid(ref as Parameters<typeof getHid>[0]),
        };
    }
    if (block.text) out.text = block.text;
    if (block.display) {
        const ref = block.display.displayReference as unknown;
        out.display = {
            ...block.display,
            displayReference: typeof ref === 'string'
                ? ref
                : getHid(ref as Parameters<typeof getHid>[0]),
        };
    }
    if (block.view) {
        const ref = block.view.viewReference as unknown;
        out.view = {
            ...block.view,
            viewReference: typeof ref === 'string'
                ? ref
                : getHid(ref as Parameters<typeof getHid>[0]),
        };
    }
    return out;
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
 * Wire format:
 *   - `entity`           → hid string (not the embedded entity object)
 *   - `layouts[].layout` → hid string of the chosen layout
 *   - `layouts[].slots[].element` → Block-shape (one variant key set;
 *     `field.fieldReference` / `embeddedLayout.embeddedReference` / …).
 *     See notes/STANDALONE_LAYOUT_ELEMENTS.md for the design.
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
                // Emit Block shape. `el.fieldHid` is the placement target;
                // ordinary fields use the `field` variant. Embedded-layout
                // placements (hid starts with `LayoutEmbedded.`) re-route
                // into the `embeddedLayout` variant so save / yml see the
                // right path. Other variants (text/display/view) ride along
                // once the placer surface emits them.
                const element: ILayoutSlotElement = el.fieldHid.startsWith('LayoutEmbedded.')
                    ? { embeddedLayout: { embeddedReference: el.fieldHid } }
                    : { field: { fieldReference: el.fieldHid } };
                out.push({
                    slotId,
                    element,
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
