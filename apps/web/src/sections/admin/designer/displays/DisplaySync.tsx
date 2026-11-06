import type { IDisplay, ILayoutSlotElement, ILayoutSlotMapping, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import type { PlacedField } from '../_shared/layout/placedField';
import { getHid } from '../../../../utils/helper';
import { normalizeSlotElementRefs } from '../../../../components/layout/elementUtils';
import { extractActionHids } from '../views/viewSidebar/extractActionHids';

/**
 * @file Pushes the display designer's edits (layout choice, slot assignments,
 * display settings) as one `display:update` into DesignerSave.
 */

/** Mirror of FormSync's loaded-form normalizer: collapse depth-1-populated
 *  slot.element values into the wire Block shape (`*Reference` carries a
 *  bare hid string). Without this `isEqual` fails on initial load and emits
 *  a phantom `display:update`. */
function normalizeLoadedDisplayLayouts(display: IDisplay): IValues['layouts'] {
    const layouts = (display as IDisplay & { layouts?: unknown[] }).layouts ?? [];
    return layouts.map((entry) => {
        const e = entry as { layout?: unknown; slots?: unknown[]; visibilityGroups?: unknown };
        return {
            layout: typeof e.layout === 'string'
                ? e.layout
                : (e.layout ? getHid(e.layout as Parameters<typeof getHid>[0]) : ''),
            ...(Array.isArray(e.visibilityGroups) && e.visibilityGroups.length
                ? { visibilityGroups: e.visibilityGroups }
                : {}),
            slots: (e.slots ?? []).map((slot) => {
                const s = slot as { slotId?: string; element?: unknown; widget?: unknown; condition?: unknown };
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
                    ...(s.condition ? { condition: s.condition } : {}),
                };
            }),
        };
    }) as IValues['layouts'];
}

// Loaded `slot.element` normalization is the shared, variant-agnostic
// `normalizeSlotElementRefs` (collapses populated `*Reference` fields to hids).

/**
 * Side-effect-only sync that watches the active layout choice and the
 * ElementPlacer's slot assignments, builds the display's `layouts` snapshot,
 * and pushes a single `display:update` ChangeOp into DesignerSave.
 *
 * Mirrors `FormSync`. Wire format:
 *   - `entity`           → hid string
 *   - `layouts[].layout` → hid string of the chosen layout
 *   - `layouts[].slots[].element` → Block shape (one variant key set)
 * TempHids on the variant's `*Reference` and on widget hids are rewritten
 * by `references.ts` at save time.
 */
export function DisplaySync({
    display, displayHid, entityHid, chosenLayoutHid, loadedDisplay,
}: {
    display: IDisplay;
    displayHid: string;
    entityHid: string;
    chosenLayoutHid?: string;
    /** The pristine loaded display (pre-edit). Used as the change-detection
     *  baseline so edits to non-layout fields (headerTitle, actions, metadata)
     *  are detected — comparing against the edited `display` would compare a
     *  value against itself and miss the change. Defaults to `display`. */
    loadedDisplay?: IDisplay;
}) {
    const baseline = loadedDisplay ?? display;
    const { pushChange } = useDesignerSave();
    const placer = useElementPlacer<PlacedField>();
    const displayChange = useChange('display', displayHid);

    const slots = useMemo<ILayoutSlotMapping[]>(() => {
        const out: ILayoutSlotMapping[] = [];
        for (const [slotId, ids] of Object.entries(placer.state.slotAssignments)) {
            for (const id of ids) {
                const el = placer.state.elements.find((e) => e.id === id);
                if (!el) continue;
                // Unset overrides go as null, never omitted (see ILayoutSlotMapping):
                // the API keeps an omitted key's previous value per array index.
                out.push({
                    slotId,
                    element: el.element,
                    widget: el.widget ?? null,
                    fieldDesign: el.fieldDesign ?? null,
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

    const expectedDisplayData = useMemo<IValues>(() => {
        return {
            ...display,
            entity: entityHid,
            layouts: chosenLayoutHid
                ? [{ layout: chosenLayoutHid, slots, ...(visibilityGroups.length ? { visibilityGroups } : {}) }]
                : [],
        } as unknown as IValues;
    }, [display, entityHid, chosenLayoutHid, slots, visibilityGroups]);

    useEffect(() => {
        const current: IValues = displayChange?.kind === 'update'
            ? (displayChange.data as IValues)
            : ({
                ...display,
                entity: entityHid,
                layouts: chosenLayoutHid
                    ? [{ layout: chosenLayoutHid, slots, ...(visibilityGroups.length ? { visibilityGroups } : {}) }]
                    : [],
            } as unknown as IValues);
        if (isEqual(current, expectedDisplayData)) {
            if (!displayChange) {
                // Compare wire shapes on both sides — like FormSync, the
                // backend populates `display.layouts` to depth 1 so the raw
                // value carries embedded objects where we emit hid strings.
                // Built from the PRISTINE loaded display (not the edited one)
                // so header-title / action / metadata edits register as a diff.
                const initialDisplayData = {
                    ...baseline,
                    entity: entityHid,
                    actions: extractActionHids(baseline.actions),
                    layouts: normalizeLoadedDisplayLayouts(baseline),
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
    }, [expectedDisplayData, displayChange, display, baseline, displayHid, entityHid, chosenLayoutHid, slots, visibilityGroups, pushChange]);

    return null;
}
