import type { IFilter, IQuery, IValues, IView, IViewState, ISavedViewFilter, ISelectionOptions, ISelectionState, ViewLocalSave } from 'herp-types';
import type { IContextRequestGate } from '../../app/dataContext/useContextRequestGate';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { atom, useAtomValue, useSetAtom } from 'jotai';
import { ScopeProvider } from 'jotai-scope';
import * as _ from "lodash";
import useContent from '../../utils/useContent';
import { getKanbanColumnFieldName, getKanbanOrderFieldName } from './kanban/ViewKanbanUtils';
import { viewBlockSettingsOf, viewTypeBehaviorOf } from './viewTypeBehaviors';
import { isOfType, getHid } from '../../utils/helper';
import useMergedViewFilter from './useMergedViewFilter';
import useEntityArrival from './useEntityArrival';
import { hasFilterConditions } from './viewQueryHelpers';

/**
 * @file State of a rendered view: data, query, settings, selection and open-record atoms, their
 * persistence, and the provider that loads the view's data. The request path carries the bundle
 * NAME (see `contentPathOf`), like the content events do. Every view loads again a short random
 * time after a record of its entity is created or deleted. A view whose view type sets
 * `refetchOnUpdate` (see viewTypeBehaviors.ts, today list + detail) and a view with a
 * fixed filter (its own `defaultFilter` or the filter of its placement) also load again after an
 * update, because an update can move a record into them. A delete of a row the view shows loads
 * at once instead. An update of a shown row loads at once, too, and a view type with
 * `refetchOnUpdate` loads again after the wait as well. A view that waits for a context value at
 * that time loads nothing. What is different for a view type comes from the registry in
 * viewTypeBehaviors.ts.
 * The provider merges the filters with useMergedViewFilter and listens to the content events with
 * useEntityArrival. A view type with `ownLoading` (planner, calendar) loads its records itself.
 * For it the provider sends no list request and never shows loading, but it still resolves the
 * filters and publishes them. Such a view type reads the query of its main entity from
 * `viewSendableQueryAtom`, so it does not resolve the same filter a second time. This is also the
 * only place where it gets the filter of the placement. The query holds the filter, q, sort and
 * populate, but no paging. A calendar with one source adds the filter of its source under `$and`,
 * see useMergedViewFilter.
 */

const localStorageKey = "views";

// --- State Atoms (scoped per ViewProvider via ScopeProvider) ---

export const viewDataAtom = atom<IViewState["data"]>({ data: [], length: 0 });
viewDataAtom.debugLabel = 'View:data';

export const viewDataFetchingAtom = atom(false);
viewDataFetchingAtom.debugLabel = 'View:dataFetching';

export const viewQueryAtom = atom<IQuery>({});
viewQueryAtom.debugLabel = 'View:query';

export const viewSelectedAtom = atom<string[]>([]);
viewSelectedAtom.debugLabel = 'View:selected';

/** The record a list + detail view shows beside its list when the view keeps it itself (embedded,
 *  outside a tab page — see ViewRecordBindingContext). Apart from the selection: a search or a
 *  filter change leaves it open. */
export const viewOpenRecordAtom = atom<string | undefined>(undefined);
viewOpenRecordAtom.debugLabel = 'View:openRecord';

/** Selection mode of this view instance — undefined outside selection mode.
 *  Injected by a host (reference picker, `host: true`) or started by the user
 *  through the "Select multiple" toggle. `options.max === 1` is single mode. */
export const viewSelectionAtom = atom<ISelectionState | undefined>(undefined);
viewSelectionAtom.debugLabel = 'View:selection';

/** A host's "apply this selection now" — set by a picker so a double-click on
 *  an entry commits it immediately (see applyViewSelectionAtom). Undefined for
 *  a plain view or a user-started selection. */
export const viewSelectionApplyAtom = atom<((hids: string[]) => void) | undefined>(undefined);
viewSelectionApplyAtom.debugLabel = 'View:selectionApply';

/** The request path the view loads from (`content/<bundle name>/<entity>`), for
 *  sibling endpoints like `…/hids`. */
export const viewRequestPathAtom = atom<string | undefined>(undefined);
viewRequestPathAtom.debugLabel = 'View:requestPath';

/** The query the list is ACTUALLY fetched with: the live query plus the
 *  resolved always-appended base filter. Published so "select all matching"
 *  asks the server for exactly the records the list shows. */
export const viewEffectiveQueryAtom = atom<IQuery>({});
viewEffectiveQueryAtom.debugLabel = 'View:effectiveQuery';

/** The keys of the list query a view type that loads its records itself may use. */
const OWN_LOADING_QUERY_KEYS = ["filter", "q", "sort", "populate"] as const;

/** The query of the main entity for a view type that loads its records itself. */
export type IViewOwnLoadingQuery = Pick<IQuery, typeof OWN_LOADING_QUERY_KEYS[number]>;

/** What a view type that loads its records itself reads for its main entity. */
export interface IViewSendableQuery {
    /**
     * The last query the view could send. It holds the merged and resolved filter (the view filter,
     * the filter of the placement and the filter of the user), the search text `q`, the sort and the
     * populate of the view type. It never holds the paging of the list (skip, limit), because the
     * view type loads in its own chunks or pages. Undefined until the first one and while the view
     * has no request path. While `blocked` it stays the last one, so it never holds a placeholder.
     */
    query?: IViewOwnLoadingQuery;
    /** The filter waits for a context value. Send no new request now. */
    blocked: boolean;
    /** The wait is longer than its grace period. Show no records, the view shows the hint. */
    stalled: boolean;
}

/** The sendable query for a view type with `ownLoading` (planner, calendar). The provider resolves
 *  the filters once and publishes the result here. A planner or a calendar uses it for its main
 *  entity, and calls useMergedViewFilter only for its other filters (a calendar source, the
 *  capacity limits). Other view types do not get it, their list request is in viewEffectiveQueryAtom. */
export const viewSendableQueryAtom = atom<IViewSendableQuery>({ blocked: false, stalled: false });
viewSendableQueryAtom.debugLabel = 'View:sendableQuery';

export const viewSettingsAtom = atom<IViewState["settings"]>({});
viewSettingsAtom.debugLabel = 'View:settings';

/** Read-only configuration from Props -- never changes after init */
export const viewConfigAtom = atom<IView>(undefined as unknown as IView);
viewConfigAtom.debugLabel = 'View:config';

// --- localStorage persist helper ---

function persistViewToLocalStorage(configHid: string, query: IQuery, settings: IViewState["settings"]) {
    const views = JSON.parse(localStorage.getItem(localStorageKey) ?? "{}") as Record<string, ViewLocalSave>;
    localStorage.setItem(localStorageKey, JSON.stringify({
        ...views,
        // Preserve the per-view saved `userFilters` when updating query/settings.
        [configHid]: { ...views[configHid], query, settings },
    }));
}

/** Persist the per-view user-saved filters (preserving query/settings). */
function persistUserFiltersToLocalStorage(configHid: string, userFilters: Array<ISavedViewFilter>) {
    const views = JSON.parse(localStorage.getItem(localStorageKey) ?? "{}") as Record<string, ViewLocalSave>;
    const existing = views[configHid] ?? { query: {} as IQuery };
    localStorage.setItem(localStorageKey, JSON.stringify({
        ...views,
        [configHid]: { ...existing, userFilters },
    }));
}

/** Persist the per-view active saved-filter label (so the badge label survives
 *  reload alongside the persisted query). */
function persistActiveFilterLabelToLocalStorage(configHid: string, activeFilterLabel: string | undefined) {
    const views = JSON.parse(localStorage.getItem(localStorageKey) ?? "{}") as Record<string, ViewLocalSave>;
    const existing = views[configHid] ?? { query: {} as IQuery };
    localStorage.setItem(localStorageKey, JSON.stringify({
        ...views,
        [configHid]: { ...existing, activeFilterLabel },
    }));
}

// --- Action Atoms ---

/** Set data from fetch result. Applies kanban sort if applicable. */
export const setViewDataAtom = atom(null, (get, set, data: IViewState["data"]) => {
    const config = get(viewConfigAtom);
    const query = get(viewQueryAtom);

    // When kanban orderFieldName is known then resort the request to use orderField values. This is independent to the set sorting.
    const orderFieldNameKanban = getKanbanOrderFieldName(config);
    if (orderFieldNameKanban && query?.sort && data && query.sort[orderFieldNameKanban]) {
        data = {
            ...data,
            data: [...data.data].sort((a, b) => Number(a[orderFieldNameKanban]) - Number(b[orderFieldNameKanban])),
        };
    }

    set(viewDataAtom, data);
    set(viewDataFetchingAtom, false);
});
setViewDataAtom.debugLabel = 'View:setData';

/** Update a single item in the data array */
export const setViewDataItemAtom = atom(null, (get, set, itemData: IValues) => {
    const current = get(viewDataAtom);
    if (!current) return;
    const indexToChange = current.data.findIndex(entry => entry._hid === itemData._hid);
    if (indexToChange >= 0) {
        const newData = [...current.data];
        newData[indexToChange] = { ...newData[indexToChange], ...itemData };
        set(viewDataAtom, { ...current, data: newData });
    }
    set(viewDataFetchingAtom, false);
});
setViewDataItemAtom.debugLabel = 'View:setDataItem';

/** Kanban: reorder card within/across columns */
export const kanbanSetIndexAtom = atom(null, (get, set, action: {
    item: IValues;
    toIndex?: number;
    column?: string;
    place?: "above" | "below";
}) => {
    const current = get(viewDataAtom);
    const config = get(viewConfigAtom);
    if (!current) return;

    const orderFieldName = getKanbanOrderFieldName(config);
    const columnFieldName = getKanbanColumnFieldName(config);
    let dataItems = [...current.data.map(d => ({ ...d }))];

    if (action.place && orderFieldName) {
        const oldIndex = Number(action.item[orderFieldName]);
        const toIndex = action.toIndex !== undefined ? action.toIndex
            // get last index of a column when no toIndex is given
            : action.column && columnFieldName && dataItems.length > 0 && dataItems.filter(item => item[columnFieldName] === action.column).length > 0 ? Number(dataItems.filter(item => item[columnFieldName] === action.column).sort((a, b) => Number(b[orderFieldName]) - Number(a[orderFieldName]))[0][orderFieldName])
            // keep index
            : oldIndex;
        const direction = oldIndex > toIndex ? 1 : -1;
        const indexToSet = direction > 0 && action.place === "below" ? toIndex + 1
            : direction < 0 && action.place === "above" ? toIndex - 1
            : toIndex;
        const upperIndex = Math.max(oldIndex ? oldIndex : dataItems.length, indexToSet);
        const lowerIndex = Math.min(oldIndex ? oldIndex : dataItems.length, indexToSet);

        for (const dataItem of dataItems) {
            if (oldIndex === indexToSet) continue;
            const currentItemIndex = Number(dataItem[orderFieldName]);

            // Move all cards in between
            if (currentItemIndex >= lowerIndex && currentItemIndex <= upperIndex) {
                dataItem[orderFieldName] = Number(dataItem[orderFieldName]) + direction;
            }
            if (dataItem._hid === action.item._hid) {
                dataItem[orderFieldName] = indexToSet;
            }
        }
    }

    for (const dataItem of dataItems) {
        if (action.column && columnFieldName && dataItem._hid === action.item._hid) {
            dataItem[columnFieldName] = action.column;
        }
    }

    // Sort the new indexes when query has the orderFieldName as sort criteria
    const query = get(viewQueryAtom);
    if (orderFieldName && query?.sort && query.sort[orderFieldName]) {
        dataItems.sort((a, b) => Number(a[orderFieldName]) - Number(b[orderFieldName]));
    }

    set(viewDataAtom, { ...current, data: dataItems });
    set(viewDataFetchingAtom, false);
});
kanbanSetIndexAtom.debugLabel = 'View:kanbanSetIndex';

/** Set query + persist to localStorage. Refetch happens automatically via liveQuery -> useContent. */
export const setViewQueryAtom = atom(null, (get, set, queryPatch: Partial<IQuery>) => {
    const currentQuery = get(viewQueryAtom);
    let newQuery: IQuery = { ...currentQuery, ...queryPatch };

    // remove filter when key exists but is undefined
    if (queryPatch.hasOwnProperty("filter") && queryPatch.filter === undefined) delete newQuery.filter;

    if (!_.isEqual(currentQuery, newQuery)) {
        // A different result set invalidates the selection — "select all
        // matching" refers to the current filter. Paging and sorting keep it.
        if (!_.isEqual(currentQuery.filter, newQuery.filter) || currentQuery.q !== newQuery.q) {
            set(viewSelectedAtom, []);
        }
        set(viewQueryAtom, newQuery);
        const config = get(viewConfigAtom);
        // A view type that loads its records itself gets no list data from here, and only list data
        // would end the loading again.
        if (!viewTypeBehaviorOf(config).ownLoading) set(viewDataFetchingAtom, true);

        const settings = get(viewSettingsAtom);
        persistViewToLocalStorage(getHid(config._hid), newQuery, settings);
    }
});
setViewQueryAtom.debugLabel = 'View:setQuery';

/** Toggle selection of a single item. Single mode (`max: 1`) swaps the pick,
 *  a multi selection refuses beyond `max` (the controls are disabled then). */
export const selectViewItemAtom = atom(null, (get, set, id: string) => {
    const selection = get(viewSelectionAtom);
    const current = [...get(viewSelectedAtom)];
    const max = selection?.options.max;

    const index = current.indexOf(id);
    if (index >= 0) {
        current.splice(index, 1);
        set(viewSelectedAtom, current);
        return;
    }
    if (max === 1) {
        set(viewSelectedAtom, [id]);
        return;
    }
    if (max && current.length >= max) {
        return;
    }
    set(viewSelectedAtom, [...current, id]);
});
selectViewItemAtom.debugLabel = 'View:select';

/** Double-click on an entry: make sure it is selected (single mode: it becomes
 *  THE pick, multi mode: it joins the selection when `max` allows) and hand the
 *  resulting selection to the host's apply callback, when there is one. Never
 *  toggles — the second click of a double-click must not undo the first. */
export const applyViewSelectionAtom = atom(null, (get, set, hid: string) => {
    const selection = get(viewSelectionAtom);
    const current = get(viewSelectedAtom);
    const max = selection?.options.max;
    let next = current;
    if (max === 1) {
        next = [hid];
    } else if (!current.includes(hid) && (!max || current.length < max)) {
        next = [...current, hid];
    }
    if (next !== current) {
        set(viewSelectedAtom, next);
    }
    get(viewSelectionApplyAtom)?.(next);
});
applyViewSelectionAtom.debugLabel = 'View:applySelection';

/** Replace the selection (select page / select all matching) — capped to `max`. */
export const setViewSelectionAtom = atom(null, (get, set, hids: string[]) => {
    const max = get(viewSelectionAtom)?.options.max;
    const unique = [...new Set(hids)];
    set(viewSelectedAtom, max ? unique.slice(0, max) : unique);
});
setViewSelectionAtom.debugLabel = 'View:setSelection';

/** Clear all selections */
export const clearViewSelectionAtom = atom(null, (_get, set) => {
    set(viewSelectedAtom, []);
});
clearViewSelectionAtom.debugLabel = 'View:clearSelection';

/** Enter selection mode at runtime — the "Select multiple" toggle. Starts empty. */
export const startViewSelectionAtom = atom(null, (_get, set, options?: ISelectionOptions) => {
    set(viewSelectedAtom, []);
    set(viewSelectionAtom, { options: options ?? {}, host: false });
});
startViewSelectionAtom.debugLabel = 'View:startSelection';

/** Leave a user-started selection: reset it and return to the normal mode. A
 *  host-injected selection (picker) only resets. */
export const closeViewSelectionAtom = atom(null, (get, set) => {
    set(viewSelectedAtom, []);
    if (!get(viewSelectionAtom)?.host) {
        set(viewSelectionAtom, undefined);
    }
});
closeViewSelectionAtom.debugLabel = 'View:closeSelection';

/** Set view settings + persist to localStorage */
export const setViewSettingsAtom = atom(null, (get, set, newSettings: IViewState["settings"]) => {
    const current = get(viewSettingsAtom);
    set(viewSettingsAtom, { ...current, ...newSettings });

    const config = get(viewConfigAtom);
    const query = get(viewQueryAtom);
    persistViewToLocalStorage(getHid(config._hid), query, { ...current, ...newSettings });
});
setViewSettingsAtom.debugLabel = 'View:setSettings';

/** User-saved reusable filters for this view (seeded from localStorage on init). */
export const viewUserFiltersAtom = atom<Array<ISavedViewFilter>>([]);
viewUserFiltersAtom.debugLabel = 'View:userFilters';

/** Label of the currently-applied saved filter (predefined or user), else
 *  undefined. Drives the filter button's badge (label vs. count); cleared when
 *  the user edits the live filter. */
export const activeFilterLabelAtom = atom<string | undefined>(undefined);
activeFilterLabelAtom.debugLabel = 'View:activeFilterLabel';

/** Set the active saved-filter label + persist (so it survives reload). */
export const setActiveFilterLabelAtom = atom(null, (get, set, label: string | undefined) => {
    set(activeFilterLabelAtom, label);
    const config = get(viewConfigAtom);
    if (config?._hid) persistActiveFilterLabelToLocalStorage(getHid(config._hid), label);
});
setActiveFilterLabelAtom.debugLabel = 'View:setActiveFilterLabel';

/** Add (or replace by label) a user filter + persist to localStorage. */
export const addViewUserFilterAtom = atom(null, (get, set, filter: ISavedViewFilter) => {
    const next = [...get(viewUserFiltersAtom).filter((f) => f.label !== filter.label), filter];
    set(viewUserFiltersAtom, next);
    const config = get(viewConfigAtom);
    if (config?._hid) persistUserFiltersToLocalStorage(getHid(config._hid), next);
});
addViewUserFilterAtom.debugLabel = 'View:addUserFilter';

/** Remove a user filter by label + persist. */
export const removeViewUserFilterAtom = atom(null, (get, set, label: string) => {
    const next = get(viewUserFiltersAtom).filter((f) => f.label !== label);
    set(viewUserFiltersAtom, next);
    const config = get(viewConfigAtom);
    if (config?._hid) persistUserFiltersToLocalStorage(getHid(config._hid), next);
});
removeViewUserFilterAtom.debugLabel = 'View:removeUserFilter';

/** The RESOLVED always-appended base filter (view default + placement, pills
 *  resolved, empty values dropped) — what actually scopes the list. Read by
 *  the filter bar to detect a pinned source record and swap in the scoped
 *  runtime-attribute filter schema. */
export const viewResolvedBaseFilterAtom = atom<IFilter | undefined>(undefined);
viewResolvedBaseFilterAtom.debugLabel = 'View:resolvedBaseFilter';

/** Why the list sends no request: set once the wait for a missing context value
 *  of its filter stalled (see useContextRequestGate), undefined otherwise. */
export const viewContextWaitAtom = atom<Pick<IContextRequestGate, "waitingFor" | "error"> | undefined>(undefined);
viewContextWaitAtom.debugLabel = 'View:contextWait';

// --- All atoms that must be scoped per ViewProvider instance ---

const scopedAtoms = [
    viewDataAtom, viewDataFetchingAtom, viewQueryAtom, viewSelectedAtom, viewOpenRecordAtom,
    viewSelectionAtom, viewSelectionApplyAtom, viewRequestPathAtom, viewEffectiveQueryAtom, viewSendableQueryAtom,
    viewSettingsAtom, viewConfigAtom, viewUserFiltersAtom, activeFilterLabelAtom,
    setViewDataAtom, setViewDataItemAtom, kanbanSetIndexAtom,
    setViewQueryAtom, selectViewItemAtom, applyViewSelectionAtom, setViewSelectionAtom, clearViewSelectionAtom,
    startViewSelectionAtom, closeViewSelectionAtom, setViewSettingsAtom,
    addViewUserFilterAtom, removeViewUserFilterAtom, setActiveFilterLabelAtom,
    viewResolvedBaseFilterAtom, viewContextWaitAtom,
];

// --- Provider (scoped via jotai-scope -- global atoms like tabAtom remain accessible) ---

type ViewProviderProps = {
    data?: IViewState["data"];
    query?: Partial<IViewState["query"]>;
    configuration: IView;
    selected?: IViewState["selected"];
    /** Host-injected selection mode (a reference picker): the view starts in
     *  selection mode with these constraints and cannot leave it. Without it
     *  the user may start a selection through the filter bar's toggle. */
    selection?: ISelectionOptions;
    /** Host callback for "select and apply" (a double-click on an entry): receives
     *  the selection including the double-clicked entry. Pickers commit with it. */
    onSelectionApply?: (hids: string[]) => void;
    /** Where the view loads its list from: `content/<bundle name>/<entity>`, built with
     *  `contentPathOf`. The arrival refetch listens to the content events of this bundle and
     *  entity. Empty means "not yet": the view loads nothing until the host hands the path. */
    requestPath?: string;
    /** Placement-level always-appended base filter (JSON-serialized IFilter,
     *  may contain herp-expressions). ANDed with the view's own `defaultFilter`
     *  and the user's live filter at fetch time; never shown in the filter bar. */
    baseFilter?: string;
    children: React.ReactNode;
};

export function ViewProvider(props: ViewProviderProps) {
    return (
        <ScopeProvider atoms={scopedAtoms}>
            <ViewProviderInner {...props} />
        </ScopeProvider>
    );
}

function ViewProviderInner({ data: propData, query: propQuery, configuration, selected, selection, onSelectionApply, requestPath, baseFilter: placementFilter, children }: ViewProviderProps) {
    const loadedIds = useRef<Array<string>>([]);
    const setData = useSetAtom(setViewDataAtom);
    const setConfig = useSetAtom(viewConfigAtom);
    const setDataAtom = useSetAtom(viewDataAtom);
    const setFetching = useSetAtom(viewDataFetchingAtom);
    const setQuery = useSetAtom(viewQueryAtom);
    const setSelected = useSetAtom(viewSelectedAtom);
    const setSelection = useSetAtom(viewSelectionAtom);
    const setSelectionApply = useSetAtom(viewSelectionApplyAtom);
    const setRequestPath = useSetAtom(viewRequestPathAtom);
    const setEffectiveQuery = useSetAtom(viewEffectiveQueryAtom);
    const setSendableQuery = useSetAtom(viewSendableQueryAtom);
    const setSettings = useSetAtom(viewSettingsAtom);
    const setUserFilters = useSetAtom(viewUserFiltersAtom);
    const setActiveFilterLabel = useSetAtom(activeFilterLabelAtom);
    const setContextWait = useSetAtom(viewContextWaitAtom);

    const loadedViewData: ViewLocalSave = useMemo(() => {
        const views = JSON.parse(localStorage.getItem(localStorageKey) ? String(localStorage.getItem(localStorageKey)) : "{}") as {[keys: string] : IQuery | ViewLocalSave};
        const resolved = views[getHid(configuration._hid)] ? views[getHid(configuration._hid)] : {};
        if (!isOfType<ViewLocalSave>(resolved, "query")) {
            return {query: resolved};
        }
        return resolved;
    }, [configuration._hid]);

    // What is different for the view type of this view comes from the registry
    const viewTypeBehavior = viewTypeBehaviorOf(configuration);

    // Generate default Queries depending on viewType
    const defaultQueryByViewType: IQuery = viewTypeBehavior.defaultQuery?.(configuration) ?? {};

    // Config-level defaults from the view itself. `defaultSort` is a serialized
    // IListSort; `defaultLimit` a number. They seed the initial query — and when
    // the matching control is hidden (sorting/pagination disabled) they are
    // enforced, since the user can't change them and stale localStorage must not
    // win.
    const blockSettings = viewBlockSettingsOf(configuration);
    let configDefaultSort: IQuery["sort"];
    if (configuration.defaultSort) {
        try { configDefaultSort = JSON.parse(configuration.defaultSort) as IQuery["sort"]; }
        catch { configDefaultSort = undefined; }
    }
    const configDefaultLimit = typeof configuration.defaultLimit === "number" ? configuration.defaultLimit : undefined;

    // generate settings depending on viewType
    const defaultSettings: IViewState["settings"] = viewTypeBehavior.defaultSettings ?? {};

    // Initialize scoped atoms once
    const initialized = useRef(false);
    if (!initialized.current) {
        initialized.current = true;
        setConfig(() => configuration);
        // Seed the scoped data atom from explicit propData only. When there is
        // none, DON'T wipe it to empty + fetching:true — react-query already
        // holds the last result for this query key (cacheTime 1h). The layout
        // effect below hydrates the atom from that cache before paint, and the
        // skeleton is driven off `isLoading` (nothing cached yet) rather than
        // "any fetch". This keeps the list visible on remount (view → edit →
        // back) and lets a stale-refetch update it silently in the background,
        // instead of flashing skeletons every time the view re-mounts.
        if (propData) {
            setDataAtom(propData);
            setFetching(false);
        }
        setQuery({
            skip: 0,
            limit: configDefaultLimit ?? 50,
            // populateLevel: 1,
            ...(configDefaultSort ? { sort: configDefaultSort } : {}),
            ...defaultQueryByViewType,
            ...(propQuery ?? {}),
            ...loadedViewData.query,
            // Enforce config defaults where the user has no control to change them.
            ...(blockSettings.disableSorting && configDefaultSort ? { sort: configDefaultSort } : {}),
            ...(blockSettings.disablePagination && configDefaultLimit !== undefined ? { limit: configDefaultLimit } : {}),
        });
        setSelected(selected ?? []);
        setSelection(selection ? { options: selection, host: true } : undefined);
        setRequestPath(requestPath);
        setSettings({
            ...defaultSettings,
            ...(loadedViewData.settings ?? {}),
        });
        setUserFilters(loadedViewData.userFilters ?? []);
        setActiveFilterLabel(loadedViewData.activeFilterLabel);
    }

    // A host may hand the final path later: it renders the view with an empty path while it
    // waits for the bundle name. Sibling endpoints (`…/hids`, `…/filter-schema`) follow it.
    useEffect(() => {
        setRequestPath(requestPath);
    }, [requestPath, setRequestPath]);

    // Re-apply the config-level sort/limit when they CHANGE after init. The
    // init block seeds them once; the designer preview re-renders this provider
    // with a freshly edited `configuration`, so without this the preview never
    // reflects a defaultSort/defaultLimit edit. At runtime the config is stable
    // after mount, so the guard (compare against the previous config value) makes
    // this a no-op there — the user's restored localStorage query is preserved.
    // Uses the raw query setter so the preview doesn't persist to localStorage.
    const prevConfigDefaults = useRef<{ sort?: string; limit?: number }>({
        sort: configuration.defaultSort,
        limit: configuration.defaultLimit,
    });
    useEffect(() => {
        if (!initialized.current) return;
        const sortChanged = configuration.defaultSort !== prevConfigDefaults.current.sort;
        const limitChanged = configuration.defaultLimit !== prevConfigDefaults.current.limit;
        if (!sortChanged && !limitChanged) return;
        prevConfigDefaults.current = { sort: configuration.defaultSort, limit: configuration.defaultLimit };
        setQuery((q) => ({
            ...q,
            skip: 0,
            ...(sortChanged ? { sort: configDefaultSort } : {}),
            ...(limitChanged ? { limit: configDefaultLimit ?? 50 } : {}),
        }));
    }, [configuration.defaultSort, configuration.defaultLimit, configDefaultSort, configDefaultLimit, setQuery]);

    // Read query from scoped atom so useContent gets the latest query after setViewQueryAtom dispatches
    const liveQuery = useAtomValue(viewQueryAtom);

    // Always-appended base filter: the view's own `defaultFilter` + the
    // placement's `baseFilter`. Merged into the fetch query but kept out of
    // `viewQueryAtom` so it stays invisible in the filter bar and non-clearable.
    // The hook resolves the expressions of both and of the user's live filter.
    // Its gate blocks the request while a context value is missing.
    const viewFilter = (configuration as IView).defaultFilter;
    const { baseFilter, filter, gate: contextGate, ready: filterReady } = useMergedViewFilter({
        viewFilter,
        placementFilter,
        liveFilter: liveQuery.filter,
        requestPath,
        diagnostic: `View ${getHid(configuration._hid)}`,
    });

    // Published for the filter bar: a base filter pinning a source record
    // switches the runtime-attribute filter offer from aggregate to scoped.
    const setResolvedBaseFilter = useSetAtom(viewResolvedBaseFilterAtom);
    useEffect(() => {
        if (!contextGate.blocked) setResolvedBaseFilter(baseFilter);
    }, [baseFilter, contextGate.blocked, setResolvedBaseFilter]);

    // A view type can let the list request populate references, e.g. the reference
    // columns of a table (50 rows × 3 reference columns were 150 requests).
    // Derived from the configuration, never persisted with the user's query.
    const columnPopulate = useMemo<string[] | undefined>(
        () => viewTypeBehaviorOf(configuration).populate?.(configuration),
        [configuration],
    );

    const effectiveQuery = useMemo<IQuery>(
        () => ({ ...liveQuery, filter: filter ?? undefined, ...(columnPopulate ? { populate: columnPopulate } : {}) }),
        [liveQuery, filter, columnPopulate],
    );

    // While blocked, the view keeps its last sendable query: the rows it shows,
    // "select all matching" and refetches stay on that query, and nothing with a
    // placeholder ever reaches the request. None yet → no request at all.
    const lastSendableQuery = useRef<IQuery | undefined>(undefined);
    if (!contextGate.blocked) lastSendableQuery.current = effectiveQuery;
    const requestQuery = contextGate.blocked ? lastSendableQuery.current : effectiveQuery;

    useEffect(() => {
        if (requestQuery) setEffectiveQuery(requestQuery);
    }, [requestQuery, setEffectiveQuery]);

    useEffect(() => {
        setContextWait(contextGate.stalled ? { waitingFor: contextGate.waitingFor, error: contextGate.error } : undefined);
    }, [contextGate, setContextWait]);

    // Callbacks change identity on every host render — keep the latest one.
    useEffect(() => {
        setSelectionApply(() => onSelectionApply);
    }, [onSelectionApply, setSelectionApply]);

    // A view type with `ownLoading` loads its records itself. The provider then has no list path.
    // So it sends no list request and does not listen to the content events for a list.
    const ownLoading = !!viewTypeBehavior.ownLoading;
    const listPath = ownLoading ? undefined : requestPath;

    // Such a view type reads the query it may send from here and does not resolve the filter again.
    // The hook is ready only after a render with a request path and an open gate. The last sendable
    // query was kept in that render, too, so it never holds a placeholder. Only the keys the view
    // type may use go out, so it can not send the limit or an old skip of the list.
    const sendableQuery = useMemo<IViewOwnLoadingQuery | undefined>(
        () => (filterReady && requestQuery ? _.pick(requestQuery, OWN_LOADING_QUERY_KEYS) : undefined),
        [filterReady, requestQuery],
    );
    useLayoutEffect(() => {
        if (!ownLoading) return;
        setSendableQuery({ query: sendableQuery, blocked: contextGate.blocked, stalled: contextGate.stalled });
    }, [ownLoading, sendableQuery, contextGate.blocked, contextGate.stalled, setSendableQuery]);

    const {data, isInitialLoading, refetch} = useContent(
        listPath && requestQuery ? "/" + listPath : undefined,
        requestQuery,
        { enabled: !!listPath && !!requestQuery && !contextGate.blocked },
    );

    // Hydrate the scoped data atom from react-query's result — the cached
    // value on (re)mount AND every subsequent (background) refetch. A layout
    // effect runs before paint, so a remount shows the cached rows without an
    // empty-then-skeleton flash. `setData` applies the kanban sort.
    // A stalled wait shows no rows: they belong to a filter the view no longer has.
    useLayoutEffect(() => {
        if (contextGate.stalled) {
            setData({ data: [], length: 0 });
            loadedIds.current = [];
            return;
        }
        if (data) {
            setData(data);
            loadedIds.current = data.data.map((item: IValues) => getHid(item._hid));
        }
    }, [data, setData, contextGate.stalled]);

    // Skeleton only for the genuine initial load (nothing cached yet).
    // `isInitialLoading` is false whenever react-query has a cached value, so a
    // stale-refetch updates the list silently instead of flashing skeletons —
    // and false for a DISABLED query (static `data` prop, no request path),
    // where plain `isLoading` would report loading forever.
    // A first load that waits for a context value looks like loading, too.
    // A view type that loads its records itself never looks like loading here.
    const awaitingFirstQuery = !ownLoading && contextGate.blocked && !contextGate.stalled && !requestQuery;
    useLayoutEffect(() => {
        setFetching(isInitialLoading || awaitingFirstQuery);
    }, [isInitialLoading, awaitingFirstQuery, setFetching]);

    // Every view shows a new record of its entity, also when it was created somewhere else: in
    // another tab, through the API or by a workflow. A view type with `refetchOnUpdate` (see
    // viewTypeBehaviors.ts, e.g. list + detail) also loads again on an update, because an update
    // can move a record into its page (a conversation's latest date). A view with a fixed filter
    // loads again on an update as well: the update can move a record into the filter (a ticket
    // that is checked in now shows up in "who is in the hall"). useEntityArrival has all rules.
    // A view that has no query yet (it waits for a context value) loads nothing. Its refetch
    // would send a request without a path, and its first load comes later anyway.
    // A view that waits for a context value when the time is over loads nothing, too. Its refetch
    // would send the old filter, and a stalled view does not show the rows.
    const hasFixedFilter = useMemo(() => hasFilterConditions(viewFilter) || hasFilterConditions(placementFilter), [viewFilter, placementFilter]);
    const showsRow = useCallback((hid: string): boolean => loadedIds.current.includes(hid), []);
    useEntityArrival(listPath, refetch, {
        showsRecord: showsRow,
        refetchOnUpdate: viewTypeBehavior.refetchOnUpdate,
        hasFixedFilter,
        canLoad: !!requestQuery,
        blocked: contextGate.blocked,
    });

    return <>{children}</>;
}