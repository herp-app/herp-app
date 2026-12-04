import type { QueryCacheNotifyEvent, QueryFunctionContext, QueryObserverOptions } from "@tanstack/react-query";
import type { IFilter, IListResponse, IValues } from "herp-types";
import type { IPagedListQueryInput, IPagedListQueryResult } from "./usePagedListQuery";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import { PAGED_LIST_PAGE_SIZE, usePagedListQuery } from "./usePagedListQuery";
import { CONTENT_CACHE_TIME, CONTENT_STALE_TIME, contentListQueryKey } from "../../../utils/useContent";
import { quietStatusesOf, retryUnlessQuiet } from "../../../utils/quietStatuses";
import { DataContextProvider, dataContextInstancesAtom, useDataContextHid } from "../../../app/dataContext/DataContext";

/**
 * @file Unit tests of the paged list query, the backlog of the planner. A query client records
 * every key its default query function gets, like the app's one does. The stub server answers by
 * skip and limit of a request. The tests check the first page with the key `useContent` would send,
 * load more with skip, the page size (at most 500, whole rows, a default for bad values), hasMore
 * and total (from the newest answer, also when a refetch changes only the total, no more after a
 * failed refetch), a record on two pages once, that a new path, filter, q, sort, populate or page
 * size starts with one page again, refetch of every loaded page with a stable callback (only its own
 * keys), isLoading, enabled (cached records stay), a path that puts nothing in the cache, quiet
 * statuses and the error, the hold of a quiet answer (like the window query), the shared cache
 * constants, a new context hid, and that an equal input sends nothing new and gives the same objects.
 */

const REQUEST_PATH = "content/shop/jobs";
const PATH = "/" + REQUEST_PATH;
const OPEN: IFilter = { _hid: "", fields: { status: { $eq: "open" } } };

function record(id: number): IValues {
    return { _hid: `Content__shop__jobs.${String(id).padStart(24, "0")}` };
}

function hidsOf(result: IPagedListQueryResult): unknown[] {
    return result.records.map((item) => item._hid);
}

function partOf(key: ReadonlyArray<unknown>, name: string): string | undefined {
    const part = key.find((item): item is string => typeof item === "string" && item.startsWith(name + "="));
    return part === undefined ? undefined : part.slice(name.length + 1);
}

/** The skip of a request, 0 when the key has none. */
function skipOf(key: ReadonlyArray<unknown>): number {
    return Number(partOf(key, "skip") ?? 0);
}

function qOf(key: ReadonlyArray<unknown>): string | undefined {
    const part = partOf(key, "q");
    return part === undefined ? undefined : decodeURIComponent(part);
}

type Answer = (key: ReadonlyArray<unknown>, meta: QueryFunctionContext["meta"]) => IListResponse<IValues>;

/** A list of `total` rows. Row n has the id n + 1. A page gives its rows, but at most three, so the tests stay small. */
function rowsOf(total: number): Answer {
    return (key) => {
        const skip = skipOf(key);
        const limit = Number(partOf(key, "limit") ?? PAGED_LIST_PAGE_SIZE);
        const count = Math.max(0, Math.min(limit, total - skip, 3));
        return { data: Array.from({ length: count }, (_, index) => record(skip + index + 1)), length: total };
    };
}

function httpError(status: number, meta: QueryFunctionContext["meta"]): Error {
    return Object.assign(new Error(`Request failed with status code ${status}`), {
        response: { status },
        config: { quietStatuses: quietStatusesOf(meta) },
    });
}

function statusOf(error: unknown): unknown {
    return (error as { response?: { status?: unknown } } | undefined)?.response?.status;
}

function serve(answer: Answer = rowsOf(0)) {
    const requests: Array<ReadonlyArray<unknown>> = [];
    const metas: Array<QueryFunctionContext["meta"]> = [];
    const held: Array<() => void> = [];
    const state = { hold: false };
    const queryFn = vi.fn(async ({ queryKey, meta }: QueryFunctionContext) => {
        requests.push(queryKey);
        metas.push(meta);
        if (state.hold) await new Promise<void>((resolve) => held.push(resolve));
        return answer(queryKey, meta);
    });
    const quiet = () => undefined;
    const client = new QueryClient({
        // Retry is off, but the hook turns it on with quiet statuses. Then a retry comes at once.
        defaultOptions: { queries: { queryFn, retry: false, retryDelay: 0 } },
        logger: { log: quiet, warn: quiet, error: quiet },
    });
    const release = async () => {
        await act(async () => {
            for (const resolve of held.splice(0)) resolve();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
    };
    return { client, requests, metas, state, release, skips: () => requests.map(skipOf) };
}

function Probe({ input, results, contextHids }: { input: IPagedListQueryInput; results: IPagedListQueryResult[]; contextHids: string[] }) {
    contextHids.push(useDataContextHid());
    results.push(usePagedListQuery(input));
    return null;
}

function renderProbe(client: QueryClient, input: IPagedListQueryInput) {
    const results: IPagedListQueryResult[] = [];
    const contextHids: string[] = [];
    const store = createStore();
    const tree = (next: IPagedListQueryInput) => (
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
        rerender: (next: IPagedListQueryInput) => rendered.rerender(tree(next)),
        unmount: () => rendered.unmount(),
    };
}

/** The error status and the loading flag of every render from `from` on. */
function statesOf(results: ReadonlyArray<IPagedListQueryResult>, from: number): Array<{ status: unknown; isLoading: boolean }> {
    return results.slice(from).map((result) => ({ status: statusOf(result.error), isLoading: result.isLoading }));
}

function inputOf(overrides: Partial<IPagedListQueryInput> = {}): IPagedListQueryInput {
    return {
        requestPath: REQUEST_PATH,
        filter: OPEN,
        sort: { rank: 1 },
        populate: ["customer"],
        ...overrides,
    };
}

const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

/** Loads one more page and waits for its answer. */
async function loadMore(probe: ReturnType<typeof renderProbe>, server: ReturnType<typeof serve>, requestCount: number) {
    act(() => { probe.latest().loadMore(); });
    await waitFor(() => expect(server.requests).toHaveLength(requestCount));
    await waitFor(() => expect(probe.latest().isLoading).toBe(false));
}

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

describe("usePagedListQuery", () => {
    it("has pages of 500, the cap of the api", () => {
        expect(PAGED_LIST_PAGE_SIZE).toBe(500);
    });

    it("loads the first page with the key useContent would send", async () => {
        const server = track(serve(rowsOf(2)));
        const probe = renderProbe(server.client, inputOf({ q: "Müller" }));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));

        expect(server.requests).toEqual([contentListQueryKey(PATH, {
            sort: { rank: 1 },
            limit: 500,
            filter: OPEN,
            populate: ["customer"],
            q: "Müller",
        })]);
        expect(server.requests[0].some((part) => String(part).startsWith("skip="))).toBe(false);
        expect(probe.contextHid()).not.toBe("");
        expect(server.metas[0]).toEqual({ headers: { HerpContextId: probe.contextHid() } });
        expect(hidsOf(probe.latest())).toEqual([record(1)._hid, record(2)._hid]);
        expect(probe.latest().total).toBe(2);
        expect(probe.latest().hasMore).toBe(false);
        expect(probe.latest().error).toBeUndefined();
    });

    it("keeps a path that already starts with a slash", async () => {
        const server = track(serve());
        renderProbe(server.client, inputOf({ requestPath: PATH }));
        await waitFor(() => expect(server.requests).toHaveLength(1));
        expect(server.requests[0][0]).toBe(PATH);
    });

    it("shares cacheTime and staleTime with useContent", async () => {
        const server = track(serve());
        renderProbe(server.client, inputOf());
        await waitFor(() => expect(server.requests).toHaveLength(1));
        const options = server.client.getQueryCache().find(server.requests[0] as string[])?.options as QueryObserverOptions | undefined;
        expect(options?.cacheTime).toBe(CONTENT_CACHE_TIME);
        expect(options?.staleTime).toBe(CONTENT_STALE_TIME);
    });

    it("loads the next page with skip on load more, until every row is there", async () => {
        const server = track(serve(rowsOf(1001)));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(probe.latest().total).toBe(1001);
        expect(probe.latest().hasMore).toBe(true);

        await loadMore(probe, server, 2);
        expect(server.skips()).toEqual([0, 500]);
        expect(server.requests[1]).toEqual(contentListQueryKey(PATH, {
            sort: { rank: 1 },
            limit: 500,
            skip: 500,
            filter: OPEN,
            populate: ["customer"],
        }));
        expect(probe.latest().hasMore).toBe(true);

        await loadMore(probe, server, 3);
        expect(server.skips()).toEqual([0, 500, 1000]);
        expect(hidsOf(probe.latest())).toEqual([1, 2, 3, 501, 502, 503, 1001].map((id) => record(id)._hid));
        expect(probe.latest().hasMore).toBe(false);
    });

    it("says there is no more when the loaded pages cover the total exactly", async () => {
        const server = track(serve(rowsOf(1000)));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(probe.latest().hasMore).toBe(true);
        await loadMore(probe, server, 2);
        expect(probe.latest().hasMore).toBe(false);
    });

    it("uses its page size for limit and skip", async () => {
        const server = track(serve(rowsOf(120)));
        const probe = renderProbe(server.client, inputOf({ pageSize: 50 }));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(partOf(server.requests[0], "limit")).toBe("50");
        await loadMore(probe, server, 2);
        expect(server.skips()).toEqual([0, 50]);
        expect(probe.latest().hasMore).toBe(true);
        await loadMore(probe, server, 3);
        expect(server.skips()).toEqual([0, 50, 100]);
        expect(probe.latest().hasMore).toBe(false);
    });

    it("asks for at most 500 rows per page, the cap of the api, also with a bigger page size", async () => {
        // The api sends at most 500 rows, whatever the limit says. So skip must move by 500 as well.
        const server = track(serve(rowsOf(1500)));
        const probe = renderProbe(server.client, inputOf({ pageSize: 1000 }));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(partOf(server.requests[0], "limit")).toBe("500");
        await loadMore(probe, server, 2);
        expect(probe.latest().hasMore).toBe(true);
        await loadMore(probe, server, 3);
        expect(server.skips()).toEqual([0, 500, 1000]);
        expect(probe.latest().hasMore).toBe(false);
    });

    it.each<[string, number]>([
        ["0", 0],
        ["a negative size", -5],
        ["a size below 1", 0.5],
        ["NaN", Number.NaN],
        ["Infinity", Number.POSITIVE_INFINITY],
    ])("uses pages of 500 for a page size of %s", async (_name, pageSize) => {
        const server = track(serve(rowsOf(1200)));
        const probe = renderProbe(server.client, inputOf({ pageSize }));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(partOf(server.requests[0], "limit")).toBe("500");
        await loadMore(probe, server, 2);
        expect(server.skips()).toEqual([0, 500]);
        expect(probe.latest().hasMore).toBe(true);
    });

    it("uses whole rows for a page size with a fraction", async () => {
        const server = track(serve(rowsOf(5)));
        const probe = renderProbe(server.client, inputOf({ pageSize: 2.7 }));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(partOf(server.requests[0], "limit")).toBe("2");
        await loadMore(probe, server, 2);
        expect(server.skips()).toEqual([0, 2]);
        expect(probe.latest().hasMore).toBe(true);
    });

    it("loads nothing more when there is no more", async () => {
        const server = track(serve(rowsOf(3)));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        act(() => { probe.latest().loadMore(); });
        await settle();
        expect(server.requests).toHaveLength(1);
    });

    it("adds only one page when load more is called twice before the next render", async () => {
        const server = track(serve(rowsOf(2000)));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        act(() => {
            const { loadMore: more } = probe.latest();
            more();
            more();
        });
        await settle();
        expect(server.skips()).toEqual([0, 500]);
    });

    it("waits for the last page before it offers more", async () => {
        const server = track(serve(rowsOf(2000)));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));

        server.state.hold = true;
        act(() => { probe.latest().loadMore(); });
        await settle();
        expect(probe.latest().isLoading).toBe(true);
        expect(probe.latest().hasMore).toBe(false);
        act(() => { probe.latest().loadMore(); });
        await settle();
        expect(server.skips()).toEqual([0, 500]);

        await server.release();
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(probe.latest().hasMore).toBe(true);
    });

    it("takes the total from the newest answer", async () => {
        let total = 1200;
        const server = track(serve((key, meta) => rowsOf(total)(key, meta)));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(probe.latest().total).toBe(1200);

        // Rows were deleted in between. The second page knows it.
        total = 900;
        await settle(10);
        await loadMore(probe, server, 2);
        expect(probe.latest().total).toBe(900);
        expect(probe.latest().hasMore).toBe(false);
    });

    it("takes a new total from a refetch that keeps the rows, and offers more once it passes the loaded pages", async () => {
        // The backlog grows beyond the loaded pages. The rows of the page stay the same objects.
        let total = 40;
        const server = track(serve((key, meta) => rowsOf(total)(key, meta)));
        const probe = renderProbe(server.client, inputOf({ pageSize: 50 }));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(probe.latest().total).toBe(40);
        expect(probe.latest().hasMore).toBe(false);
        const records = probe.latest().records;

        total = 45;
        await act(async () => { await probe.latest().refetch(); });
        await settle();
        expect(probe.latest().records).toBe(records);
        expect(probe.latest().total).toBe(45);
        expect(probe.latest().hasMore).toBe(false);

        total = 60;
        await act(async () => { await probe.latest().refetch(); });
        await settle();
        expect(probe.latest().records).toBe(records);
        expect(probe.latest().total).toBe(60);
        expect(probe.latest().hasMore).toBe(true);
    });

    it("gives a record that moved to the next page only once", async () => {
        const server = track(serve((key) => (skipOf(key) === 0
            ? { data: [record(1), record(2)], length: 600 }
            : { data: [record(2), record(3)], length: 600 })));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        await loadMore(probe, server, 2);
        expect(hidsOf(probe.latest())).toEqual([record(1)._hid, record(2)._hid, record(3)._hid]);
    });

    it("is loading until the first page has its answer", async () => {
        const server = track(serve(rowsOf(2)));
        server.state.hold = true;
        const probe = renderProbe(server.client, inputOf());
        await settle();
        expect(probe.latest().isLoading).toBe(true);
        expect(probe.latest().records).toEqual([]);
        expect(probe.latest().hasMore).toBe(false);
        await server.release();
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        expect(probe.latest().records).toHaveLength(2);
    });

    it.each<[string, Partial<IPagedListQueryInput>]>([
        ["path", { requestPath: "content/shop/tasks" }],
        ["filter", { filter: { _hid: "", fields: { status: { $eq: "closed" } } } }],
        ["search text", { q: "Müller" }],
        ["sort", { sort: { rank: -1 } }],
        ["populate", { populate: ["owner"] }],
        ["page size", { pageSize: 100 }],
    ])("starts with one page again for a new %s", async (_name, change) => {
        const server = track(serve(rowsOf(2000)));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        await loadMore(probe, server, 2);

        server.requests.length = 0;
        probe.rerender(inputOf(change));
        await waitFor(() => expect(server.requests).toHaveLength(1));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        await settle();
        expect(server.skips()).toEqual([0]);
        expect(probe.latest().records).toHaveLength(3);

        // Back to the first list it starts with one page, too. The page is still in the cache.
        server.requests.length = 0;
        probe.rerender(inputOf());
        await waitFor(() => expect(probe.latest().records).toHaveLength(3));
        await settle();
        expect(server.skips().every((skip) => skip === 0)).toBe(true);
    });

    it("keeps its pages for an equal input, sends nothing new and gives the same objects", async () => {
        const server = track(serve(rowsOf(2000)));
        const probe = renderProbe(server.client, inputOf({ q: "Müller", quietStatuses: [403] }));
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        await loadMore(probe, server, 2);
        await settle();
        const before = probe.latest();
        const requestCount = server.requests.length;
        const events: Array<QueryCacheNotifyEvent["type"]> = [];
        const unsubscribe = server.client.getQueryCache().subscribe((event) => { events.push(event.type); });

        probe.rerender(inputOf({
            filter: { _hid: "", fields: { status: { $eq: "open" } } },
            sort: { rank: 1 },
            populate: ["customer"],
            q: "Müller",
            quietStatuses: [403],
        }));
        await settle(100);
        unsubscribe();
        expect(server.requests).toHaveLength(requestCount);
        expect(events.filter((type) => type === "observerOptionsUpdated")).toEqual([]);
        const after = probe.latest();
        expect(after).toBe(before);
        expect(after.records).toBe(before.records);
        expect(after.records).toHaveLength(6);
    });

    it("loads every loaded page again on refetch, with a callback that stays the same", async () => {
        const server = track(serve(rowsOf(2000)));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        const refetch = probe.latest().refetch;
        await loadMore(probe, server, 2);
        await settle();
        expect(probe.results.every((result) => result.refetch === refetch)).toBe(true);

        server.requests.length = 0;
        server.state.hold = true;
        let done = false;
        let pending: Promise<void> = Promise.resolve();
        await act(async () => { pending = refetch().then(() => { done = true; }); });
        await settle();
        expect(server.skips().sort()).toEqual([0, 500]);
        expect(done).toBe(false);
        // A refetch does not make the list loading again.
        expect(probe.latest().isLoading).toBe(false);

        await server.release();
        await act(async () => { await pending; });
        expect(done).toBe(true);
    });

    it("refetches only its own pages, not the pages of the same list with a search text", async () => {
        const server = track(serve(rowsOf(2)));
        const plain = renderProbe(server.client, inputOf());
        renderProbe(server.client, inputOf({ q: "x" }));
        await waitFor(() => expect(server.requests).toHaveLength(2));
        await settle();

        server.requests.length = 0;
        await act(async () => { await plain.latest().refetch(); });
        expect(server.requests.map(qOf)).toEqual([undefined]);
    });

    it("sends nothing when it is not enabled, and keeps giving the cached records", async () => {
        const server = track(serve(rowsOf(2)));
        const disabled = renderProbe(server.client, inputOf({ enabled: false }));
        await settle();
        expect(server.requests).toEqual([]);
        expect(disabled.latest().isLoading).toBe(false);
        expect(disabled.latest().records).toEqual([]);

        disabled.rerender(inputOf());
        await waitFor(() => expect(disabled.latest().records).toHaveLength(2));

        server.requests.length = 0;
        disabled.rerender(inputOf({ enabled: false }));
        await settle();
        await act(async () => { await disabled.latest().refetch(); });
        expect(server.requests).toEqual([]);
        expect(disabled.latest().records).toHaveLength(2);
        expect(disabled.latest().isLoading).toBe(false);
    });

    it("puts nothing into the cache without a path", async () => {
        const server = track(serve(rowsOf(2)));
        const pathless = renderProbe(server.client, inputOf({ requestPath: undefined }));
        await settle();
        expect(server.client.getQueryCache().getAll()).toEqual([]);
        expect(pathless.latest().isLoading).toBe(false);
        expect(pathless.latest().records).toEqual([]);
        expect(pathless.latest().hasMore).toBe(false);
    });

    it("sends the new context hid after the data context got its id from the server", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const server = track(serve(rowsOf(2)));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));
        await settle();

        act(() => {
            probe.store.set(dataContextInstancesAtom, (all) => Object.fromEntries(
                Object.entries(all).map(([id, instance]) => [id, { ...instance, _hid: "DataContext.fromServer" }]),
            ));
        });
        expect(probe.contextHid()).toBe("DataContext.fromServer");

        server.metas.length = 0;
        await act(async () => { vi.advanceTimersByTime(1100); });
        act(() => {
            focusManager.setFocused(false);
            focusManager.setFocused(true);
        });
        await waitFor(() => expect(server.metas).toHaveLength(1));
        expect((server.metas[0]?.headers as Record<string, string> | undefined)?.HerpContextId).toBe("DataContext.fromServer");
    });
});

describe("usePagedListQuery with quiet statuses and errors", () => {
    it("names the quiet statuses in the meta and does not retry a quiet answer", async () => {
        const server = track(serve((_key, meta) => { throw httpError(403, meta); }));
        const probe = renderProbe(server.client, inputOf({ quietStatuses: [403] }));
        await waitFor(() => expect(probe.latest().error).toBeDefined());
        await settle();
        expect(server.requests).toHaveLength(1);
        expect(server.metas[0]?.quietStatuses).toEqual([403]);
        const options = server.client.getQueryCache().find(server.requests[0] as string[])?.options as QueryObserverOptions | undefined;
        expect(options?.retry).toBe(retryUnlessQuiet);
        expect(statusOf(probe.latest().error)).toBe(403);
        expect(probe.latest().isLoading).toBe(false);
        expect(probe.latest().records).toEqual([]);
        expect(probe.latest().hasMore).toBe(false);
    });

    it("keeps the meta and the retry of the client without quiet statuses", async () => {
        const server = track(serve());
        const probe = renderProbe(server.client, inputOf({ quietStatuses: [] }));
        await waitFor(() => expect(server.requests).toHaveLength(1));
        expect(server.metas[0]).toEqual({ headers: { HerpContextId: probe.contextHid() } });
        const options = server.client.getQueryCache().find(server.requests[0] as string[])?.options as QueryObserverOptions | undefined;
        expect(options?.retry).toBe(false);
    });

    it("offers no more after a failed page and gives the error of the first page that failed", async () => {
        let broken: "none" | "second" | "all" = "none";
        const server = track(serve((key, meta) => {
            if (broken !== "none" && skipOf(key) === 500) throw httpError(500, meta);
            if (broken === "all" && skipOf(key) === 0) throw httpError(502, meta);
            return rowsOf(2000)(key, meta);
        }));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(probe.latest().isLoading).toBe(false));

        broken = "second";
        await loadMore(probe, server, 2);
        expect(statusOf(probe.latest().error)).toBe(500);
        expect(probe.latest().hasMore).toBe(false);
        expect(probe.latest().records).toHaveLength(3);

        // Both pages fail now. The first page keeps its old rows and gives its error.
        broken = "all";
        await act(async () => { await probe.latest().refetch(); });
        await settle();
        expect(statusOf(probe.latest().error)).toBe(502);
        expect(probe.latest().records).toHaveLength(3);
    });

    describe("a quiet answer it holds", () => {
        const FORBIDDEN: Answer = (_key, meta) => { throw httpError(403, meta); };
        const QUIET_403 = { status: 403, isLoading: false };

        async function forbiddenProbe(answer: Answer = FORBIDDEN) {
            const server = track(serve(answer));
            const probe = renderProbe(server.client, inputOf({ quietStatuses: [403] }));
            await waitFor(() => expect(statusOf(probe.latest().error)).toBe(403));
            await settle();
            expect(server.requests).toHaveLength(1);
            return { server, probe };
        }

        it("keeps the quiet error and is not loading while a refetch asks again", async () => {
            const { server, probe } = await forbiddenProbe();

            server.state.hold = true;
            const from = probe.results.length;
            let pending: Promise<void> = Promise.resolve();
            await act(async () => { pending = probe.latest().refetch(); });
            await settle();
            expect(server.requests).toHaveLength(2);
            expect(probe.results.length).toBeGreaterThan(from);
            expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => QUIET_403));

            await server.release();
            await act(async () => { await pending; });
            expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => QUIET_403));
            expect(probe.latest().hasMore).toBe(false);
        });

        it("keeps the quiet error and is not loading while a new search text loads", async () => {
            const { server, probe } = await forbiddenProbe();

            server.state.hold = true;
            const from = probe.results.length;
            probe.rerender(inputOf({ quietStatuses: [403], q: "Müller" }));
            await settle();
            expect(server.requests.map(qOf)).toEqual([undefined, "Müller"]);
            expect(probe.results.length).toBeGreaterThan(from);
            expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => QUIET_403));

            await server.release();
            await settle();
            expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => QUIET_403));
        });

        it("does not ask again for a page whose quiet answer is still in the cache", async () => {
            const { server, probe } = await forbiddenProbe();
            probe.rerender(inputOf({ quietStatuses: [403], q: "Müller" }));
            await waitFor(() => expect(server.requests).toHaveLength(2));
            await settle();

            const from = probe.results.length;
            probe.rerender(inputOf({ quietStatuses: [403] }));
            await settle(100);
            expect(server.requests).toHaveLength(2);
            expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => QUIET_403));

            probe.unmount();
            const again = renderProbe(server.client, inputOf({ quietStatuses: [403] }));
            await settle(100);
            expect(server.requests).toHaveLength(2);
            expect(statesOf(again.results, 0)).toEqual(statesOf(again.results, 0).map(() => QUIET_403));
        });

        it("does not ask again on mount for a page that keeps its rows after a quiet answer", async () => {
            vi.useFakeTimers({ shouldAdvanceTime: true });
            let forbidden = false;
            const server = track(serve((key, meta) => {
                if (forbidden) throw httpError(403, meta);
                return rowsOf(2)(key, meta);
            }));
            const probe = renderProbe(server.client, inputOf({ quietStatuses: [403] }));
            await waitFor(() => expect(probe.latest().records).toHaveLength(2));

            forbidden = true;
            await act(async () => { await probe.latest().refetch(); });
            await settle();
            expect(statusOf(probe.latest().error)).toBe(403);

            await act(async () => { vi.advanceTimersByTime(1100); });
            probe.unmount();
            server.requests.length = 0;
            const again = renderProbe(server.client, inputOf({ quietStatuses: [403] }));
            await settle(100);
            expect(server.requests).toEqual([]);
            expect(statusOf(again.latest().error)).toBe(403);
            expect(again.latest().records).toHaveLength(2);
        });

        it("drops the quiet error when a page answers with rows", async () => {
            let forbidden = true;
            const { server, probe } = await forbiddenProbe((key, meta) => {
                if (forbidden) throw httpError(403, meta);
                return rowsOf(2)(key, meta);
            });

            forbidden = false;
            probe.rerender(inputOf({ quietStatuses: [403], q: "Müller" }));
            await waitFor(() => expect(probe.latest().records).toHaveLength(2));
            expect(probe.latest().error).toBeUndefined();

            server.state.hold = true;
            const from = probe.results.length;
            probe.rerender(inputOf({ quietStatuses: [403], q: "Schmidt" }));
            await settle();
            expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => ({ status: undefined, isLoading: true })));
            await server.release();
        });

        it("does not hold the quiet error for a new path", async () => {
            const { server, probe } = await forbiddenProbe((key, meta) => {
                if (key[0] === PATH) throw httpError(403, meta);
                return rowsOf(2)(key, meta);
            });

            server.state.hold = true;
            const from = probe.results.length;
            probe.rerender(inputOf({ quietStatuses: [403], requestPath: "content/shop/tasks" }));
            await settle();
            expect(probe.results.length).toBeGreaterThan(from);
            expect(statesOf(probe.results, from)).toEqual(statesOf(probe.results, from).map(() => ({ status: undefined, isLoading: true })));
            await server.release();
            await waitFor(() => expect(probe.latest().records).toHaveLength(2));
            expect(probe.latest().error).toBeUndefined();
        });

        it("does not hold an error that is not quiet, so a refetch of a failed page counts as loading", async () => {
            const server = track(serve((_key, meta) => { throw httpError(500, meta); }));
            const probe = renderProbe(server.client, inputOf());
            await waitFor(() => expect(statusOf(probe.latest().error)).toBe(500));
            await settle();

            server.state.hold = true;
            const from = probe.results.length;
            let pending: Promise<void> = Promise.resolve();
            await act(async () => { pending = probe.latest().refetch(); });
            await settle();
            expect(statesOf(probe.results, from)).toContainEqual({ status: undefined, isLoading: true });
            await server.release();
            await act(async () => { await pending; });
            await waitFor(() => expect(statusOf(probe.latest().error)).toBe(500));
        });
    });

    it("offers no more after a refetch of the last page fails, while the page keeps its rows", async () => {
        let broken = false;
        const server = track(serve((key, meta) => {
            if (broken) throw httpError(500, meta);
            return rowsOf(1200)(key, meta);
        }));
        const probe = renderProbe(server.client, inputOf());
        await waitFor(() => expect(probe.latest().hasMore).toBe(true));

        broken = true;
        await act(async () => { await probe.latest().refetch(); });
        await settle();
        expect(statusOf(probe.latest().error)).toBe(500);
        expect(probe.latest().records).toHaveLength(3);
        expect(probe.latest().total).toBe(1200);
        expect(probe.latest().hasMore).toBe(false);
    });
});
