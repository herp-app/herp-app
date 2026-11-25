import type { IFilter, IQuery, IValues, IView, IViewState, ISavedViewFilter, ISelectionOptions, ISelectionState, ViewLocalSave } from 'herp-types';
import { hasExpressions } from 'herp-expressions';
import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { atom, useAtomValue, useSetAtom } from 'jotai';
import { ScopeProvider } from 'jotai-scope';
import * as _ from "lodash";
import useContent from '../../utils/useContent';
import { getKanbanColumnFieldName, getKanbanOrderFieldName } from './kanban/ViewKanbanUtils';
import { isOfType, getHid } from '../../utils/helper';
import useSystemEvents from '../../utils/socket/useSystemEvents';
import useDataContextResolver from '../../app/dataContext/useDataContextResolver';
import useContextRequestGate, { type IContextRequestGate } from '../../app/dataContext/useContextRequestGate';
import { mergeFilters, dropEmptyFilterValues } from '../filter/mergeFilters';

/**
 * @file State of a rendered view: data, query, settings, selection and open-record atoms, their
 * persistence, and the provider that loads the view's data. The request path carries the bundle
 * NAME (see `contentPathOf`), like the content events do. Every view loads again a short random
 * time after a record of its entity is created or deleted. A list + detail view and a view with a
 * fixed filter (its own `defaultFilter` or the filter of its placement) also load again after an
 * update, because an update can move a record into them. A delete of a row the view shows loads
 * at once instead. An update of a shown row loads at once, too, and a list + detail view loads
 * again after the wait as well. A view that waits for a context value at that time loads nothing.
 */

const localStorageKey = "views";

/** Whether a serialized filter holds at least one condition. Text that is no filter holds none. */
export function hasFilterConditions(serialized: string | undefined): boolean {
    if (!serialized) return false;
    try {
        const filter = JSON.parse(serialized) as IFilter | undefined;
        return !!filter && typeof filter === "object" && Object.keys(filter.fields ?? {}).length > 0;
    } catch {
        return false;
    }
}

/** Shortest wait before a view loads again after a record of its entity arrived or went away.
 *  Keep it at least the staleTime of useContent (see the arrival refetch in ViewProviderInner). */
export const ARRIVAL_REFETCH_MIN_MS = 1000;
/** Longest wait before a view loads again after a record of its entity arrived or went away. */
export const ARRIVAL_REFETCH_MAX_MS = 3000;

/** How long a view waits before it loads again after a record of its entity arrived or went away, in whole
 *  milliseconds from ARRIVAL_REFETCH_MIN_MS to ARRIVAL_REFETCH_MAX_MS. It is random, so the open
 *  views of many clients do not ask the core at the same moment. `random` gives a number from 0
 *  to 1, like Math.random. */
export function arrivalRefetchDelay(random: () => number = Math.random): number {
    return Math.round(ARRIVAL_REFETCH_MIN_MS + random() * (ARRIVAL_REFETCH_MAX_MS - ARRIVAL_REFETCH_MIN_MS));
}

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
        set(viewDataFetchingAtom, true);

        const config = get(viewConfigAtom);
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
    viewSelectionAtom, viewSelectionApplyAtom, viewRequestPathAtom, viewEffectiveQueryAtom,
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

    // Generate default Queries depending on viewType
    let defaultQueryByViewType: IQuery = {};
    const indexFieldName = getKanbanOrderFieldName(configuration);
    if (indexFieldName) {
        defaultQueryByViewType.sort = {[indexFieldName]: -1};
    }

    // Config-level defaults from the view itself. `defaultSort` is a serialized
    // IListSort; `defaultLimit` a number. They seed the initial query — and when
    // the matching control is hidden (sorting/pagination disabled) they are
    // enforced, since the user can't change them and stale localStorage must not
    // win.
    const blockSettings = (configuration.viewType?.table?.settings
        ?? configuration.viewType?.kanban?.settings
        ?? configuration.viewType?.cardList?.settings
        ?? configuration.viewType?.listDetail?.settings
        ?? {}) as { disableSorting?: boolean; disablePagination?: boolean };
    let configDefaultSort: IQuery["sort"];
    if (configuration.defaultSort) {
        try { configDefaultSort = JSON.parse(configuration.defaultSort) as IQuery["sort"]; }
        catch { configDefaultSort = undefined; }
    }
    const configDefaultLimit = typeof configuration.defaultLimit === "number" ? configuration.defaultLimit : undefined;

    // generate settings depending on viewType
    let defaultSettings: IViewState["settings"] = {};
    if (configuration.viewType?.kanban) {
        defaultSettings = {type: "kanbanSettings", scrollColumnsSeparately: true};
    }
    if (configuration.viewType?.table) {
        defaultSettings = {type: "tableSettings"};
    }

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
    // placement's `baseFilter`. Both may carry herp-expressions in their values
    // (e.g. `{{context(contentId:/contentId)}}`), resolved here against the
    // surrounding data context. Merged into the fetch query but kept out of
    // `viewQueryAtom` so it stays invisible in the filter bar and non-clearable.
    // The user's live filter may itself carry herp-expressions — when a
    // predefined / saved filter like `createdBy $eq {{context(currentUser…)}}`
    // is applied it's stored raw in `viewQueryAtom` (so it stays dynamic and
    // visible in the bar) and resolved here at fetch time, alongside the base.
    const liveFilterHasExpr = useMemo(
        () => !!liveQuery.filter && hasExpressions(JSON.stringify(liveQuery.filter)),
        [liveQuery.filter],
    );

    const baseFilterResolveInput = useMemo<IValues | undefined>(() => {
        const parse = (s?: string): IFilter | undefined => {
            if (!s) return undefined;
            try { return JSON.parse(s) as IFilter; } catch { return undefined; }
        };
        const view = parse((configuration as IView).defaultFilter);
        const placement = parse(placementFilter);
        const live = liveFilterHasExpr ? (liveQuery.filter as IFilter) : undefined;
        if (!view && !placement && !live) return undefined;
        return {
            _hid: "",
            ...(view ? { view } : {}),
            ...(placement ? { placement } : {}),
            ...(live ? { live } : {}),
        } as unknown as IValues;
    }, [configuration, placementFilter, liveFilterHasExpr, liveQuery.filter]);

    const { resolved: resolvedBase, error: resolveError, unresolved, errorExpressions } = useDataContextResolver(baseFilterResolveInput);

    // Fail-closed: a filter expression without a value (its leaf holds the pill's
    // "Could not resolve …" placeholder, or an `error:` pill threw) blocks the
    // request — sending the placeholder is invalid, dropping the condition would
    // widen the list. Mostly a short wait (currentUser / contentId are published
    // right after mount); a wait that stalls shows a hint instead of the list.
    // Static data (no request path) sends nothing, so it never waits.
    const contextGate = useContextRequestGate(
        requestPath ? { unresolved, error: resolveError, errorExpressions, unavailable: !!baseFilterResolveInput && !resolvedBase } : {},
        { diagnostic: `View ${getHid(configuration._hid)}` },
    );

    const baseFilter = useMemo<IFilter | undefined>(() => {
        if (!resolvedBase) return undefined;
        // Drop conditions whose values are empty (a pill with an explicitly
        // empty fallback) so we never send an invalid empty reference like
        // `{$in: [""]}`. A pill without a value blocks the request instead.
        return dropEmptyFilterValues(mergeFilters(
            resolvedBase.view as IFilter | undefined,
            resolvedBase.placement as IFilter | undefined,
        ));
    }, [resolvedBase]);

    // Published for the filter bar: a base filter pinning a source record
    // switches the runtime-attribute filter offer from aggregate to scoped.
    const setResolvedBaseFilter = useSetAtom(viewResolvedBaseFilterAtom);
    useEffect(() => {
        if (!contextGate.blocked) setResolvedBaseFilter(baseFilter);
    }, [baseFilter, contextGate.blocked, setResolvedBaseFilter]);

    // The live filter, with any expressions resolved (pass-through when it
    // has none). ALWAYS drop empty values — a half-built condition in the
    // filter form (e.g. an `$in` picker whose next entry isn't chosen yet)
    // emits while incomplete, and the backend rejects `""` as a reference.
    const resolvedLiveFilter = useMemo<IFilter | undefined>(() => {
        if (!liveFilterHasExpr) return dropEmptyFilterValues(liveQuery.filter);
        return dropEmptyFilterValues(resolvedBase?.live as IFilter | undefined);
    }, [liveFilterHasExpr, liveQuery.filter, resolvedBase]);

    // The reference columns of a table are populated by the list request, so
    // their cells render from the row instead of each fetching the referenced
    // record on its own (50 rows × 3 reference columns were 150 requests).
    // Derived from the configuration, never persisted with the user's query.
    const columnPopulate = useMemo<string[] | undefined>(() => {
        const columns = configuration.viewType?.table?.columns ?? [];
        const entityFields = Object.entries(configuration.entity?.fields ?? {});
        const paths = columns
            .filter((column) => column.field?.fieldType === "reference")
            .map((column) => entityFields.find(([, field]) => field.name === column.field.name)?.[0] ?? column.field.name);
        return paths.length > 0 ? paths : undefined;
    }, [configuration]);

    const effectiveQuery = useMemo<IQuery>(() => {
        const filter = mergeFilters(baseFilter, resolvedLiveFilter);
        return { ...liveQuery, filter: filter ?? undefined, ...(columnPopulate ? { populate: columnPopulate } : {}) };
    }, [liveQuery, baseFilter, resolvedLiveFilter, columnPopulate]);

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

    const {data, isInitialLoading, refetch} = useContent(
        requestPath && requestQuery ? "/" + requestPath : undefined,
        requestQuery,
        { enabled: !!requestPath && !!requestQuery && !contextGate.blocked },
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
    const awaitingFirstQuery = contextGate.blocked && !contextGate.stalled && !requestQuery;
    useLayoutEffect(() => {
        setFetching(isInitialLoading || awaitingFirstQuery);
    }, [isInitialLoading, awaitingFirstQuery, setFetching]);

    // An update or a delete of a row the view shows loads the list again at once.
    const showsRow = (hid: unknown): boolean => typeof hid === "string" && loadedIds.current.includes(hid);
    useSystemEvents(["content"], ["update", "delete"], (updateEvent) => {
        if (showsRow(updateEvent.payload?.content)) {
            refetch();
        }
    });

    // Every view shows a new record of its entity, also when it was created somewhere else: in
    // another tab, through the API or by a workflow. A delete of a record the view does not show
    // loads the list again, too, because the total and the rows of the next page move up.
    // A delete of a row the view shows loads at once through the row listener above, so it gives
    // no second load here. A list + detail view also loads again on an update, because an update
    // can move a record into its page (a conversation's latest date). Other views load an update
    // only for the rows they show (see above).
    // A view with a fixed filter loads again on an update as well, after the same wait: the update
    // can move a record into the filter (a ticket that is checked in now shows up in "who is in
    // the hall"). An update of a row it shows already loads at once, so it gives no second load.
    // Views without a fixed filter stay as they are, an update of another record is not theirs.
    // The source of a content event carries the bundle name, so the request path must carry it
    // too (see contentPathOf). A path with a bundle hid hears nothing.
    // The view waits a random time between 1 and 3 seconds, so many clients do not ask the core
    // at the same moment. More events in this time give no second load.
    // A view that has no query yet (it waits for a context value) loads nothing. Its refetch
    // would send a request without a path, and its first load comes later anyway.
    // A view that waits for a context value when the time is over loads nothing, too. Its refetch
    // would send the old filter, and a stalled view does not show the rows. The record is not
    // lost: the wait is never shorter than the staleTime of useContent (1 second), so React Query
    // loads the list again when the value comes back.
    const viewFilter = (configuration as IView).defaultFilter;
    const hasFixedFilter = useMemo(() => hasFilterConditions(viewFilter) || hasFilterConditions(placementFilter), [viewFilter, placementFilter]);
    const arrivalRefetch = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => () => clearTimeout(arrivalRefetch.current), []);
    // The timer reads the gate of the latest render, not of the render that started it.
    const requestBlocked = useRef(contextGate.blocked);
    requestBlocked.current = contextGate.blocked;
    const [, listBundle, listEntity] = (requestPath ?? "").split("/");
    useSystemEvents(["content", listBundle ?? "", listEntity ?? ""], ["create", "update", "delete"], (event) => {
        if (event.action === "update" && !configuration.viewType?.listDetail) {
            if (!hasFixedFilter || showsRow(event.payload?.content)) return;
        }
        if (event.action === "delete" && showsRow(event.payload?.content)) return;
        if (!listBundle || !requestQuery || arrivalRefetch.current) return;
        arrivalRefetch.current = setTimeout(() => {
            arrivalRefetch.current = undefined;
            if (!requestBlocked.current) {
                void refetch();
            }
        }, arrivalRefetchDelay());
    });

    return <>{children}</>;
}