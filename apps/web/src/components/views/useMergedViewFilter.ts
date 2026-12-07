import type { IFilter, IValues } from "herp-types";
import { hasExpressions } from "herp-expressions";
import { useMemo, useRef } from "react";
import useDataContextResolver from "../../app/dataContext/useDataContextResolver";
import useContextRequestGate, { type IContextRequestGate } from "../../app/dataContext/useContextRequestGate";
import { mergeFilters, dropEmptyFilterValues } from "../filter/mergeFilters";
import { andBranch } from "./viewQueryHelpers";

/**
 * @file Merges the filters of a view into the filter a list request sends. The view filter and the
 * placement filter make the base filter. The live filter of the user comes on top. Context values
 * in them are resolved against the data context, and empty values are dropped. The gate says when
 * the caller must wait for a context value. The hook also keeps the last filter the caller could
 * send, so a caller keeps its rows while it waits and never sends a placeholder. The view filter
 * can be a list of texts. Each text then is its own `$and` branch. It reads no view atoms.
 *
 * The view provider calls this hook for the main entity of the view. A planner or a calendar inside
 * the provider does not call it for the main entity again. It reads viewSendableQueryAtom, which
 * already holds the view filter, the placement filter, the live filter and q. Only the provider has
 * the placement filter, a view type component does not get its text. A planner or a calendar calls
 * this hook only for its other filters, e.g. the filter of a calendar source or of the capacity
 * limits. A calendar with one source joins both with
 * `mergeFilters(sendable.query.filter, andBranch(source.sendableFilter))`. It sends only when both
 * are ready (sendable.query is set and the hook is ready), it waits while one of the two is
 * blocked, and it shows nothing while one of the two is stalled. Each filter that waits writes its
 * own log entry, so the view filter and the source filter can each write one.
 */

export interface IMergedViewFilterInput {
    /**
     * The filter of the view itself, its `defaultFilter`, or another fixed filter like the filter of a
     * calendar source. JSON text, it may hold expressions. A list of texts puts each text as its own
     * `$and` branch, so no text replaces or widens a condition of another one. The list is for a
     * caller outside a view provider that has every text. Inside a provider the view filter is
     * already in viewSendableQueryAtom, so a calendar source passes only its own filter (see the
     * comment at the top of this file). Empty entries are skipped.
     */
    viewFilter?: string | ReadonlyArray<string | undefined>;
    /** The filter of the placement, its `baseFilter`. JSON text, it may hold expressions. */
    placementFilter?: string;
    /** The live filter of the user from the filter bar. It may hold expressions. */
    liveFilter?: IFilter;
    /** Where the caller loads from. Without it the caller sends nothing, so it never waits. */
    requestPath?: string;
    /** A short name of the caller. A stalled wait writes it into the system log, e.g. `View View.65f…`. */
    diagnostic?: string;
}

export interface IMergedViewFilter {
    /**
     * The view filter and the placement filter, resolved and without empty values. Undefined while
     * nothing is resolved. Read it only while `gate.blocked` is false. While the gate is blocked it
     * can hold the placeholder text of a context value that is missing.
     */
    baseFilter?: IFilter;
    /** The live filter of the user, resolved and without empty values. Read it only while `gate.blocked` is false. */
    liveFilter?: IFilter;
    /** The base filter and the live filter merged. Send it only while `gate.blocked` is false. */
    filter?: IFilter;
    /**
     * The last filter the caller could send. It is `filter` of the last render with a request path
     * and an open gate, and it stays while the gate is blocked. So it never holds a placeholder.
     * Undefined when that filter has no condition. Read `ready` to know if there is one at all.
     */
    sendableFilter?: IFilter;
    /** True once the caller could send while it has a request path. Without a path it is false. */
    ready: boolean;
    /** Tells if the caller must wait for a context value, see useContextRequestGate. */
    gate: IContextRequestGate;
}

/** Parses a filter text. Text that is no JSON gives no filter. */
function parseFilter(text?: string): IFilter | undefined {
    if (!text) return undefined;
    try {
        return JSON.parse(text) as IFilter;
    } catch {
        return undefined;
    }
}

/** Parses a list of filter texts. Entries that give no filter are skipped. */
function parseFilterList(texts: ReadonlyArray<string | undefined>): IFilter[] | undefined {
    const filters = texts
        .map((text) => parseFilter(text))
        .filter((filter): filter is IFilter => !!filter);
    return filters.length > 0 ? filters : undefined;
}

type ISendable = Pick<IMergedViewFilter, "sendableFilter" | "ready">;

const NOTHING_SENDABLE: ISendable = { ready: false };

/**
 * Merges and resolves the filters of a view. The base filter is sent always and the user never sees
 * it in the filter bar. A saved filter of the user can hold expressions, too, for example
 * `createdBy $eq {{context(currentUser…)}}`. It stays raw in the query of the view, so it stays
 * dynamic, and it is resolved here together with the base filter.
 * The caller must not send a request while the gate is blocked. Then a context value is missing.
 * The request would carry the placeholder text, or a dropped condition would show more records.
 * A caller that keeps its records while it waits reads `sendableFilter` and `ready`.
 * Returns a stable object while the input and the resolved values stay the same.
 */
export default function useMergedViewFilter(input: IMergedViewFilterInput): IMergedViewFilter {
    const { viewFilter, placementFilter, liveFilter, requestPath, diagnostic } = input;

    const liveFilterHasExpr = useMemo(
        () => !!liveFilter && hasExpressions(JSON.stringify(liveFilter)),
        [liveFilter],
    );

    // Only the parts with something to resolve go to the resolver. A live filter without
    // expressions needs no data context, so it does not go there. A list of texts is often a new
    // array on every render. That is fine, the resolver compares its input by value.
    const resolveInput = useMemo<IValues | undefined>(() => {
        const view = typeof viewFilter === "string" ? parseFilter(viewFilter) : undefined;
        const views = typeof viewFilter === "object" ? parseFilterList(viewFilter) : undefined;
        const placement = parseFilter(placementFilter);
        const live = liveFilterHasExpr ? liveFilter : undefined;
        if (!view && !views && !placement && !live) return undefined;
        return {
            _hid: "",
            ...(view ? { view } : {}),
            ...(views ? { views } : {}),
            ...(placement ? { placement } : {}),
            ...(live ? { live } : {}),
        } as unknown as IValues;
    }, [viewFilter, placementFilter, liveFilterHasExpr, liveFilter]);

    const { resolved, error, unresolved, errorExpressions } = useDataContextResolver(resolveInput);

    // A context expression without a value blocks the request. Mostly this is a short wait, because
    // currentUser and contentId are published right after mount. Without a data context in reach
    // nothing resolves at all, and the request waits, too. A caller without a request path sends
    // nothing, so it never waits.
    const gate = useContextRequestGate(
        requestPath ? { unresolved, error, errorExpressions, unavailable: !!resolveInput && !resolved } : {},
        { diagnostic },
    );

    // Drop conditions with an empty value, for example a pill with an empty fallback. Then the
    // request never sends an empty reference like `{$in: [""]}`. Each text of a list goes under
    // `$and` as its own branch, because mergeFilters mixes conditions on the same field and joins
    // two `$or` groups into one.
    const baseFilter = useMemo<IFilter | undefined>(() => {
        if (!resolved) return undefined;
        const branches = ((resolved.views as Array<Partial<IFilter> | null> | undefined) ?? [])
            .map((one) => andBranch(one?.fields));
        return dropEmptyFilterValues(mergeFilters(
            resolved.view as IFilter | undefined,
            ...branches,
            resolved.placement as IFilter | undefined,
        ));
    }, [resolved]);

    // Always drop empty values of the live filter, too. The filter form sends a half built
    // condition while the user still picks, and the backend rejects `""` as a reference.
    const resolvedLiveFilter = useMemo<IFilter | undefined>(() => {
        if (!liveFilterHasExpr) return dropEmptyFilterValues(liveFilter);
        return dropEmptyFilterValues(resolved?.live as IFilter | undefined);
    }, [liveFilterHasExpr, liveFilter, resolved]);

    const filter = useMemo(() => mergeFilters(baseFilter, resolvedLiveFilter), [baseFilter, resolvedLiveFilter]);

    // The last filter the caller could send. Only a caller with a request path keeps one. Without a
    // path the gate never waits, so the filter can hold the placeholder of a missing value.
    const sendable = useRef<ISendable>(NOTHING_SENDABLE);
    if (!requestPath) sendable.current = NOTHING_SENDABLE;
    else if (!gate.blocked) sendable.current = { ready: true, sendableFilter: filter };
    const { sendableFilter, ready } = sendable.current;

    return useMemo(
        () => ({ baseFilter, liveFilter: resolvedLiveFilter, filter, sendableFilter, ready, gate }),
        [baseFilter, resolvedLiveFilter, filter, sendableFilter, ready, gate],
    );
}
