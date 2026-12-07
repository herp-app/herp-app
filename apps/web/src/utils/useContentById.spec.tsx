import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";
import type { QueryFunctionContext } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Axios, { AxiosError } from "axios";
import { Provider, createStore } from "jotai";
import { QUIET_FORBIDDEN } from "./quietStatuses";
import { queryClient as appQueryClient } from "./queryClient";
import useContentById from "./useContentById";
import { DataContextProvider } from "../app/dataContext/DataContext";

/**
 * @file Unit tests of `useContentById`. A caller's `meta` (quiet statuses) adds to the context
 * header instead of replacing it, and neither a missing record nor an answer the caller declared
 * quiet is asked for again. It also tests the path the hook asks: a config hid below its type's
 * `restPath`, a content hid below its content path, a field of one field type below the fields
 * path, and no request at all for a hid whose type names no endpoint. Such a query fails on its
 * own and at once.
 */

const RECORD_HID = "Content__shop__customer.65f000000000000000000001";
const RECORD_PATH = `/content/shop/customer/${RECORD_HID}`;
const HEX = "6ae8ca8a3824e59a3c731c5f";

/** react-query logs every failed query; the refusals and failures here are the point of the tests. */
const silentLogger = { log: () => undefined, warn: () => undefined, error: () => undefined };

function renderWithClient(client: QueryClient, node: ReactNode) {
    return render(
        <QueryClientProvider client={client}>
            <Provider store={createStore()}>
                <DataContextProvider contextName="root">{node}</DataContextProvider>
            </Provider>
        </QueryClientProvider>,
    );
}

/** A client that asks through the app's default query function (so through the axios adapter). */
function createAppClient(): QueryClient {
    return new QueryClient({
        logger: silentLogger,
        defaultOptions: { queries: { queryFn: appQueryClient.getDefaultOptions().queries?.queryFn } },
    });
}

describe("useContentById meta", () => {
    function captureMeta(options?: Parameters<typeof useContentById>[2]) {
        const queryFn = vi.fn(async (context: QueryFunctionContext) => {
            void context;
            return { _hid: RECORD_HID };
        });
        const client = new QueryClient({ defaultOptions: { queries: { queryFn } } });
        function Probe() {
            useContentById(RECORD_HID, undefined, options);
            return null;
        }
        renderWithClient(client, <Probe />);
        return queryFn;
    }

    afterEach(() => cleanup());

    it("sends the context header", async () => {
        const queryFn = captureMeta();
        await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
        const meta = queryFn.mock.calls[0][0].meta;
        expect(Object.keys(meta?.headers as Record<string, unknown>)).toEqual(["HerpContextId"]);
    });

    it("adds a caller's meta to the context header instead of replacing it", async () => {
        const queryFn = captureMeta({ meta: QUIET_FORBIDDEN.meta });
        await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
        const meta = queryFn.mock.calls[0][0].meta;
        expect(meta?.quietStatuses).toEqual([403]);
        expect(Object.keys(meta?.headers as Record<string, unknown>)).toEqual(["HerpContextId"]);
    });
});

describe("useContentById retries", () => {
    const originalAdapter = Axios.defaults.adapter;
    let requests: Array<{ url: string; quietStatuses: unknown }>;
    let status: number;
    let client: QueryClient;

    beforeEach(() => {
        requests = [];
        status = 403;
        const adapter: AxiosAdapter = async (config) => {
            const url = String(config.url);
            requests.push({ url, quietStatuses: (config as InternalAxiosRequestConfig & { quietStatuses?: unknown }).quietStatuses });
            throw new AxiosError("Refused", AxiosError.ERR_BAD_REQUEST, config, undefined, {
                status, statusText: "Refused", data: { message: "Refused" }, headers: {}, config,
            });
        };
        Axios.defaults.adapter = adapter;
        client = createAppClient();
    });

    afterEach(async () => {
        cleanup();
        await client.cancelQueries();
        client.clear();
        Axios.defaults.adapter = originalAdapter;
    });

    function Probe({ quiet }: { quiet: boolean }) {
        const { error } = useContentById(RECORD_HID, undefined, quiet ? { meta: QUIET_FORBIDDEN.meta } : undefined);
        return <div data-testid="probe">{String(error?.response?.status ?? "")}</div>;
    }

    const recordRequests = () => requests.filter((request) => request.url.endsWith(RECORD_PATH));

    it("asks a 403 the caller declared quiet once, with its quiet statuses", async () => {
        renderWithClient(client, <Probe quiet />);
        await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe("403"));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(recordRequests()).toEqual([{ url: expect.stringContaining(RECORD_PATH), quietStatuses: [403] }]);
    });

    it("asks a missing record once", async () => {
        status = 404;
        renderWithClient(client, <Probe quiet={false} />);
        await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe("404"));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(recordRequests()).toHaveLength(1);
    });
});

describe("useContentById paths", () => {
    const originalAdapter = Axios.defaults.adapter;
    let requested: string[];
    let client: QueryClient;

    beforeEach(() => {
        requested = [];
        const adapter: AxiosAdapter = async (config) => {
            requested.push(String(config.url).replace(/^.*?\/api(?=\/)/, ""));
            return { data: {}, status: 200, statusText: "OK", headers: {}, config };
        };
        Axios.defaults.adapter = adapter;
        client = createAppClient();
    });

    afterEach(async () => {
        cleanup();
        await client.cancelQueries();
        client.clear();
        Axios.defaults.adapter = originalAdapter;
    });

    function PathProbe({ hid }: { hid: string }) {
        const { status, error } = useContentById(hid, undefined, { retry: false });
        return <div data-testid="probe">{`${status}|${error instanceof Error ? error.message : ""}`}</div>;
    }

    /** The hook's own retry, as a caller without options gets it. */
    function OwnRetryProbe({ hid }: { hid: string }) {
        const { status, failureCount } = useContentById(hid);
        return <div data-testid="own-retry">{`${status}|${failureCount}`}</div>;
    }

    it.each([
        [`Entity.${HEX}`, `/entities/Entity.${HEX}`],
        [`FieldWidget.${HEX}`, `/fieldWidgets/FieldWidget.${HEX}`],
        [`FieldWidgetType.${HEX}`, `/fieldWidgets/types/FieldWidgetType.${HEX}`],
        [`LayoutEmbedded.${HEX}`, `/layouts/embedded/LayoutEmbedded.${HEX}`],
        [`Content__crm__customers.${HEX}`, `/content/crm/customers/Content__crm__customers.${HEX}`],
        // A field of one field type is served by the fields endpoint of its family.
        [`Field__dateOnly.${HEX}`, `/fields/Field__dateOnly.${HEX}`],
    ])("asks for %s at its endpoint", async (hid, path) => {
        renderWithClient(client, <PathProbe hid={hid} />);
        await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe("success|"));
        expect(requested).toEqual([path]);
    });

    it("fails at once for a hid without a path, with no retry to wait for", async () => {
        renderWithClient(client, <OwnRetryProbe hid={`Counter.${HEX}`} />);
        await waitFor(() => expect(screen.getByTestId("own-retry").textContent).toBe("error|1"));
        expect(requested).toEqual([]);
    });

    // A family without a by-id endpoint (`Version__crm__customers`) gets no path either.
    it.each([`User.${HEX}`, `Counter.${HEX}`, `Translation.${HEX}`, `Version__crm__customers.${HEX}`, `Content__crm.${HEX}`])("sends no request for %s", async (hid) => {
        renderWithClient(client, <PathProbe hid={hid} />);
        await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe("error|No path is given"));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(requested).toEqual([]);
    });
});
