import type { IView, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import { getHid } from '../../../../utils/helper';

/**
 * Collapses populated cross-resource references (`entity`, kanban
 * `cardDisplay` / `editForm`, table column `field`, action menus, …) back
 * to bare hid strings so `isEqual` against the in-memory edited view
 * succeeds on initial load — the API populates these to depth 1, while
 * the editor stores them as plain hids until a save round-trips them.
 */
function normalizeLoadedView(view: IView): IValues {
    const v = view as IValues;
    const out: IValues = { ...v };
    if (v.entity) {
        out.entity = typeof v.entity === 'string'
            ? v.entity
            : getHid(v.entity as Parameters<typeof getHid>[0]);
    }
    if (Array.isArray(v.actions)) {
        out.actions = v.actions.map((a) => typeof a === 'string'
            ? a
            : (a ? getHid(a as Parameters<typeof getHid>[0]) : a));
    }
    const viewType = v.viewType as { table?: unknown; kanban?: unknown } | undefined;
    if (viewType) {
        const next: { table?: unknown; kanban?: unknown } = {};
        if (viewType.table) next.table = normalizeTable(viewType.table);
        if (viewType.kanban) next.kanban = normalizeKanban(viewType.kanban);
        out.viewType = next;
    }
    return out;
}

function normalizeTable(raw: unknown): unknown {
    const t = raw as { columns?: unknown[]; rowActions?: unknown[] } & Record<string, unknown>;
    const columns = Array.isArray(t.columns) ? t.columns.map((c) => {
        const col = c as { field?: unknown } & Record<string, unknown>;
        const field = col.field === undefined || typeof col.field === 'string'
            ? col.field
            : getHid(col.field as Parameters<typeof getHid>[0]);
        return { ...col, ...(field !== undefined ? { field } : {}) };
    }) : t.columns;
    const rowActions = Array.isArray(t.rowActions) ? t.rowActions.map((a) => typeof a === 'string'
        ? a
        : (a ? getHid(a as Parameters<typeof getHid>[0]) : a)) : t.rowActions;
    return { ...t, ...(columns !== undefined ? { columns } : {}), ...(rowActions !== undefined ? { rowActions } : {}) };
}

function normalizeKanban(raw: unknown): unknown {
    const k = raw as Record<string, unknown>;
    const flatten = (v: unknown) => v === undefined || typeof v === 'string'
        ? v
        : getHid(v as Parameters<typeof getHid>[0]);
    const itemActions = Array.isArray(k.itemActions) ? k.itemActions.map((a) => typeof a === 'string'
        ? a
        : (a ? getHid(a as Parameters<typeof getHid>[0]) : a)) : k.itemActions;
    return {
        ...k,
        columns: flatten(k.columns),
        weight: flatten(k.weight),
        cardDisplay: flatten(k.cardDisplay),
        editForm: flatten(k.editForm),
        ...(itemActions !== undefined ? { itemActions } : {}),
    };
}

/**
 * Side-effect-only sync that watches the edited view snapshot and pushes
 * a single `view:update` ChangeOp into DesignerSave whenever it diverges
 * from the loaded baseline. Mirrors `DashboardSync` but simpler — views
 * don't host a layout, so there's no slot/element merging here.
 */
export function ViewSync({
    view, viewHid, loadedView,
}: {
    view: IView;
    viewHid: string;
    /** Pristine loaded view (pre-edit), used as the change-detection baseline so
     *  edits to scalar fields (e.g. defaultFilter, metadata) register as a diff
     *  rather than being compared against the edited snapshot. Defaults to `view`. */
    loadedView?: IView;
}) {
    const { pushChange } = useDesignerSave();
    const viewChange = useChange('view', viewHid);
    const baseline = loadedView ?? view;

    const expectedViewData = useMemo<IValues>(() => view as unknown as IValues, [view]);

    useEffect(() => {
        const current: IValues = viewChange?.kind === 'update'
            ? (viewChange.data as IValues)
            : (view as unknown as IValues);
        if (isEqual(current, expectedViewData)) {
            if (!viewChange) {
                // Compare against the wire shape of the PRISTINE loaded view
                // (backend populates references to depth 1; normalize first) so
                // scalar-only edits aren't masked by comparing edited-to-edited.
                const baselineData = normalizeLoadedView(baseline);
                if (isEqual(baselineData, expectedViewData)) return;
            } else {
                return;
            }
        }
        pushChange({
            type: 'view',
            op: { kind: 'update', hid: viewHid, data: expectedViewData },
        });
    }, [expectedViewData, viewChange, view, baseline, viewHid, pushChange]);

    return null;
}
