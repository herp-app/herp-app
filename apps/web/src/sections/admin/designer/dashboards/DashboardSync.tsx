import type { IDashboard, ILayoutSlotMapping, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import { buildPlacementSlotMappings, normalizeLoadedHostLayouts, type PlacedField } from '../_shared/layout/placedField';

/**
 * @file DashboardSync: keeps the dashboard designer's single `dashboard:update` ChangeOp in step
 * with the placer state and the layout choice. Placements are serialised by the shared wire
 * builders in placedField.ts (`buildPlacementSlotMappings`, `normalizeLoadedHostLayouts`), like
 * FormSync and DisplaySync, so a fresh load compares equal and pushes nothing.
 */

/**
 * Side-effect-only sync that watches the active layout choice and the
 * ElementPlacer's slot assignments, builds the dashboard's `layouts`
 * snapshot, and pushes a single `dashboard:update` ChangeOp into
 * DesignerSave. Mirrors `DisplaySync` minus the `entity` payload.
 */
export function DashboardSync({
    dashboard, dashboardHid, chosenLayoutHid,
}: {
    dashboard: IDashboard;
    dashboardHid: string;
    chosenLayoutHid?: string;
}) {
    const { pushChange } = useDesignerSave();
    const placer = useElementPlacer<PlacedField>();
    const dashboardChange = useChange('dashboard', dashboardHid);

    const { slotAssignments, elements } = placer.state;
    const slots = useMemo<ILayoutSlotMapping[]>(
        () => buildPlacementSlotMappings({ slotAssignments, elements }),
        [slotAssignments, elements],
    );

    const visibilityGroups = useMemo(
        () => placer.state.visibilityGroups ?? [],
        [placer.state.visibilityGroups],
    );

    const expectedDashboardData = useMemo<IValues>(() => {
        return {
            ...dashboard,
            layouts: chosenLayoutHid
                ? [{ layout: chosenLayoutHid, slots, ...(visibilityGroups.length ? { visibilityGroups } : {}) }]
                : [],
        } as unknown as IValues;
    }, [dashboard, chosenLayoutHid, slots, visibilityGroups]);

    useEffect(() => {
        const current: IValues = dashboardChange?.kind === 'update'
            ? (dashboardChange.data as IValues)
            : ({
                ...dashboard,
                layouts: chosenLayoutHid
                    ? [{ layout: chosenLayoutHid, slots, ...(visibilityGroups.length ? { visibilityGroups } : {}) }]
                    : [],
            } as unknown as IValues);
        if (isEqual(current, expectedDashboardData)) {
            if (!dashboardChange) {
                // Compare against the wire shape — backend populates
                // `dashboard.layouts` to depth 1, normalize before equal.
                const initialDashboardData = {
                    ...dashboard,
                    layouts: normalizeLoadedHostLayouts(dashboard),
                } as unknown as IValues;
                if (isEqual(initialDashboardData, expectedDashboardData)) return;
            } else {
                return;
            }
        }
        pushChange({
            type: 'dashboard',
            op: { kind: 'update', hid: dashboardHid, data: expectedDashboardData },
        });
    }, [expectedDashboardData, dashboardChange, dashboard, dashboardHid, chosenLayoutHid, slots, visibilityGroups, pushChange]);

    return null;
}
