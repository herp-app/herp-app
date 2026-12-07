import type { IValues } from "herp-types";
import type { Day } from "herp-times";
import type { ErrorResponse } from "../../../utils/queryErrorNotification";
import type { IWindowChunk, IWindowRange } from "../window/windowChunks";
import type { ICalendarTime } from "./calendarTypes";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useAtomValue } from "jotai";
import { getHid } from "../../../utils/helper";
import { mergeFilters } from "../../filter/mergeFilters";
import useEntityArrival from "../useEntityArrival";
import useMergedViewFilter from "../useMergedViewFilter";
import { viewRequestPathAtom, viewSendableQueryAtom } from "../ViewContext";
import { sameItems, useStable, useWindowQuery } from "../window/useWindowQuery";
import { andBranch, hasFilterConditions } from "../viewQueryHelpers";
import { calendarWindowOf } from "./calendarQuery";

/**
 * @file Loads the records of a calendar: the entries of the shown days. The view provider resolved
 * the filters once (view filter, placement filter, live filter, q) and publishes them in
 * viewSendableQueryAtom, the calendar takes them from there and ignores the sort of the view. The
 * window loads in month chunks (useWindowQuery) with the window filter of the time fields
 * (calendarQuery.ts). A calendar with a background filter loads a second time with that filter on
 * top, as its own `$and` branch, so an `$or` of the background never joins an `$or` of the view. The
 * records of that answer lie as a band behind the others. Both loads populate the same references
 * (the ones the title template reads). A background filter without a condition
 * (no JSON, no fields, or every condition dropped as empty after resolving) is off: it loads nothing
 * and no entry lies in the background. The records and the background hids always come from the
 * same answered state. Until both answered for the current keys the hook keeps loading and gives
 * the last pair, so a background entry never shows as a normal entry first, and a new filter or q
 * does not blink. A stalled wait shows nothing. Nothing loads before the days and the display zone
 * are known. Both listen to the content events of the entity, an update of a shown entry loads once
 * at once.
 */

const QUIET_FORBIDDEN = [403];
const NO_RECORDS: Array<IValues> = [];
const NO_WINDOW: IWindowRange = { start: new Date(0), end: new Date(0) };
const NO_FILTER = () => ({ _hid: "", fields: {} });

export interface ICalendarRecordsInput {
    time: ICalendarTime;
    /** Lets a live load through, or holds it while own writes run (useViewWrites). Without it every live load goes. */
    arrivalGate?: { through: (load: () => Promise<void>) => Promise<void> };
    /** The first shown day and the day after the last one. Undefined sends nothing. */
    days: { firstDay: Day; endDay: Day } | undefined;
    /** The display zone. Undefined sends nothing (it is not known yet). */
    displayZone: string | undefined;
    /** The JSON filter of the background entries (viewType.calendar.background.filter). */
    backgroundFilter?: string;
    /** The references to load with the records, as dot paths. The entries and the background get the same. */
    populate?: Array<string>;
}

export interface ICalendarRecords {
    /** The records of the chunks the window touches, the background records among them. */
    records: Array<IValues>;
    /** The hids of the records that lie in the background. */
    backgroundHids: ReadonlySet<string>;
    /** The moments the shown days cover. */
    window: IWindowRange | undefined;
    /** True while answers are missing. False while stalled. */
    loading: boolean;
    /** The single UTC days with more matches than one request returns. */
    overflow: Array<IWindowChunk>;
    /** The first error of the entries or the background. A 403 is quiet. */
    error?: ErrorResponse;
    /** The context wait is longer than its grace period, the calendar shows no entries. */
    stalled: boolean;
    /** Loads the entries and the background again. */
    refetch: () => Promise<void>;
}

const NO_HIDS: ReadonlySet<string> = new Set();

/** The entries and the background records of one answered state. */
interface IRecordPair {
    records: Array<IValues>;
    backgroundRecords: Array<IValues>;
}

interface IPairHold extends IRecordPair {
    resetKey?: string;
}

const NO_PAIR: IRecordPair = { records: NO_RECORDS, backgroundRecords: NO_RECORDS };

/**
 * Like useHeldRecords, but for the entries and the background together. While one of them loads, it
 * gives the last pair that was not loading. A new reset key (the request path) drops the hold.
 * Without a hold the entries show as their chunks answer, but only after the background answered,
 * or a background entry would show as a normal entry first.
 */
function useHeldPair(live: IRecordPair, entriesLoading: boolean, backgroundLoading: boolean, resetKey?: string): IRecordPair {
    // Like useStable, the ref is written during render. The value only depends on the inputs.
    const held = useRef<IPairHold | undefined>(undefined);
    if (!entriesLoading && !backgroundLoading) held.current = { resetKey, ...live };
    else if (held.current && held.current.resetKey !== resetKey) held.current = undefined;
    const pair = held.current ?? (backgroundLoading ? NO_PAIR : live);
    const records = useStable(pair.records, sameItems);
    const backgroundRecords = useStable(pair.backgroundRecords, sameItems);
    return { records, backgroundRecords };
}

export function useCalendarRecords({ time, days, displayZone, backgroundFilter, populate, arrivalGate }: ICalendarRecordsInput): ICalendarRecords {
    const requestPath = useAtomValue(viewRequestPathAtom);
    const main = useAtomValue(viewSendableQueryAtom);
    const query = main.query;
    const calendarWindow = useMemo(
        () => (days && displayZone ? calendarWindowOf(time, days.firstDay, days.endDay, displayZone) : undefined),
        [time, days, displayZone],
    );
    const canSend = !!query && !main.blocked && !!calendarWindow;

    const entries = useWindowQuery({
        requestPath,
        filter: query?.filter,
        q: query?.q,
        window: calendarWindow?.window ?? NO_WINDOW,
        rangeFilter: calendarWindow?.rangeFilter ?? NO_FILTER,
        populate,
        enabled: canSend,
        quietStatuses: QUIET_FORBIDDEN,
    });

    // The background filter can hold expressions like the default filter, so it is resolved the same way.
    // A text without a condition is no background at all.
    const wantsBackground = hasFilterConditions(backgroundFilter);
    const background = useMergedViewFilter({
        viewFilter: wantsBackground ? backgroundFilter : undefined,
        requestPath: wantsBackground ? requestPath : undefined,
        diagnostic: "Calendar background",
    });
    // Its own $and branch, so an $or of the background does not join an $or of the view.
    const backgroundBranch = useMemo(() => andBranch(background.sendableFilter), [background.sendableFilter]);
    // When the resolved filter has no condition left, the background is off. Else its query would be
    // the query of the entries, and every entry would lie in the background.
    const hasBackground = wantsBackground && (!background.ready || !!backgroundBranch);
    const backgroundQueryFilter = useMemo(
        () => mergeFilters(query?.filter, backgroundBranch),
        [query?.filter, backgroundBranch],
    );
    const canSendBackground = canSend && hasBackground && background.ready && !!backgroundBranch && !background.gate.blocked;
    const backgroundEntries = useWindowQuery({
        requestPath: hasBackground ? requestPath : undefined,
        filter: backgroundQueryFilter,
        q: query?.q,
        window: calendarWindow?.window ?? NO_WINDOW,
        rangeFilter: calendarWindow?.rangeFilter ?? NO_FILTER,
        populate,
        enabled: canSendBackground,
        quietStatuses: QUIET_FORBIDDEN,
    });

    // A stalled wait shows no entries, they belong to a filter the view no longer has.
    const stalled = main.stalled || (hasBackground && background.gate.stalled);
    const entriesLoading = !stalled && (!canSend || entries.isLoading);
    const backgroundLoading = !stalled && hasBackground && (!canSendBackground || backgroundEntries.isLoading);
    const pairLoading = entriesLoading || backgroundLoading;
    // The entries and the background are held together, so the hids always fit the records.
    const { records, backgroundRecords } = useHeldPair({
        records: stalled ? NO_RECORDS : entries.records,
        backgroundRecords: stalled || !hasBackground ? NO_RECORDS : backgroundEntries.records,
    }, entriesLoading, backgroundLoading, requestPath);
    const backgroundHids = useMemo(
        () => (backgroundRecords.length > 0 ? new Set(backgroundRecords.map((record) => getHid(record._hid))) : NO_HIDS),
        [backgroundRecords],
    );

    // The arrival needs to know which records the calendar shows. A ref, so the check stays the same.
    const shown = useRef<Set<string>>(new Set());
    useEffect(() => {
        shown.current = new Set(records.map((record) => getHid(record._hid)));
    }, [records]);
    const showsRecord = useCallback((hid: string): boolean => shown.current.has(hid), []);
    const refetchEntries = entries.refetch;
    const refetchBackground = backgroundEntries.refetch;
    const refetch = useCallback(async () => {
        await Promise.all([refetchEntries(), hasBackground ? refetchBackground() : Promise.resolve()]);
    }, [refetchEntries, refetchBackground, hasBackground]);
    // A drag moves an entry to another time, so every update counts. An update of a shown entry loads once.
    const liveLoad = useCallback(() => (arrivalGate ? arrivalGate.through(refetch) : refetch()), [arrivalGate, refetch]);
    useEntityArrival(requestPath, liveLoad, {
        showsRecord,
        refetchOnUpdate: true,
        onceForShown: true,
        canLoad: canSend,
        blocked: main.blocked,
    });

    const error = entries.error ?? (hasBackground ? backgroundEntries.error : undefined);
    return useMemo(() => ({
        records,
        backgroundHids,
        window: calendarWindow?.window,
        loading: pairLoading,
        overflow: entries.overflow,
        error,
        stalled,
        refetch,
    }), [records, backgroundHids, calendarWindow, pairLoading, entries.overflow, error, stalled, refetch]);
}
