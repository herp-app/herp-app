import type { QueryFunctionContext, QueryObserverOptions } from "@tanstack/react-query";
import type { IQuery } from "herp-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import useContent, { CONTENT_CACHE_TIME, CONTENT_STALE_TIME, contentListQueryKey } from "./useContent";
import { DataContextProvider, useDataContextHid } from "../app/dataContext/DataContext";

/**
 * @file Unit tests of the query key of a content list. The key is pinned for a query with every
 * part (sort, limit, skip, populateLevel, populate, filter and q), first from what `useContent`
 * sends and then from `contentListQueryKey`, so both give the same key and share the cache. It also
 * pins what `useContent` sends besides the key: the hid of the data context as header, cacheTime and
 * staleTime (the shared constants the window query and the paged list use too), and the options of
 * the caller, which win over these defaults.
 */

type ContentOptions = Parameters<typeof useContent>[2];

const PATH = "/content/shop/orders";

const FULL_QUERY: IQuery = {
    sort: { date: -1, number: 1 },
    limit: 50,
    skip: 100,
    populateLevel: 2,
    populate: ["customer", "items.product"],
    filter: { _hid: "", fields: { status: { $eq: "open" }, total: { $gte: 10 } } },
    q: "Müller & Söhne",
};

const FULL_KEY = [
    PATH,
    "sort={\"date\":-1,\"number\":1}",
    "limit=50",
    "skip=100",
    "populateLevel=2",
    "populate=customer",
    "populate=items.product",
    "filter={\"_hid\":\"\",\"fields\":{\"status\":{\"$eq\":\"open\"},\"total\":{\"$gte\":10}}}",
    "q=M%C3%BCller%20%26%20S%C3%B6hne",
];

function serve() {
    const calls: QueryFunctionContext[] = [];
    const queryFn = vi.fn(async (context: QueryFunctionContext) => {
        calls.push(context);
        return { data: [], length: 0 };
    });
    const client = new QueryClient({ defaultOptions: { queries: { queryFn, retry: false } } });
    return { client, calls };
}

function Probe({ path, query, options, contextHids }: { path?: string; query?: IQuery; options?: ContentOptions; contextHids: string[] }) {
    contextHids.push(useDataContextHid());
    useContent(path, query, options);
    return null;
}

function renderProbe(client: QueryClient, path?: string, query?: IQuery, options?: ContentOptions) {
    const contextHids: string[] = [];
    render(
        <QueryClientProvider client={client}>
            <Provider store={createStore()}>
                <DataContextProvider contextName="root">
                    <Probe path={path} query={query} options={options} contextHids={contextHids} />
                </DataContextProvider>
            </Provider>
        </QueryClientProvider>,
    );
    return { contextHid: () => contextHids[contextHids.length - 1] };
}

afterEach(() => cleanup());

describe("useContent", () => {
    it("sends the pinned key for a query with every part", async () => {
        const { client, calls } = serve();
        renderProbe(client, PATH, FULL_QUERY);
        await waitFor(() => expect(calls).toHaveLength(1));
        expect(calls[0].queryKey).toEqual(FULL_KEY);
    });

    it("leaves out empty parts", async () => {
        const { client, calls } = serve();
        renderProbe(client, PATH, { limit: 0, skip: 0, populateLevel: 0, populate: [], q: "" });
        await waitFor(() => expect(calls).toHaveLength(1));
        expect(calls[0].queryKey).toEqual([PATH]);
    });

    it("sends no request without a path", async () => {
        const { client, calls } = serve();
        renderProbe(client, undefined, FULL_QUERY);
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(calls).toEqual([]);
    });

    it("sends the hid of the data context as header and keeps cacheTime and staleTime", async () => {
        const { client, calls } = serve();
        const probe = renderProbe(client, PATH, FULL_QUERY);
        await waitFor(() => expect(calls).toHaveLength(1));
        expect(probe.contextHid()).not.toBe("");
        expect(calls[0].meta?.headers).toEqual({ HerpContextId: probe.contextHid() });
        // A query keeps the options of its last fetch, so they hold the staleTime of the hook.
        const options = client.getQueryCache().find(FULL_KEY)?.options as QueryObserverOptions | undefined;
        expect(options?.cacheTime).toBe(1000 * 60 * 60);
        expect(options?.staleTime).toBe(1000);
    });

    it("shares its cacheTime and staleTime as constants", async () => {
        expect(CONTENT_CACHE_TIME).toBe(1000 * 60 * 60);
        expect(CONTENT_STALE_TIME).toBe(1000);
        const { client, calls } = serve();
        renderProbe(client, PATH, FULL_QUERY);
        await waitFor(() => expect(calls).toHaveLength(1));
        const options = client.getQueryCache().find(FULL_KEY)?.options as QueryObserverOptions | undefined;
        expect(options?.cacheTime).toBe(CONTENT_CACHE_TIME);
        expect(options?.staleTime).toBe(CONTENT_STALE_TIME);
    });

    it("sends no request when the caller turns it off", async () => {
        const { client, calls } = serve();
        renderProbe(client, PATH, FULL_QUERY, { enabled: false });
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(calls).toEqual([]);
    });

    it("lets the options of the caller win over its defaults", async () => {
        const { client, calls } = serve();
        renderProbe(client, PATH, FULL_QUERY, { staleTime: 5 });
        await waitFor(() => expect(calls).toHaveLength(1));
        const options = client.getQueryCache().find(FULL_KEY)?.options as QueryObserverOptions | undefined;
        expect(options?.staleTime).toBe(5);
        expect(options?.cacheTime).toBe(1000 * 60 * 60);
    });
});

describe("contentListQueryKey", () => {
    it("gives the same key as useContent sends", async () => {
        const { client, calls } = serve();
        renderProbe(client, PATH, FULL_QUERY);
        await waitFor(() => expect(calls).toHaveLength(1));
        expect(contentListQueryKey(PATH, FULL_QUERY)).toEqual(calls[0].queryKey);
        expect(contentListQueryKey(PATH, FULL_QUERY)).toEqual(FULL_KEY);
    });

    it("gives only the path for an empty query", () => {
        expect(contentListQueryKey(PATH)).toEqual([PATH]);
        expect(contentListQueryKey(PATH, { limit: 0, skip: 0, q: "" })).toEqual([PATH]);
    });

    it("gives an empty key without a path", () => {
        expect(contentListQueryKey(undefined, FULL_QUERY)).toEqual([]);
    });
});
