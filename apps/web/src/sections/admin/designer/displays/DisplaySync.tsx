import type { IDisplay, ILayoutSlotMapping, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import { buildPlacementSlotMappings, normalizeLoadedHostLayouts, type PlacedField } from '../_shared/layout/placedField';
import { extractActionHids } from '../views/viewSidebar/extractActionHids';

/**
 * @file DisplaySync: keeps the display designer's single `display:update` ChangeOp in step with
 * the placer state, the layout choice and the metadata edits. Placements are serialised by the
 * shared wire builders in placedField.ts (`buildPlacementSlotMappings`,
 * `normalizeLoadedHostLayouts`), like FormSync and DashboardSync, so a fresh load compares equal
 * and pushes nothing.
 */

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
 * by `references.ts` at save time. See notes/STANDALONE_LAYOUT_ELEMENTS.md.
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

    const { slotAssignments, elements } = placer.state;
    const slots = useMemo<ILayoutSlotMapping[]>(
        () => buildPlacementSlotMappings({ slotAssignments, elements }),
        [slotAssignments, elements],
    );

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
                    layouts: normalizeLoadedHostLayouts(baseline),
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
