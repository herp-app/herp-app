import type { IView, IValues, ViewTypeKey } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import { getHid } from '../../../../utils/helper';
import { VIEW_TYPE_DESIGNERS, VIEW_TYPE_DESIGNER_KEYS } from './viewTypeDesigner';

/**
 * @file Pushes the view designer's edited view as one `view:update` change, in the persisted wire
 * shape: every reference (entity, actions and the references of the view type) collapsed to its
 * hid, the derived `filterSchema` dropped. How a view type collapses its references is in its
 * entry of the view type registry (viewTypeDesigner.ts).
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
    const viewType = v.viewType as Partial<Record<ViewTypeKey, unknown>> | undefined;
    if (viewType) {
        // Every view type the view holds is collapsed. A key that is no view type is dropped.
        const next: Partial<Record<ViewTypeKey, unknown>> = {};
        for (const key of VIEW_TYPE_DESIGNER_KEYS) {
            if (viewType[key]) next[key] = VIEW_TYPE_DESIGNERS[key].normalize(viewType[key]);
        }
        out.viewType = next;
    }
    // `filterSchema` is DERIVED by the backend from the entity for the runtime
    // filter bar — it is never persisted (the yml has no `filterSchema`). The
    // designer load carries the populated object; drop it so it neither bloats
    // the wire payload nor skews change-detection.
    delete (out as Record<string, unknown>).filterSchema;
    return out;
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
