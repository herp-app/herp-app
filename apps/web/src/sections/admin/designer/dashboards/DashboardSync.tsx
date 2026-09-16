import type { IDashboard, ILayoutSlotElement, ILayoutSlotMapping, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import type { PlacedField } from '../_shared/layout/placedField';
import { getHid } from '../../../../utils/helper';
import { asSlotElementBlock } from '../../../../components/layout/elementUtils';

/** Mirror of DisplaySync.normalizeLoadedDisplayLayouts. Collapses depth-1
 *  populated `*Reference` values back to bare hid strings so `isEqual`
 *  against the in-memory snapshot succeeds on initial load. */
function normalizeLoadedDashboardLayouts(dashboard: IDashboard): IValues['layouts'] {
    const layouts = (dashboard as IDashboard & { layouts?: unknown[] }).layouts ?? [];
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
                    ...(s.condition ? { condition: s.condition } : {}),
                };
            }),
        };
    }) as IValues['layouts'];
}

/** Collapses each variant's `*Reference` populated object back to a bare
 *  hid string. Mirror of DisplaySync.normalizeElement. */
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
                    layouts: normalizeLoadedDashboardLayouts(dashboard),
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
