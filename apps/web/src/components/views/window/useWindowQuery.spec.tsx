import type { QueryCacheNotifyEvent, QueryFunctionContext, QueryObserverOptions } from "@tanstack/react-query";
import type { IFilter, IFilterFields, IListResponse, IValues } from "herp-types";
import type { IWindowQueryInput, IWindowQueryResult } from "./useWindowQuery";
import type { IWindowChunk, IWindowRange } from "./windowChunks";
import type * as WindowChunks from "./windowChunks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import { useWindowQuery } from "./useWindowQuery";
import { WINDOW_CHUNK_LIMIT, halveChunk } from "./windowChunks";
import { contentListQueryKey } from "../../../utils/useContent";
import { quietStatusesOf, retryUnlessQuiet } from "../../../utils/quietStatuses";
import { DataContextProvider, dataContextInstancesAtom, useDataContextHid } from "../../../app/dataContext/DataContext";

/**
 * @file Unit tests of the window query of planner and calendar. A query client records every key
 * its default query function gets, like the app's one does. The stub server answers by the whole
 * load range of a request, like the api. The tests check that the months of the window load first
 * and the neighbours after every month has answered, also after an error, with the same key
 * `useContent` would send. The range condition never replaces a condition of the view filter. A
 * month over the limit loads as halves, a neighbour too, and a day over the limit in the window is
 * reported. Exactly 500 matches is not over the limit. The first day of a month counts with the day
 * before it. A split stays while the hook is mounted, also after the cache time. A record in two
 * chunks comes once. They also check the search text q in every key, quiet statuses (no retry, no
 * neighbours after a quiet 403, the error of the window, also from a refetch of a chunk with
 * records), the hold of a quiet answer (the error stays and the hook is not loading during a window
 * move or a refetch, a cached quiet answer is not asked again on mount but a neighbour asks, and the
 * hold ends with records, another error, a new path or other quiet statuses), the cap of 24 months,
 * refetch (only its own keys), enabled (cached records stay), a path that puts nothing in the cache,
 * a new filter, a new context hid, a cut that gives an empty half, and that an equal input sends
 * nothing new, does not touch the observers and gives the same objects back.
 */

// halveChunk stays the real one. One test swaps it for a broken one.
vi.mock("./windowChunks", async (importOriginal) => {
    const actual = await importOriginal<typeof WindowChunks>();
    return { ...actual, halveChunk: vi.fn(actual.halveChunk) };
});

const REQUEST_PATH = "content/shop/orders";
const PATH = "/" + REQUEST_PATH;
const DAY_MS = 24 * 60 * 60 * 1000;
const CACHE_TIME = 1000 * 60 * 60;
const OPEN: IFilter = { _hid: "", fields: { status: { $eq: "open" } } };
const CLOSED: IFilter = { _hid: "", fields: { status: { $eq: "closed" } } };

// Load ranges as "first day..day after the last", see rangeOf. A month asks for one day more on
// both sides. A cut inside a month asks for no extra day.
const NOVEMBER = "2026-10-31..2026-12-02";
const OCTOBER = "2026-09-30..2026-11-02";
const DECEMBER = "2026-11-30..2027-01-02";
const JANUARY = "2026-12-31..2027-02-02";
const NOVEMBER_FIRST_HALF = "2026-10-31..2026-11-16";
const NOVEMBER_SECOND_HALF = "2026-11-16..2026-12-02";
const OCTOBER_FIRST_HALF = "2026-09-30..2026-10-16";
const OCTOBER_SECOND_HALF = "2026-10-16..2026-11-02";
const MARCH = "2027-02-28..2027-04-02";
const APRIL = "2027-03-31..2027-05-02";

function day(year: number, month: number, date: number): Date {
    return new Date(Date.UTC(year, month - 1, date));
}

function timeWindow(start: Date, end: Date): IWindowRange {
    return { start, end };
}

const NOVEMBER_WEEK = timeWindow(day(2026, 11, 10), day(2026, 11, 17));
const MARCH_WEEK = timeWindow(day(2027, 3, 1), day(2027, 3, 8));

function dateRangeFilter(range: IWindowRange): IFilter {
    return { _hid: "", fields: { date: { $gte: range.start.toISOString(), $lt: range.end.toISOString() } } };
}

function record(id: number): IValues {
    return { _hid: `Content__shop__orders.${String(id).padStart(24, "0")}` };
}

function hidsOf(result: IWindowQueryResult): unknown[] {
    return result.records.map((item) => item._hid);
}

function filterOf(key: ReadonlyArray<unknown>): IFilter {
    const part = key.find((item): item is string => typeof item === "string" && item.startsWith("filter="));
    return JSON.parse((part ?? "filter={}").slice("filter=".length)) as IFilter;
}

/** The load range of a chunk request. The hook puts it as the last branch under `$and`. */
function loadRangeOfKey(key: ReadonlyArray<unknown>): IWindowRange {
    const branches = (filterOf(key).fields.$and ?? []) as Array<IFilterFields>;
    const date = branches[branches.length - 1]?.date as { $gte: string; $lt: string };
    return { start: new Date(date.$gte), end: new Date(date.$lt) };
}

/** The load range of a chunk request as "2026-10-31..2026-12-02". */
function rangeOf(key: ReadonlyArray<unknown>): string {
    const range = loadRangeOfKey(key);
    return `${range.start.toISOString().slice(0, 10)}..${range.end.toISOString().slice(0, 10)}`;
}

function daysOf(range: IWindowRange): number {
    return Math.round((range.end.getTime() - range.start.getTime()) / DAY_MS);
}

function contains(range: IWindowRange, moment: Date): boolean {
    return range.start.getTime() <= moment.getTime() && moment.getTime() < range.end.getTime();
}

type Answer = (key: ReadonlyArray<unknown>, meta: QueryFunctionContext["meta"]) => IListResponse<IValues>;

const EMPTY: Answer = () => ({ data: [], length: 0 });

/** An error like the one axios gives. The app's query function puts the quiet statuses of the meta on its config. */
function httpError(status: number, meta: QueryFunctionContext["meta"]): Error {
    return Object.assign(new Error(`Request failed with status code ${status}`), {
        response: { status },
        config: { quietStatuses: quietStatusesOf(meta) },
    });
}

function statusOf(error: unknown): unknown {
    return (error as { response?: { status?: unknown } } | undefined)?.response?.status;
}

/**
 * A query client whose default query function records every key and answers with `answer`. It holds
 * every answer while `state.hold` is true, or the answers whose load range `state.holdWhen` picks.
 */
function serve(answer: Answer = EMPTY) {
    const requests: Array<ReadonlyArray<unknown>> = [];
    const metas: Array<QueryFunctionContext["meta"]> = [];
    const held: Array<() => void> = [];
    const state: { hold: boolean; holdWhen?: (range: string) => boolean } = { hold: false };
    const queryFn = vi.fn(async ({ queryKey, meta }: QueryFunctionContext) => {
        requests.push(queryKey);
        metas.push(meta);
        if (state.hold || state.holdWhen?.(rangeOf(queryKey))) await new Promise<void>((resolve) => held.push(resolve));
        return answer(queryKey, meta);
    });
    const quiet = () => undefined;
    const client = new QueryClient({
        // Retry is off, but the hook turns it on with quiet statuses. Then a retry comes at once.
        defaultOptions: { queries: { queryFn, retry: false, retryDelay: 0 } },
        // A test with a failing chunk would print its error.
        logger: { log: quiet, warn: quiet, error: quiet },
    });
    const release = async () => {
        await act(async () => {
            for (const resolve of held.splice(0)) resolve();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
    };
    return { client, requests, metas, state, release, ranges: () => requests.map(rangeOf) };
}

function Probe({ input, results, contextHids }: { input: IWindowQueryInput; results: IWindowQueryResult[]; contextHids: string[] }) {
    contextHids.push(useDataContextHid());
    results.push(useWindowQuery(input));
    return null;
}

function renderProbe(client: QueryClient, input: IWindowQueryInput) {
    const results: IWindowQueryResult[] = [];
    const contextHids: string[] = [];
    const store = createStore();
    const tree = (next: IWindowQueryInput) => (
        <QueryClientProvider client={client}>
            <Provider store={store}>
                <DataContextProvider contextName="root">
                    <Probe input={next} results={results} contextHids={contextHids} />
                </DataContextProvider>
            </Provider>
        </QueryClientProvider>
    );
    const rendered = render(tree(input));
    return {
        results,
        store,
        latest: () => results[results.length - 1],
        contextHid: () => contextHids[contextHids.length - 1],
        rerender: (next: IWindowQueryInput) => rendered.rerender(tree(next)),
        unmount: () => rendered.unmount(),
    };
}

/** The error status and the loading flag of every render from `from` on. */
function statesOf(results: ReadonlyArray<IWindowQueryResult>, from: number): Array<{ status: unknown; isLoading: boolean }> {
    return results.slice(from).map((result) => ({ status: statusOf(result.error), isLoading: result.isLoading }));
}

/** The search text in a key, or undefined. */
function qOf(key: ReadonlyArray<unknown>): string | undefined {
    const part = key.find((item): item is string => typeof item === "string" && item.startsWith("q="));
    return part === undefined ? undefined : decodeURIComponent(part.slice("q=".length));
}

function inputOf(overrides: Partial<IWindowQueryInput> = {}): IWindowQueryInput {
    return {
        requestPath: REQUEST_PATH,
        filter: OPEN,
        window: NOVEMBER_WEEK,
        rangeFilter: dateRangeFilter,
        sort: { date: 1 },
        populate: ["customer"],
        ...overrides,
    };
}

/** November over the limit, its halves under it. */
const SPLIT_NOVEMBER: Answer = (key) => {
    const range = rangeOf(key);
    if (range === NOVEMBER) return { data: [record(1)], length: WINDOW_CHUNK_LIMIT + 1 };
    if (range === NOVEMBER_FIRST_HALF) return { data: [record(2)], length: 1 };
    if (range === NOVEMBER_SECOND_HALF) return { data: [record(3)], length: 1 };
    return { data: [], length: 0 };
};

const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

const clients: QueryClient[] = [];
function track<T extends { client: QueryClient }>(server: T): T {
    clients.push(server.client);
    return server;
}

afterEach(() => {
    cleanup();
    for (const client of clients.splice(0)) client.clear();
    vi.useRealTimers();
    focusManager.setFocused(undefined);
});

describe("useWindowQuery", () => {
    it("loads the month of the window with the key useContent would send", async () => {
        const server = track(serve((key) => (rangeOf(key) === NOVEMBER ? { data: [record(1), record(2)], length: 2 } : { data: [], length: 0 })));
        const probe = renderProbe(server.client, inputOf());

        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        const sentFilter: IFilter = {
            _hid: "",
            fields: {
                status: { $eq: "open" },
                $and: [{ date: { $gte: "2026-10-31T00:00:00.000Z", $lt: "2026-12-02T00:00:00.000Z" } }],
            },
        };
        expect(filterOf(server.requests[0])).toEqual(sentFilter);
        expect(server.requests[0]).toEqual(contentListQueryKey(PATH, {
            sort: { date: 1 },
            limit: WINDOW_CHUNK_LIMIT,
            filter: sentFilter,
            populate: ["customer"],
        }));
        expect(server.requests[0]).toContain("limit=500");
        expect(server.requests[0].some((part) => String(part).startsWith("skip="))).toBe(false);
        expect(probe.contextHid()).not.toBe("");
        expect(server.metas[0]?.headers).toEqual({ HerpContextId: probe.contextHid() });
        expect(hidsOf(probe.latest())).toEqual([record(1)._hid, record(2)._hid]);
        expect(probe.latest().overflow).toEqual([]);
    });

    it("keeps a path that already starts with a slash", async () => {
        const server = track(serve());
        renderProbe(server.client, inputOf({ requestPath: PATH }));
        await waitFor(() => expect(server.requests.length).toBeGreaterThan(0));
        expect(server.requests[0][0]).toBe(PATH);
    });

    it.each<[string, IFilterFields, IFilterFields]>([
        [
            "a start condition",
            { date: { $gte: "2026-11-15T00:00:00.000Z" }, $and: [{ status: { $eq: "open" } }] },
            {
                date: { $gte: "2026-11-15T00:00:00.000Z" },
                $and: [
                    { status: { $eq: "open" } },
                    { date: { $gte: "2026-10-31T00:00:00.000Z", $lt: "2026-12-02T00:00:00.000Z" } },
                ],
            },
        ],
        [
            "an end condition",
            { date: { $lt: "2026-11-20T00:00:00.000Z" } },
            {
                date: { $lt: "2026-11-20T00:00:00.000Z" },
                $and: [{ date: { $gte: "2026-10-31T00:00:00.000Z", $lt: "2026-12-02T00:00:00.000Z" } }],
            },
        ],
    ])("keeps %s of the view filter on the date field next to the load range", async (_name, viewFields, sentFields) => {
        const server = track(serve());
        renderProbe(server.client, inputOf({ filter: { _hid: "", fields: viewFields } }));
        await waitFor(() => expect(server.requests.length).toBeGreaterThan(0));
        expect(filterOf(server.requests[0])).toEqual({ _hid: "", fields: sentFields });
    });

    it("keeps cacheTime and staleTime of useContent", async () => {
        const server = track(serve());
        renderProbe(server.client, inputOf());
        await waitFor(() => expect(server.requests.length).toBeGreaterThan(0));
        // A query keeps the options of its last fetch, so they hold the staleTime of the hook.
        const options = server.client.getQueryCache().find(server.requests[0] as string[])?.options as QueryObserverOptions | undefined;
        expect(options?.cacheTime).toBe(CACHE_TIME);
        expect(options?.staleTime).toBe(1000);
    });

    it("loads both months of a window over a month border, then their neighbours", async () => {
        const server = track(serve());
        const probe = renderProbe(server.client, inputOf({ window: timeWindow(day(2026, 11, 28), day(2026, 12, 5)) }));

        await waitFor(() => expect(server.requests).toHaveLength(4));
        expect(server.ranges().slice(0, 2)).toEqual([NOVEMBER, DECEMBER]);
        expect(server.ranges().slice(2).sort()).toEqual([OCTOBER, JANUARY].sort());
        expect(probe.latest().isLoading).toBe(false);
    });

    it("loads the neighbours only after the months of the window, and does not wait for them", async () => {
        const server = track(serve((key) => (rangeOf(key) === NOVEMBER ? { data: [record(1)], length: 1 } : { data: [record(9)], length: 1 })));
        server.state.hold = true;
        const probe = renderProbe(server.client, inputOf());

        await settle();
        expect(server.ranges()).toEqual([NOVEMBER]);
        expect(probe.latest().isLoading).toBe(true);

        await server.release();
        await waitFor(() => expect(server.ranges()).toHaveLength(3));
        expect(server.ranges().slice(1).sort()).toEqual([OCTOBER, DECEMBER].sort());
        // The neighbours are still held. They do not count for loading and give no records.
        expect(probe.latest().isLoading).toBe(false);
        expect(hidsOf(probe.latest())).toEqual([record(1)._hid]);

        await server.release();
        await settle();
        expect(hidsOf(probe.latest())).toEqual([record(1)._hid]);
    });

    it("lets the neighbours wait and stays loading until every month of the window has answered", async () => {
        const server = track(serve((key) => ({ data: [record(rangeOf(key) === DECEMBER ? 2 : 1)], length: 1 })));
        server.state.holdWhen = (range) => range === DECEMBER;
        const probe = renderProbe(server.client, inputOf({ window: timeWindow(day(2026, 11, 28), day(2026, 12, 5)) }));

        // November has answered, December not yet.
        await settle();
        expect(server.ranges()).toEqual([NOVEMBER, DECEMBER]);
        expect(probe.latest().isLoading).toBe(true);

        server.state.holdWhen = undefined;
        await server.release();
        await waitFor(() => expect(server.ranges()).toHaveLength(4));
        expect(server.ranges().slice(2).sort()).toEqual([OCTOBER, JANUARY].sort());
        expect(probe.latest().isLoading).toBe(false);
        expect(hidsOf(probe.latest())).toEqual([record(1)._hid, record(2)._hid]);
    });

    it("loads the neighbours also when a month of the window fails", async () => {
        const server = track(serve((key) => {
            if (rangeOf(key) === NOVEMBER) throw new Error("The api failed.");
            return { data: [record(9)], length: 1 };
        }));
        const probe = renderProbe(server.client, inputOf());

        await waitFor(() => expect(server.ranges()).toEqual(expect.arrayContaining([OCTOBER, DECEMBER])));
        expect(server.ranges()).toHaveLength(3);
        expect(probe.latest().isLoading).toBe(false);
        expect(probe.latest().records).toEqual([]);
    });

    it("loads a month over the limit as two halves, and keeps loading until they are there", async () => {
        const server = track(serve((key) => {
            const range = rangeOf(key);
            if (range === NOVEMBER) return { data: [record(1)], length: WINDOW_CHUNK_LIMIT + 100 };
            if (range === NOVEMBER_FIRST_HALF) return { data: [record(2)], length: 300 };
            if (range === NOVEMBER_SECOND_HALF) return { data: [record(3)], length: 300 };
            return { data: [], length: 0 };
        }));
        const probe = renderProbe(server.client, inputOf());

        await waitFor(() => expect(server.ranges()).toContain(NOVEMBER_SECOND_HALF));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(server.ranges().slice(0, 3)).toEqual([NOVEMBER, NOVEMBER_FIRST_HALF, NOVEMBER_SECOND_HALF]);
        expect(hidsOf(probe.latest())).toEqual([record(2)._hid, record(3)._hid]);
        // No render showed the cut list of the whole month as done.
        expect(probe.results.filter((result) => !result.isLoading).every((result) => !hidsOf(result).includes(record(1)._hid))).toBe(true);
        expect(probe.latest().overflow).toEqual([]);
    });

    it("does not cut a month with exactly as many matches as the limit", async () => {
        const server = track(serve((key) => (rangeOf(key) === NOVEMBER ? { data: [record(1)], length: WINDOW_CHUNK_LIMIT } : { data: [], length: 0 })));
        const probe = renderProbe(server.client, inputOf());

        await waitFor(() => expect(server.requests).toHaveLength(3));
        await settle();
        expect(server.ranges()).toHaveLength(3);
        expect(server.ranges()).not.toContain(NOVEMBER_FIRST_HALF);
        expect(hidsOf(probe.latest())).toEqual([record(1)._hid]);
        expect(probe.latest().overflow).toEqual([]);
    });

    it("cuts a neighbour over the limit in halves in the background", async () => {
        const server = track(serve((key) => {
            const range = rangeOf(key);
            if (range === OCTOBER) return { data: [record(8)], length: WINDOW_CHUNK_LIMIT + 1 };
            if (range === NOVEMBER) return { data: [record(1)], length: 1 };
            return { data: [record(9)], length: 1 };
        }));
        const probe = renderProbe(server.client, inputOf());

        await waitFor(() => expect(server.ranges()).toEqual(expect.arrayContaining([OCTOBER_FIRST_HALF, OCTOBER_SECOND_HALF])));
        await settle();
        expect(server.ranges()[0]).toBe(NOVEMBER);
        expect(probe.latest().isLoading).toBe(false);
        expect(hidsOf(probe.latest())).toEqual([record(1)._hid]);
        expect(probe.latest().overflow).toEqual([]);
    });

    it("loads the halves at once when the window comes back to a month over the limit", async () => {
        const server = track(serve((key) => (rangeOf(key) === NOVEMBER ? { data: [], length: WINDOW_CHUNK_LIMIT + 1 } : { data: [], length: 0 })));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(server.ranges()).toContain(NOVEMBER_SECOND_HALF));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));

        probe.rerender(inputOf({ window: timeWindow(day(2027, 3, 1), day(2027, 3, 8)) }));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        probe.rerender(inputOf());
        await settle();
        expect(probe.latest().isLoading).toBe(false);
        expect(server.ranges().filter((range) => range === NOVEMBER)).toHaveLength(1);
    });

    it("keeps a split while it is mounted, also after the cache time of the whole month", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const server = track(serve(SPLIT_NOVEMBER));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(hidsOf(probe.latest())).toEqual([record(2)._hid, record(3)._hid]));
        await settle();
        const requestCount = server.requests.length;
        const renderCount = probe.results.length;

        // The cache drops a query that nobody observes after its cacheTime.
        await act(async () => { vi.advanceTimersByTime(CACHE_TIME + 10); });
        probe.rerender(inputOf());
        await settle();
        expect(probe.results.length).toBeGreaterThan(renderCount);
        expect(probe.results.slice(renderCount).map((result) => [result.isLoading, hidsOf(result)]))
            .toEqual(probe.results.slice(renderCount).map(() => [false, [record(2)._hid, record(3)._hid]]));
        expect(server.ranges().slice(requestCount)).toEqual([]);
    });

    it("counts only the records of a single day against the limit", async () => {
        // Every day has 200 matches. A day alone is under the limit, three days are over it.
        const server = track(serve((key) => ({ data: [], length: 200 * daysOf(loadRangeOfKey(key)) })));
        const probe = renderProbe(server.client, inputOf());

        await waitFor(() => expect(server.ranges()).toContain("2026-11-16..2026-11-17"), { timeout: 5000 });
        await waitFor(() => expect(probe.latest().isLoading).toBe(false), { timeout: 5000 });
        expect(probe.latest().overflow).toEqual([]);
    });

    it("cuts down to a single day and reports a day over the limit in the window", async () => {
        const busyDay = day(2026, 11, 12);
        const server = track(serve((key) => (contains(loadRangeOfKey(key), busyDay) ? { data: [record(1)], length: WINDOW_CHUNK_LIMIT + 1 } : { data: [record(2)], length: 1 })));
        const probe = renderProbe(server.client, inputOf());

        await waitFor(() => expect(probe.latest().overflow).toHaveLength(1), { timeout: 2000 });
        const [overflow] = probe.latest().overflow;
        expect([overflow.start.toISOString(), overflow.end.toISOString()]).toEqual(["2026-11-12T00:00:00.000Z", "2026-11-13T00:00:00.000Z"]);
        expect(server.ranges()).toContain("2026-11-12..2026-11-13");
        expect(probe.latest().isLoading).toBe(false);
        // The cut list of the day is shown all the same.
        expect(hidsOf(probe.latest())).toContain(record(1)._hid);
    });

    it("does not report a day with exactly as many matches as the limit", async () => {
        const busyDay = day(2026, 11, 12);
        const server = track(serve((key) => {
            const range = loadRangeOfKey(key);
            if (!contains(range, busyDay)) return { data: [], length: 1 };
            return { data: [record(1)], length: daysOf(range) === 1 ? WINDOW_CHUNK_LIMIT : WINDOW_CHUNK_LIMIT + 1 };
        }));
        const probe = renderProbe(server.client, inputOf());

        await waitFor(() => expect(server.ranges()).toContain("2026-11-12..2026-11-13"), { timeout: 2000 });
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(probe.latest().overflow).toEqual([]);
    });

    it("does not report a day over the limit outside the window, also right before and after it", async () => {
        // The window is Nov 10 to Nov 17, and Nov 17 is not part of it.
        const busyDays = [day(2026, 11, 9), day(2026, 11, 17), day(2026, 11, 25)];
        const server = track(serve((key) => (busyDays.some((busy) => contains(loadRangeOfKey(key), busy)) ? { data: [], length: WINDOW_CHUNK_LIMIT + 1 } : { data: [], length: 1 })));
        const probe = renderProbe(server.client, inputOf());

        await waitFor(() => expect(server.ranges()).toEqual(expect.arrayContaining([
            "2026-11-09..2026-11-10",
            "2026-11-17..2026-11-18",
            "2026-11-25..2026-11-26",
        ])), { timeout: 2000 });
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(probe.latest().overflow).toEqual([]);
    });

    it("gives a record that sits in two chunks only once", async () => {
        const long = record(1);
        const server = track(serve((key) => {
            const range = rangeOf(key);
            if (range === NOVEMBER) return { data: [record(2), long], length: 2 };
            if (range === DECEMBER) return { data: [long, record(3)], length: 2 };
            return { data: [], length: 0 };
        }));
        const probe = renderProbe(server.client, inputOf({ window: timeWindow(day(2026, 11, 28), day(2026, 12, 5)) }));

        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(hidsOf(probe.latest())).toEqual([record(2)._hid, long._hid, record(3)._hid]);
    });

    it("loads every loaded chunk again on refetch, with a callback that stays the same", async () => {
        const server = track(serve());
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(server.requests).toHaveLength(3));
        const refetch = probe.latest().refetch;
        expect(probe.results.every((result) => result.refetch === refetch)).toBe(true);

        server.requests.length = 0;
        await act(async () => { await refetch(); });
        expect(server.ranges().sort()).toEqual([NOVEMBER, OCTOBER, DECEMBER].sort());
    });

    it("loads the halves again on refetch, not the whole month", async () => {
        const server = track(serve(SPLIT_NOVEMBER));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(server.ranges()).toEqual(expect.arrayContaining([OCTOBER, DECEMBER])));
        await settle();

        server.requests.length = 0;
        await act(async () => { await probe.latest().refetch(); });
        expect(server.ranges().sort()).toEqual([NOVEMBER_FIRST_HALF, NOVEMBER_SECOND_HALF, OCTOBER, DECEMBER].sort());
    });

    it("ends refetch only after every chunk has answered again", async () => {
        const server = track(serve());
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(server.requests).toHaveLength(3));
        await settle();

        server.state.hold = true;
        let done = false;
        let pending: Promise<void> = Promise.resolve();
        await act(async () => { pending = probe.latest().refetch().then(() => { done = true; }); });
        await settle();
        expect(server.requests).toHaveLength(6);
        expect(done).toBe(false);

        await server.release();
        await act(async () => { await pending; });
        expect(done).toBe(true);
    });

    it("stays not loading while a refetch runs", async () => {
        const server = track(serve((key) => ({ data: [record(rangeOf(key) === NOVEMBER ? 1 : 2)], length: 1 })));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(server.requests).toHaveLength(3));
        await settle();

        server.state.hold = true;
        const renderCount = probe.results.length;
        await act(async () => { void probe.latest().refetch(); });
        await settle();
        expect(server.requests).toHaveLength(6);
        expect(probe.results.slice(renderCount).every((result) => !result.isLoading)).toBe(true);
        expect(hidsOf(probe.latest())).toEqual([record(1)._hid]);
        await server.release();
    });

    it("sends nothing when it is not enabled or has no path", async () => {
        const server = track(serve());
        const disabled = renderProbe(server.client, inputOf({ enabled: false }));
        const pathless = renderProbe(server.client, inputOf({ requestPath: undefined }));
        await settle();
        expect(server.requests).toEqual([]);
        expect(disabled.latest().isLoading).toBe(false);
        expect(pathless.latest().isLoading).toBe(false);
        expect(pathless.latest().records).toEqual([]);

        disabled.rerender(inputOf());
        await waitFor(() => expect(server.requests.length).toBeGreaterThan(0));
        expect(server.ranges()[0]).toBe(NOVEMBER);
    });

    it("loads again with a new filter and forgets which chunks were split", async () => {
        const server = track(serve((key) => {
            const open = JSON.stringify(filterOf(key)).includes("\"open\"");
            if (open && rangeOf(key) === NOVEMBER) return { data: [record(1)], length: WINDOW_CHUNK_LIMIT + 1 };
            return { data: open ? [] : [record(5)], length: open ? 0 : 1 };
        }));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(server.ranges()).toContain(NOVEMBER_SECOND_HALF));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));

        server.requests.length = 0;
        probe.rerender(inputOf({ filter: CLOSED }));
        await waitFor(() => expect(hidsOf(probe.latest())).toEqual([record(5)._hid]));
        expect(server.ranges()[0]).toBe(NOVEMBER);
        expect(server.ranges()).not.toContain(NOVEMBER_FIRST_HALF);
        expect(JSON.stringify(filterOf(server.requests[0]))).toContain("\"closed\"");
    });

    it("sends nothing new and gives the same objects for an equal input", async () => {
        const server = track(serve((key) => ({ data: [record(rangeOf(key) === NOVEMBER ? 1 : 2)], length: 1 })));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(server.requests).toHaveLength(3));
        await settle();
        const before = probe.latest();
        const requestCount = server.requests.length;
        const renderCount = probe.results.length;

        // New objects with equal content, like a parent builds them on every render.
        probe.rerender(inputOf({
            window: timeWindow(new Date(NOVEMBER_WEEK.start.getTime()), new Date(NOVEMBER_WEEK.end.getTime())),
            filter: { _hid: "", fields: { status: { $eq: "open" } } },
            rangeFilter: (range) => dateRangeFilter(range),
            sort: { date: 1 },
            populate: ["customer"],
        }));
        await settle(100);
        expect(server.requests).toHaveLength(requestCount);
        expect(probe.results.length - renderCount).toBeLessThanOrEqual(2);
        const after = probe.latest();
        expect(after).toBe(before);
        expect(after.records).toBe(before.records);
        expect(after.overflow).toBe(before.overflow);
        expect(after.refetch).toBe(before.refetch);
    });

    it("does not update its observers for an equal input", async () => {
        const server = track(serve((key) => ({ data: [record(rangeOf(key) === NOVEMBER ? 1 : 2)], length: 1 })));
        const probe = renderProbe(server.client, inputOf({ q: "Müller", quietStatuses: [403] }));
        await waitFor(() => expect(server.requests).toHaveLength(3));
        await settle();
        const events: Array<QueryCacheNotifyEvent["type"]> = [];
        const unsubscribe = server.client.getQueryCache().subscribe((event) => { events.push(event.type); });

        probe.rerender(inputOf({
            window: timeWindow(new Date(NOVEMBER_WEEK.start.getTime()), new Date(NOVEMBER_WEEK.end.getTime())),
            filter: { _hid: "", fields: { status: { $eq: "open" } } },
            q: "Müller",
            quietStatuses: [403],
        }));
        await settle(100);
        unsubscribe();
        expect(events.filter((type) => type === "observerOptionsUpdated")).toEqual([]);
    });

    it("puts nothing into the cache without a path", async () => {
        const server = track(serve());
        const pathless = renderProbe(server.client, inputOf({ requestPath: undefined }));
        await settle();
        expect(server.client.getQueryCache().getAll()).toEqual([]);
        expect(pathless.latest().records).toEqual([]);
        expect(pathless.latest().isLoading).toBe(false);
    });

    it("keeps giving the cached records when it is turned off, and sends nothing", async () => {
        const server = track(serve((key) => ({ data: [record(rangeOf(key) === NOVEMBER ? 1 : 2)], length: 1 })));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(server.requests).toHaveLength(3));
        await settle();

        server.requests.length = 0;
        probe.rerender(inputOf({ enabled: false }));
        await settle();
        await act(async () => { await probe.latest().refetch(); });
        expect(server.requests).toEqual([]);
        expect(probe.latest().isLoading).toBe(false);
        expect(hidsOf(probe.latest())).toEqual([record(1)._hid]);
    });

    it("sends the new context hid after the data context got its id from the server", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const server = track(serve());
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(server.requests).toHaveLength(3));
        await settle();
        const firstHid = probe.contextHid();

        // The server gives a shared context its own id, the provider stays mounted.
        act(() => {
            probe.store.set(dataContextInstancesAtom, (all) => Object.fromEntries(
                Object.entries(all).map(([id, instance]) => [id, { ...instance, _hid: "DataContext.fromServer" }]),
            ));
        });
        expect(probe.contextHid()).toBe("DataContext.fromServer");
        expect(firstHid).not.toBe("DataContext.fromServer");

        // A stale chunk loads again through its observer, with the options of the last render.
        server.metas.length = 0;
        await act(async () => { vi.advanceTimersByTime(1100); });
        act(() => {
            focusManager.setFocused(false);
            focusManager.setFocused(true);
        });
        await waitFor(() => expect(server.metas.length).toBeGreaterThan(0));
        expect(server.metas.map((meta) => (meta?.headers as Record<string, string> | undefined)?.HerpContextId))
            .toEqual(server.metas.map(() => "DataContext.fromServer"));
    });

    it("loads nothing for a window over 24 months and says so", async () => {
        const server = track(serve());
        const probe = renderProbe(server.client, inputOf({ window: timeWindow(day(2026, 11, 10), day(2028, 11, 2)) }));
        await settle();
        expect(server.requests).toEqual([]);
        expect(server.client.getQueryCache().getAll()).toEqual([]);
        expect(probe.latest().windowTooLong).toBe(true);
        expect(probe.latest().isLoading).toBe(false);
        expect(probe.latest().records).toEqual([]);

        probe.rerender(inputOf({ window: timeWindow(day(2026, 11, 10), day(2028, 11, 1)) }));
        await waitFor(() => expect(server.requests).toHaveLength(26));
        expect(probe.latest().windowTooLong).toBe(false);
    });

    it("says a normal window is not too long", async () => {
        const server = track(serve());
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(probe.latest().windowTooLong).toBe(false);
    });

    it("refetches only its own chunks, not the chunks of the same window with a search text", async () => {
        const server = track(serve());
        const plain = renderProbe(server.client, inputOf());
        renderProbe(server.client, inputOf({ q: "x" }));
        await waitFor(() => expect(server.requests).toHaveLength(6));
        await settle();

        server.requests.length = 0;
        await act(async () => { await plain.latest().refetch(); });
        expect(server.requests.map(qOf)).toEqual([undefined, undefined, undefined]);
        expect(server.ranges().sort()).toEqual([NOVEMBER, OCTOBER, DECEMBER].sort());
    });

    it("counts the first day of a month together with the day before it", async () => {
        // Every day has 300 matches. A day alone is under the limit. The first day of a month loads
        // with the last day of the month before, so it has 600.
        const answer: Answer = (key) => ({ data: [], length: 300 * daysOf(loadRangeOfKey(key)) });
        const first = track(serve(answer));
        const onFirst = renderProbe(first.client, inputOf({ window: timeWindow(day(2026, 11, 1), day(2026, 11, 2)) }));
        await waitFor(() => expect(onFirst.latest().overflow).toHaveLength(1), { timeout: 5000 });
        await waitFor(() => expect(onFirst.latest().isLoading).toBe(false), { timeout: 5000 });
        expect(onFirst.latest().overflow.map((chunk) => [chunk.start.toISOString(), chunk.end.toISOString()]))
            .toEqual([["2026-11-01T00:00:00.000Z", "2026-11-02T00:00:00.000Z"]]);
        expect(first.ranges()).toContain("2026-10-31..2026-11-02");

        const inside = track(serve(answer));
        const onTenth = renderProbe(inside.client, inputOf({ window: timeWindow(day(2026, 11, 10), day(2026, 11, 11)) }));
        await waitFor(() => expect(inside.ranges()).toContain("2026-11-10..2026-11-11"), { timeout: 5000 });
        await waitFor(() => expect(onTenth.latest().isLoading).toBe(false), { timeout: 5000 });
        expect(onTenth.latest().overflow).toEqual([]);
    });

    it("does not hang when a cut gives a half without length", async () => {
        const actual = await vi.importActual<typeof WindowChunks>("./windowChunks");
        let calls = 0;
        vi.mocked(halveChunk).mockImplementation((chunk: IWindowRange): [IWindowChunk, IWindowChunk] => {
            calls++;
            if (calls > 1000) throw new Error("The split queue runs forever.");
            const empty: IWindowChunk = { start: chunk.start, end: chunk.start, key: `${chunk.start.toISOString()}/empty` };
            return [empty, { ...chunk, key: `${chunk.start.toISOString()}/${chunk.end.toISOString()}` }];
        });
        try {
            const server = track(serve((key) => (rangeOf(key) === NOVEMBER ? { data: [record(1)], length: WINDOW_CHUNK_LIMIT + 1 } : { data: [], length: 0 })));
            const probe = renderProbe(server.client, inputOf());
            await waitFor(() => expect(server.requests).toHaveLength(3));
            await settle();
            expect(calls).toBeLessThan(1000);
            expect(server.ranges().sort()).toEqual([NOVEMBER, OCTOBER, DECEMBER].sort());
            expect(probe.latest().isLoading).toBe(false);
            expect(hidsOf(probe.latest())).toEqual([record(1)._hid]);
        } finally {
            vi.mocked(halveChunk).mockImplementation(actual.halveChunk);
        }
    });
});

describe("useWindowQuery with a search text", () => {
    it("puts the search text into every chunk key, also of the neighbours and the halves", async () => {
        const server = track(serve(SPLIT_NOVEMBER));
        const probe = renderProbe(server.client, inputOf({ q: "Müller & Söhne" }));
        await waitFor(() => expect(server.ranges()).toEqual(expect.arrayContaining([NOVEMBER_FIRST_HALF, NOVEMBER_SECOND_HALF, OCTOBER, DECEMBER])));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));

        expect(server.requests.map(qOf)).toEqual(server.requests.map(() => "Müller & Söhne"));
        expect(server.requests[0]).toEqual(contentListQueryKey(PATH, {
            sort: { date: 1 },
            limit: WINDOW_CHUNK_LIMIT,
            filter: filterOf(server.requests[0]),
            populate: ["customer"],
            q: "Müller & Söhne",
        }));
        expect(hidsOf(probe.latest())).toEqual([record(2)._hid, record(3)._hid]);
    });

    it("loads again with a new search text and forgets which chunks were split", async () => {
        const server = track(serve((key) => {
            if (qOf(key) === "first" && rangeOf(key) === NOVEMBER) return { data: [record(1)], length: WINDOW_CHUNK_LIMIT + 1 };
            return { data: qOf(key) === "second" ? [record(5)] : [], length: qOf(key) === "second" ? 1 : 0 };
        }));
        const probe = renderProbe(server.client, inputOf({ q: "first" }));
        await waitFor(() => expect(server.ranges()).toContain(NOVEMBER_SECOND_HALF));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));

        server.requests.length = 0;
        probe.rerender(inputOf({ q: "second" }));
        await waitFor(() => expect(hidsOf(probe.latest())).toEqual([record(5)._hid]));
        expect(server.ranges()[0]).toBe(NOVEMBER);
        expect(server.ranges()).not.toContain(NOVEMBER_FIRST_HALF);
        expect(server.requests.map(qOf)).toEqual(server.requests.map(() => "second"));
    });
});

describe("useWindowQuery with quiet statuses", () => {
    const FORBIDDEN: Answer = (_key, meta) => { throw httpError(403, meta); };

    it("names the quiet statuses in the meta of every chunk and does not retry a quiet answer", async () => {
        const server = track(serve());
        renderProbe(server.client, inputOf({ quietStatuses: [403] }));
        await waitFor(() => expect(server.requests).toHaveLength(3));
        expect(server.metas.map((meta) => meta?.quietStatuses)).toEqual([[403], [403], [403]]);
        const options = server.client.getQueryCache().find(server.requests[0] as string[])?.options as QueryObserverOptions | undefined;
        expect(options?.retry).toBe(retryUnlessQuiet);
    });

    it("keeps the meta and the retry of the client without quiet statuses", async () => {
        const server = track(serve());
        const probe = renderProbe(server.client, inputOf({ quietStatuses: [] }));
        await waitFor(() => expect(server.requests).toHaveLength(3));
        expect(server.metas[0]).toEqual({ headers: { HerpContextId: probe.contextHid() } });
        const options = server.client.getQueryCache().find(server.requests[0] as string[])?.options as QueryObserverOptions | undefined;
        // The test client turns retry off. The hook does not change it.
        expect(options?.retry).toBe(false);
    });

    it("starts no neighbours after a quiet 403 of the window, and gives the error", async () => {
        const server = track(serve(FORBIDDEN));
        const probe = renderProbe(server.client, inputOf({ window: timeWindow(day(2026, 11, 28), day(2026, 12, 5)), quietStatuses: [403] }));
        await waitFor(() => expect(probe.latest().error).toBeDefined());
        await settle(100);
        expect(server.ranges()).toEqual([NOVEMBER, DECEMBER]);
        expect(statusOf(probe.latest().error)).toBe(403);
        expect(probe.latest().isLoading).toBe(false);
        expect(probe.latest().records).toEqual([]);
        expect(probe.latest().overflow).toEqual([]);
    });

    it("starts no neighbours when a half of a month gets a quiet 403", async () => {
        const server = track(serve((key, meta) => {
            if (rangeOf(key) === NOVEMBER_FIRST_HALF) throw httpError(403, meta);
            return SPLIT_NOVEMBER(key, meta);
        }));
        const probe = renderProbe(server.client, inputOf({ quietStatuses: [403] }));
        await waitFor(() => expect(probe.latest().error).toBeDefined());
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        await settle(100);
        expect(server.ranges()).toEqual([NOVEMBER, NOVEMBER_FIRST_HALF, NOVEMBER_SECOND_HALF]);
        expect(statusOf(probe.latest().error)).toBe(403);
        expect(hidsOf(probe.latest())).toEqual([record(3)._hid]);
    });

    it("retries a failure that is not quiet, then still loads the neighbours and gives that error", async () => {
        const server = track(serve((key, meta) => {
            if (rangeOf(key) === NOVEMBER) throw httpError(500, meta);
            return { data: [], length: 0 };
        }));
        const probe = renderProbe(server.client, inputOf({ quietStatuses: [403] }));
        await waitFor(() => expect(server.ranges()).toEqual(expect.arrayContaining([OCTOBER, DECEMBER])));
        await waitFor(() => expect(probe.latest().error).toBeDefined());
        expect(statusOf(probe.latest().error)).toBe(500);
        // The first try and three retries.
        expect(server.ranges()).toEqual([NOVEMBER, NOVEMBER, NOVEMBER, NOVEMBER, ...server.ranges().slice(4)]);
        expect(server.ranges().slice(4).sort()).toEqual([OCTOBER, DECEMBER].sort());
    });

    it("gives the first error of a chunk of the window and none of a neighbour", async () => {
        const server = track(serve((key, meta) => {
            const range = rangeOf(key);
            if (range === OCTOBER) throw httpError(500, meta);
            if (range === DECEMBER) throw httpError(502, meta);
            return { data: [], length: 0 };
        }));
        const onlyNovember = renderProbe(server.client, inputOf());
        await waitFor(() => expect(server.ranges()).toEqual(expect.arrayContaining([OCTOBER, DECEMBER])));
        await settle();
        expect(onlyNovember.latest().error).toBeUndefined();

        const overBorder = renderProbe(server.client, inputOf({ window: timeWindow(day(2026, 11, 28), day(2026, 12, 5)) }));
        await waitFor(() => expect(overBorder.latest().isLoading).toBe(false));
        expect(statusOf(overBorder.latest().error)).toBe(502);
    });

    it("gives the error of the earlier chunk when two chunks of the window fail", async () => {
        const server = track(serve((key, meta) => {
            const range = rangeOf(key);
            if (range === NOVEMBER) throw httpError(500, meta);
            if (range === DECEMBER) throw httpError(502, meta);
            return { data: [], length: 0 };
        }));
        const probe = renderProbe(server.client, inputOf({ window: timeWindow(day(2026, 11, 28), day(2026, 12, 5)) }));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(statusOf(probe.latest().error)).toBe(500);
    });

    it.each<[string, number]>([
        ["a quiet 403", 403],
        ["a 500", 500],
    ])("gives the error when a refetch fails with %s, and the chunk keeps its records", async (_name, status) => {
        // Read rights were taken away, or the api broke. Only the error changes, the records stay.
        let broken = false;
        const server = track(serve((key, meta) => {
            if (broken) throw httpError(status, meta);
            return { data: [record(rangeOf(key) === NOVEMBER ? 1 : 2)], length: 1 };
        }));
        const probe = renderProbe(server.client, inputOf({ quietStatuses: [403] }));
        await waitFor(() => expect(server.requests).toHaveLength(3));
        await settle();
        expect(probe.latest().error).toBeUndefined();

        broken = true;
        await act(async () => { await probe.latest().refetch(); });
        await settle();
        expect(statusOf(probe.latest().error)).toBe(status);
        expect(hidsOf(probe.latest())).toEqual([record(1)._hid]);
        expect(probe.latest().isLoading).toBe(false);
    });

    it.each<[string, Partial<IWindowQueryInput>]>([
        ["without quiet statuses", {}],
        ["with other quiet statuses", { quietStatuses: [404] }],
    ])("treats a 403 %s as a normal failure and still loads the neighbours", async (_name, overrides) => {
        const server = track(serve((key, meta) => {
            if (rangeOf(key) === NOVEMBER) throw httpError(403, meta);
            return { data: [], length: 0 };
        }));
        const probe = renderProbe(server.client, inputOf(overrides));
        await waitFor(() => expect(server.ranges()).toEqual(expect.arrayContaining([OCTOBER, DECEMBER])));
        expect(statusOf(probe.latest().error)).toBe(403);
    });
});

describe("useWindowQuery holds a quiet answer", () => {
    const FORBIDDEN: Answer = (_key, meta) => { throw httpError(403, meta); };
    const QUIET_403 = { status: 403, isLoading: false };

    /** A probe whose window got a quiet 403 for November. The neighbours did not load. */
    async function forbiddenProbe(answer: Answer = FORBIDDEN) {
        const server = track(serve(answer));
        const probe = renderProbe(server.client, inputOf({ quietStatuses: [403] }));
        await waitFor(() => expect(statusOf(probe.latest().error)).toBe(403));
        await settle();
        expect(server.ranges()).toEqual([NOVEMBER]);
        return { server, probe };
    }

    it("keeps the quiet error and is not loading while the window moves to a month that is not loaded yet", async () => {
        const { server, probe } = await forbiddenProbe();

        server.state.hold = true;
        const from = probe.results.length;
        probe.rerender(inputOf({ quietStatuses: [403], window: MARCH_WEEK }));
        await settle();
        // The new month asks the api, the answer may be different.
        expect(server.ranges()).toEqual([NOVEMBER, MARCH]);
        expect(probe.results.length).toBeGreaterThan(from);
        expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => QUIET_403));
        expect(probe.latest().records).toEqual([]);

        await server.release();
        await settle();
        expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => QUIET_403));
    });

    it("keeps the quiet error and is not loading while a refetch asks again", async () => {
        const { server, probe } = await forbiddenProbe();

        server.state.hold = true;
        server.requests.length = 0;
        const from = probe.results.length;
        let pending: Promise<void> = Promise.resolve();
        await act(async () => { pending = probe.latest().refetch(); });
        await settle();
        expect(server.ranges()).toEqual([NOVEMBER]);
        // react-query puts a failed query without data back to loading and drops its error.
        expect(probe.results.length).toBeGreaterThan(from);
        expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => QUIET_403));

        await server.release();
        await act(async () => { await pending; });
        expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => QUIET_403));
    });

    it("does not ask again for a month whose quiet answer is still in the cache", async () => {
        const { server, probe } = await forbiddenProbe();
        probe.rerender(inputOf({ quietStatuses: [403], window: MARCH_WEEK }));
        await waitFor(() => expect(server.ranges()).toEqual([NOVEMBER, MARCH]));
        await settle();

        // Back to November.
        const from = probe.results.length;
        probe.rerender(inputOf({ quietStatuses: [403] }));
        await settle(100);
        expect(server.ranges()).toEqual([NOVEMBER, MARCH]);
        expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => QUIET_403));

        // A new hook on the same window, for example a calendar source that mounts again.
        probe.unmount();
        const again = renderProbe(server.client, inputOf({ quietStatuses: [403] }));
        await settle(100);
        expect(server.ranges()).toEqual([NOVEMBER, MARCH]);
        expect(statesOf(again.results, 0)).toEqual(statesOf(again.results, 0).map(() => QUIET_403));
    });

    it("does not ask again on mount for a chunk that keeps its records after a quiet answer", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        let forbidden = false;
        const server = track(serve((key, meta) => {
            if (forbidden) throw httpError(403, meta);
            return { data: [record(rangeOf(key) === NOVEMBER ? 1 : 2)], length: 1 };
        }));
        const probe = renderProbe(server.client, inputOf({ quietStatuses: [403] }));
        await waitFor(() => expect(server.requests).toHaveLength(3));
        await settle();

        // The read right is taken away. The next refetch gets the quiet 403, the records stay.
        forbidden = true;
        await act(async () => { await probe.latest().refetch(); });
        await settle();
        expect(statusOf(probe.latest().error)).toBe(403);

        // The records are stale now, a normal chunk would load again on mount.
        await act(async () => { vi.advanceTimersByTime(1100); });
        probe.unmount();
        server.requests.length = 0;
        const again = renderProbe(server.client, inputOf({ quietStatuses: [403] }));
        await settle(100);
        expect(server.requests).toEqual([]);
        expect(statusOf(again.latest().error)).toBe(403);
        expect(hidsOf(again.latest())).toEqual([record(1)._hid]);
    });

    it("lets a neighbour ask again on mount, also when the cache holds a quiet answer for it", async () => {
        // The window has records, so an old quiet answer of a neighbour is out of date.
        let octoberForbidden = true;
        const server = track(serve((key, meta) => {
            if (octoberForbidden && rangeOf(key) === OCTOBER) throw httpError(403, meta);
            return { data: [record(1)], length: 1 };
        }));
        const probe = renderProbe(server.client, inputOf({ quietStatuses: [403] }));
        await waitFor(() => expect(server.requests).toHaveLength(3));
        await settle();
        expect(probe.latest().error).toBeUndefined();

        octoberForbidden = false;
        probe.unmount();
        server.requests.length = 0;
        renderProbe(server.client, inputOf({ quietStatuses: [403] }));
        await settle(100);
        expect(server.ranges()).toEqual([OCTOBER]);
    });

    it("is not loading once a chunk of the window has a quiet answer", async () => {
        const server = track(serve(FORBIDDEN));
        server.state.holdWhen = (range) => range === DECEMBER;
        const probe = renderProbe(server.client, inputOf({ window: timeWindow(day(2026, 11, 28), day(2026, 12, 5)), quietStatuses: [403] }));
        await waitFor(() => expect(statusOf(probe.latest().error)).toBe(403));
        await settle();
        expect(server.ranges()).toEqual([NOVEMBER, DECEMBER]);
        expect(probe.latest().isLoading).toBe(false);
        server.state.holdWhen = undefined;
        await server.release();
    });

    it("drops the quiet error when a month of the window answers with records", async () => {
        let forbidden = true;
        const { server, probe } = await forbiddenProbe((_key, meta) => {
            if (forbidden) throw httpError(403, meta);
            return { data: [record(5)], length: 1 };
        });

        // The read right is given back. March answers with records, April still loads.
        forbidden = false;
        server.state.holdWhen = (range) => range === APRIL;
        probe.rerender(inputOf({ quietStatuses: [403], window: timeWindow(day(2027, 3, 28), day(2027, 4, 4)) }));
        await waitFor(() => expect(hidsOf(probe.latest())).toEqual([record(5)._hid]));
        expect(server.ranges()).toEqual([NOVEMBER, MARCH, APRIL]);
        expect(probe.latest().error).toBeUndefined();
        expect(probe.latest().isLoading).toBe(true);
        server.state.holdWhen = undefined;
        await server.release();
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(probe.latest().error).toBeUndefined();

        // A month that loads after that does not bring the old error back.
        server.state.hold = true;
        const from = probe.results.length;
        probe.rerender(inputOf({ quietStatuses: [403], window: timeWindow(day(2027, 7, 5), day(2027, 7, 12)) }));
        await settle();
        expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => ({ status: undefined, isLoading: true })));
        await server.release();
    });

    it("does not hold the quiet error for a new path", async () => {
        const { server, probe } = await forbiddenProbe((key, meta) => {
            if (key[0] === PATH) throw httpError(403, meta);
            return { data: [record(5)], length: 1 };
        });

        server.state.hold = true;
        const from = probe.results.length;
        probe.rerender(inputOf({ quietStatuses: [403], requestPath: "content/shop/tasks" }));
        await settle();
        expect(probe.results.length).toBeGreaterThan(from);
        expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => ({ status: undefined, isLoading: true })));

        await server.release();
        await waitFor(() => expect(hidsOf(probe.latest())).toEqual([record(5)._hid]));
        expect(probe.latest().error).toBeUndefined();
    });

    it("holds nothing when the last answer was an error that is not quiet", async () => {
        let status = 403;
        const { server, probe } = await forbiddenProbe((_key, meta) => { throw httpError(status, meta); });

        // The api breaks. The 500 is retried, then it is the last answer.
        status = 500;
        await act(async () => { await probe.latest().refetch(); });
        await waitFor(() => expect(statusOf(probe.latest().error)).toBe(500));

        server.state.hold = true;
        const from = probe.results.length;
        await act(async () => { void probe.latest().refetch(); });
        await settle();
        expect(probe.results.length).toBeGreaterThan(from);
        expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => ({ status: undefined, isLoading: true })));
        server.state.hold = false;
        await server.release();
        await waitFor(() => expect(statusOf(probe.latest().error)).toBe(500));
    });

    it("drops a held error that is no longer quiet", async () => {
        const { server, probe } = await forbiddenProbe();

        server.state.hold = true;
        const from = probe.results.length;
        probe.rerender(inputOf({ quietStatuses: [404], window: MARCH_WEEK }));
        await settle();
        expect(probe.results.length).toBeGreaterThan(from);
        expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => ({ status: undefined, isLoading: true })));

        // Not quiet now, so the 403 is retried before it comes.
        server.state.hold = false;
        await server.release();
        await waitFor(() => expect(statusOf(probe.latest().error)).toBe(403));
    });

    it("does not hold an error that is not quiet, so a refetch or a new month of a failed window counts as loading", async () => {
        const server = track(serve((_key, meta) => { throw httpError(500, meta); }));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(server.ranges()).toHaveLength(3));
        await waitFor(() => expect(statusOf(probe.latest().error)).toBe(500));
        await settle();

        server.state.hold = true;
        let from = probe.results.length;
        let pending: Promise<void> = Promise.resolve();
        await act(async () => { pending = probe.latest().refetch(); });
        await settle();
        expect(statesOf(probe.results, from)).toContainEqual({ status: undefined, isLoading: true });
        await server.release();
        await act(async () => { await pending; });
        await waitFor(() => expect(statusOf(probe.latest().error)).toBe(500));

        from = probe.results.length;
        probe.rerender(inputOf({ window: MARCH_WEEK }));
        await settle();
        expect(statesOf(probe.results, from)).toContainEqual({ status: undefined, isLoading: true });
        await server.release();
        await waitFor(() => expect(statusOf(probe.latest().error)).toBe(500));
    });
});
