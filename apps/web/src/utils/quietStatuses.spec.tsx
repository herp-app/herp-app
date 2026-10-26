import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";
import type { QueryFunctionContext } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Axios, { AxiosError } from "axios";
import { Provider, createStore } from "jotai";
import { QUIET_FORBIDDEN, holdsQuietAnswer, isQuietError, quietStatusesOf, retryUnlessQuiet } from "./quietStatuses";
import { queryClient as appQueryClient } from "./queryClient";
import useConfiguration from "./useConfiguration";
import SystemLogMessagesInterceptor from "../components/systemLogMessages/SystemLogMessagesInterceptor";
import { SystemLogMessagesProvider, useSystemLogMessagesState } from "../components/systemLogMessages/SystemLogMessagesContext";
import { DataContextProvider } from "../app/dataContext/DataContext";

/**
 * @file Unit tests of quiet statuses: reading them from a query's meta and an error, the retry rule,
 * and the whole chain — a quiet 403 through the app's default query function is asked once and
 * stays out of the system-log bar, while the same 403 without the flag still lands there; and a
 * cached quiet 403 is not asked again by each new mount until it is refetched or reset (found by its
 * key, not by a walk through the cache).
 */

// The interceptor translates the message; the translation store is not under test.
vi.mock("../components/translation/Translation", () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    t: (text: string) => text,
}));

const FORBIDDEN_PATH = "/entities/shop/order";

/** react-query logs every failed query; the refusals here are the point of the tests. */
const silentLogger = { log: () => undefined, warn: () => undefined, error: () => undefined };

/** An axios error as the adapter rejects it, for a request that named `quietStatuses`. */
function forbidden(quietStatuses?: number[]): AxiosError {
    const config = { headers: {}, quietStatuses } as unknown as InternalAxiosRequestConfig;
    return new AxiosError("Forbidden", AxiosError.ERR_BAD_REQUEST, config, undefined, {
        status: 403, statusText: "Forbidden", data: { message: "Permission denied" }, headers: {}, config,
    });
}

describe("quiet statuses", () => {
    it("reads the statuses a query names in its meta", () => {
        expect(quietStatusesOf({ quietStatuses: [403, "x", 404] })).toEqual([403, 404]);
        expect(quietStatusesOf({ headers: {} })).toBeUndefined();
        expect(quietStatusesOf(undefined)).toBeUndefined();
    });

    it("knows an answer its request declared quiet", () => {
        expect(isQuietError(forbidden([403]))).toBe(true);
        expect(isQuietError(forbidden([404]))).toBe(false);
        expect(isQuietError(forbidden())).toBe(false);
        expect(isQuietError(new Error("offline"))).toBe(false);
        expect(isQuietError(undefined)).toBe(false);
    });

    it("retries like react-query's default, but never a quiet answer", () => {
        expect(retryUnlessQuiet(0, forbidden([403]))).toBe(false);
        expect(retryUnlessQuiet(0, forbidden())).toBe(true);
        expect(retryUnlessQuiet(2, new Error("offline"))).toBe(true);
        expect(retryUnlessQuiet(3, new Error("offline"))).toBe(false);
    });

    it("knows a cached failure an observer declares quiet", () => {
        // Decided by the observer's statuses, whoever made the request.
        const failed = { status: "error" as const, error: forbidden() };
        expect(holdsQuietAnswer(failed, [403])).toBe(true);
        expect(holdsQuietAnswer({ ...failed, error: forbidden([403]) }, [403])).toBe(true);
        expect(holdsQuietAnswer(failed, [404])).toBe(false);
        expect(holdsQuietAnswer(failed, undefined)).toBe(false);
        expect(holdsQuietAnswer({ ...failed, error: new Error("offline") }, [403])).toBe(false);
        expect(holdsQuietAnswer({ status: "success", error: null }, [403])).toBe(false);
        expect(holdsQuietAnswer(undefined, [403])).toBe(false);
    });
});

describe("useConfiguration with QUIET_FORBIDDEN", () => {
    it("sends the quiet statuses along with the context header", async () => {
        const queryFn = vi.fn(async (context: QueryFunctionContext) => {
            void context;
            return {};
        });
        const client = new QueryClient({ defaultOptions: { queries: { queryFn } } });
        function Probe() {
            useConfiguration(FORBIDDEN_PATH, QUIET_FORBIDDEN);
            return null;
        }
        render(
            <QueryClientProvider client={client}>
                <Provider store={createStore()}>
                    <DataContextProvider contextName="root"><Probe /></DataContextProvider>
                </Provider>
            </QueryClientProvider>,
        );
        await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
        const meta = queryFn.mock.calls[0][0].meta;
        expect(meta?.quietStatuses).toEqual([403]);
        expect(Object.keys(meta?.headers as Record<string, unknown>)).toEqual(["HerpContextId"]);
    });
});

describe("a 403 through the app's query function", () => {
    const originalAdapter = Axios.defaults.adapter;
    let requests: Array<{ url: string; quietStatuses: unknown }>;
    let client: QueryClient;

    beforeEach(() => {
        requests = [];
        // Every structure read is refused; anything else (a reported translation key) is answered.
        const adapter: AxiosAdapter = async (config) => {
            const url = String(config.url);
            requests.push({ url, quietStatuses: (config as InternalAxiosRequestConfig & { quietStatuses?: unknown }).quietStatuses });
            if (url.endsWith(FORBIDDEN_PATH)) {
                throw new AxiosError("Forbidden", AxiosError.ERR_BAD_REQUEST, config, undefined, {
                    status: 403, statusText: "Forbidden", data: { message: "Permission denied" }, headers: {}, config,
                });
            }
            return { data: {}, status: 200, statusText: "OK", headers: {}, config };
        };
        Axios.defaults.adapter = adapter;
        client = new QueryClient({
            logger: silentLogger,
            defaultOptions: { queries: { queryFn: appQueryClient.getDefaultOptions().queries?.queryFn } },
        });
    });

    afterEach(async () => {
        cleanup();
        await client.cancelQueries();
        client.clear();
        Axios.defaults.adapter = originalAdapter;
    });

    function Probe({ quiet }: { quiet: boolean }) {
        const { status } = useConfiguration(FORBIDDEN_PATH, quiet ? QUIET_FORBIDDEN : undefined);
        const { messages } = useSystemLogMessagesState();
        return <div data-testid="probe">{`${status}|${messages.length}`}</div>;
    }

    function renderProbe(quiet: boolean) {
        return render(
            <QueryClientProvider client={client}>
                <Provider store={createStore()}>
                    <SystemLogMessagesProvider>
                        <SystemLogMessagesInterceptor />
                        <DataContextProvider contextName="root"><Probe quiet={quiet} /></DataContextProvider>
                    </SystemLogMessagesProvider>
                </Provider>
            </QueryClientProvider>,
        );
    }

    const structureReads = () => requests.filter((request) => request.url.endsWith(FORBIDDEN_PATH));

    it("asks once and leaves the bar alone when the query declares 403 quiet", async () => {
        renderProbe(true);
        await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe("error|0"));
        // Settled in error right away: no retry is pending, and none was made.
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(structureReads()).toEqual([{ url: expect.stringContaining(FORBIDDEN_PATH), quietStatuses: [403] }]);
        expect(screen.getByTestId("probe").textContent).toBe("error|0");
    });

    it("still reports the same 403 in the bar, and retries it, without the flag", async () => {
        renderProbe(false);
        await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe("loading|1"));
        expect(structureReads()[0].quietStatuses).toBeUndefined();
    });
});

describe("a cached quiet answer on mount", () => {
    const originalAdapter = Axios.defaults.adapter;
    const FAILING_PATH = "/entities/shop/broken";
    let requests: Array<{ url: string; quietStatuses: unknown }>;
    let client: QueryClient;

    beforeEach(() => {
        requests = [];
        // The structure read is refused, another one fails on the server.
        const adapter: AxiosAdapter = async (config) => {
            const url = String(config.url);
            requests.push({ url, quietStatuses: (config as InternalAxiosRequestConfig & { quietStatuses?: unknown }).quietStatuses });
            const status = url.endsWith(FORBIDDEN_PATH) ? 403 : url.endsWith(FAILING_PATH) ? 500 : 200;
            if (status !== 200) {
                throw new AxiosError("Refused", AxiosError.ERR_BAD_REQUEST, config, undefined, {
                    status, statusText: "Refused", data: { message: "Refused" }, headers: {}, config,
                });
            }
            return { data: {}, status, statusText: "OK", headers: {}, config };
        };
        Axios.defaults.adapter = adapter;
        // No waiting between retries, none at all where the query names no rule of its own.
        client = new QueryClient({
            logger: silentLogger,
            defaultOptions: { queries: { queryFn: appQueryClient.getDefaultOptions().queries?.queryFn, retry: false, retryDelay: 0 } },
        });
    });

    afterEach(async () => {
        cleanup();
        await client.cancelQueries();
        client.clear();
        Axios.defaults.adapter = originalAdapter;
    });

    function Probe({ path, quiet }: { path: string; quiet: boolean }) {
        const { status } = useConfiguration(path, quiet ? QUIET_FORBIDDEN : undefined);
        return <div data-testid="probe">{status}</div>;
    }

    /** Mounts a fresh widget on `path` and waits until its read has settled in error. */
    async function mountUntilError(path: string, quiet: boolean) {
        cleanup();
        render(
            <QueryClientProvider client={client}>
                <Provider store={createStore()}>
                    <DataContextProvider contextName="root"><Probe path={path} quiet={quiet} /></DataContextProvider>
                </Provider>
            </QueryClientProvider>,
        );
        await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe("error"));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    }

    const readsOf = (path: string) => requests.filter((request) => request.url.endsWith(path)).length;

    it("does not ask again for a quiet 403 every time a widget mounts", async () => {
        await mountUntilError(FORBIDDEN_PATH, true);
        await mountUntilError(FORBIDDEN_PATH, true);
        await mountUntilError(FORBIDDEN_PATH, true);

        expect(readsOf(FORBIDDEN_PATH)).toBe(1);
    });

    it("asks again when the cached 403 is refetched or reset, and then holds the new answer", async () => {
        await mountUntilError(FORBIDDEN_PATH, true);

        // On screen: an invalidation refetches right away.
        await act(async () => { await client.invalidateQueries([FORBIDDEN_PATH]); });
        expect(readsOf(FORBIDDEN_PATH)).toBe(2);
        await mountUntilError(FORBIDDEN_PATH, true);
        expect(readsOf(FORBIDDEN_PATH)).toBe(2);

        // Off screen: a mere invalidation keeps the answer (see holdsQuietAnswer) ...
        cleanup();
        await act(async () => { await client.invalidateQueries({ queryKey: [FORBIDDEN_PATH], refetchType: "none" }); });
        await mountUntilError(FORBIDDEN_PATH, true);
        expect(readsOf(FORBIDDEN_PATH)).toBe(2);

        // ... a reset drops it, so the next mount asks.
        cleanup();
        await act(async () => { await client.resetQueries([FORBIDDEN_PATH]); });
        await mountUntilError(FORBIDDEN_PATH, true);
        expect(readsOf(FORBIDDEN_PATH)).toBe(3);
        await mountUntilError(FORBIDDEN_PATH, true);
        expect(readsOf(FORBIDDEN_PATH)).toBe(3);
    });

    // useConfiguration runs on every render of every config-reading widget; getQueryState walks the
    // whole cache, so a cached answer is looked up by its key, and only by a caller with quiet statuses.
    it("finds the cached answer by its key, without a walk through the whole cache", async () => {
        const find = vi.spyOn(client.getQueryCache(), "find");

        await mountUntilError(FORBIDDEN_PATH, false);
        await mountUntilError(FORBIDDEN_PATH, true);
        await mountUntilError(FORBIDDEN_PATH, true);

        expect(find).not.toHaveBeenCalled();
        // Still held: the loud widget asked, the quiet ones took its 403.
        expect(readsOf(FORBIDDEN_PATH)).toBe(1);
        find.mockRestore();
    });

    it("asks again on mount after any other failure of a quiet query", async () => {
        // A 500 is no quiet answer: retried three times, and asked again by the next mount.
        await mountUntilError(FAILING_PATH, true);
        expect(readsOf(FAILING_PATH)).toBe(4);

        await mountUntilError(FAILING_PATH, true);
        expect(readsOf(FAILING_PATH)).toBe(8);
    });

    it("decides per widget: one that does not name 403 quiet asks again", async () => {
        await mountUntilError(FORBIDDEN_PATH, false);
        await mountUntilError(FORBIDDEN_PATH, false);
        expect(readsOf(FORBIDDEN_PATH)).toBe(2);

        // A quiet widget takes the 403 another one got as its own answer ...
        await mountUntilError(FORBIDDEN_PATH, true);
        expect(readsOf(FORBIDDEN_PATH)).toBe(2);

        // ... while the cached quiet answer does not keep a loud widget from asking (and reporting).
        await mountUntilError(FORBIDDEN_PATH, false);
        expect(readsOf(FORBIDDEN_PATH)).toBe(3);
    });
});
