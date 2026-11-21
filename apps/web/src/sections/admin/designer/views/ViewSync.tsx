import type { IView, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import { getHid } from '../../../../utils/helper';

/**
 * @file Pushes the view designer's edited view as one `view:update` change, in the persisted wire
 * shape: every reference (entity, columns, displays, forms, menus of all view types incl. list and
 * detail) collapsed to its hid, the derived `filterSchema` dropped.
 */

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
    const viewType = v.viewType as { table?: unknown; kanban?: unknown; cardList?: unknown; listDetail?: unknown } | undefined;
    if (viewType) {
        const next: { table?: unknown; kanban?: unknown; cardList?: unknown; listDetail?: unknown } = {};
        if (viewType.table) next.table = normalizeTable(viewType.table);
        if (viewType.kanban) next.kanban = normalizeKanban(viewType.kanban);
        if (viewType.cardList) next.cardList = normalizeCardList(viewType.cardList);
        if (viewType.listDetail) next.listDetail = normalizeListDetail(viewType.listDetail);
        out.viewType = next;
    }
    // `filterSchema` is DERIVED by the backend from the entity for the runtime
    // filter bar — it is never persisted (the yml has no `filterSchema`). The
    // designer load carries the populated object; drop it so it neither bloats
    // the wire payload nor skews change-detection.
    delete (out as Record<string, unknown>).filterSchema;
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

function normalizeCardList(raw: unknown): unknown {
    const c = raw as Record<string, unknown>;
    const flatten = (v: unknown) => v === undefined || typeof v === 'string'
        ? v
        : getHid(v as Parameters<typeof getHid>[0]);
    const itemActions = Array.isArray(c.itemActions) ? c.itemActions.map((a) => typeof a === 'string'
        ? a
        : (a ? getHid(a as Parameters<typeof getHid>[0]) : a)) : c.itemActions;
    return {
        ...c,
        display: flatten(c.display),
        ...(itemActions !== undefined ? { itemActions } : {}),
    };
}

function normalizeListDetail(raw: unknown): unknown {
    const l = raw as Record<string, unknown>;
    const flatten = (v: unknown) => v === undefined || typeof v === 'string'
        ? v
        : getHid(v);
    const itemActions = Array.isArray(l.itemActions) ? l.itemActions.map((a) => typeof a === 'string'
        ? a
        : (a ? getHid(a) : a)) : l.itemActions;
    // `detailAction` is optional: only carried when set (or explicitly cleared
    // to ''), so a view without one keeps the clean persisted shape.
    return {
        ...l,
        display: flatten(l.display),
        ...(l.detailAction !== undefined ? { detailAction: flatten(l.detailAction) } : {}),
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

    // Push the CLEAN wire shape — references collapsed to hids, derived
    // `filterSchema` dropped — not the deeply-populated in-memory view. This
    // matches the persisted yml shape, keeps the payload small, and makes the
    // change-detection compare like-for-like against the normalized baseline
    // (otherwise the populated-vs-hid mismatch forces a phantom push of the
    // whole loaded view on mount, and edits can be saved against a stale
    // populated snapshot instead of the user's change).
    const expectedViewData = useMemo<IValues>(() => normalizeLoadedView(view), [view]);

    useEffect(() => {
        const current: IValues = viewChange?.kind === 'update'
            ? (viewChange.data as IValues)
            : normalizeLoadedView(view);
        if (isEqual(current, expectedViewData)) {
            if (!viewChange) {
                // Nothing changed vs the pristine loaded view → no op needed.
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
