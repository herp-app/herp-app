import type { InternalAxiosRequestConfig } from "axios";
import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IBundle, IListResponse } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { Provider, createStore } from "jotai";
import { DataContextProvider } from "../app/dataContext/DataContext";
import { BUNDLE_LIST_PATH, contentPathOf } from "./bundleDirectory";
import { quietStatusesOf } from "./quietStatuses";
import useBundleDirectory from "./useBundleDirectory";

/**
 * @file Unit tests of `useBundleDirectory`. It reads /bundles with a quiet 403. It is not ready
 * while the list loads, so a Bundle hid has no name yet and no path is built under the hid. It is
 * ready after the list or after a 403. `nameOf` hands the hid back after a 403 and for a hid the
 * list does not hold, `strictNameOf` never does. Another failure keeps it not ready. A list the
 * login prefetch cached is ready at the first render, and the callbacks stay the same between
 * renders.
 */

const ORDERMANAGEMENT_HID = "Bundle.6179165c20b32aa362bfba11";
const NEW_HID = "Bundle.6179165c20b32aa362bfba13";
const INQUIRY = { bundle: ORDERMANAGEMENT_HID, name: "inquiry" };

const BUNDLES: IListResponse<IBundle> = {
    data: [
        { _hid: ORDERMANAGEMENT_HID, type: "bundle", name: "ordermanagement", label: "Order management" },
        { _hid: "Bundle.6179165c20b32aa362bfba12", type: "bundle", name: "crm", label: "CRM" },
    ],
    length: 2,
};

/** react-query logs every failed query. The refusals here are on purpose. */
const silentLogger = { log: () => undefined, warn: () => undefined, error: () => undefined };

/**
 * An axios error as the adapter rejects it, with the given status. Like the app's query function,
 * the request carries the quiet statuses the query names in its meta.
 */
function refused(status: number, context: QueryFunctionContext): AxiosError {
    const config: InternalAxiosRequestConfig & { quietStatuses?: number[] } = {
        headers: new AxiosHeaders(),
        quietStatuses: quietStatusesOf(context.meta),
    };
    return new AxiosError("Refused", AxiosError.ERR_BAD_REQUEST, config, undefined, {
        status, statusText: "Refused", data: { message: "Refused" }, headers: {}, config,
    });
}

type QueryFn = (context: QueryFunctionContext) => Promise<unknown>;

/** A client whose every query runs `queryFn`, with no wait between retries. */
function createClient(queryFn: QueryFn): QueryClient {
    return new QueryClient({ logger: silentLogger, defaultOptions: { queries: { queryFn, retryDelay: 0 } } });
}

function renderDirectory(client: QueryClient) {
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>
            <Provider store={createStore()}>
                <DataContextProvider contextName="root">{children}</DataContextProvider>
            </Provider>
        </QueryClientProvider>
    );
    return renderHook(() => useBundleDirectory(), { wrapper });
}

afterEach(() => {
    cleanup();
});

describe("useBundleDirectory", () => {
    it("asks /bundles once and names 403 quiet", async () => {
        const queryFn = vi.fn<QueryFn>(async () => BUNDLES);
        const { result } = renderDirectory(createClient(queryFn));

        await waitFor(() => expect(result.current.ready).toBe(true));
        expect(queryFn).toHaveBeenCalledTimes(1);
        const context = queryFn.mock.calls[0][0];
        expect(context.queryKey).toEqual([BUNDLE_LIST_PATH]);
        expect(context.meta?.quietStatuses).toEqual([403]);
    });

    it("is not ready while the list loads, and builds no path under the hid", () => {
        const { result } = renderDirectory(createClient(() => new Promise<unknown>(() => undefined)));

        expect(result.current.ready).toBe(false);
        expect(result.current.nameOf(ORDERMANAGEMENT_HID)).toBeUndefined();
        expect(result.current.strictNameOf(ORDERMANAGEMENT_HID)).toBeUndefined();
        expect(contentPathOf(INQUIRY, result.current.nameOf)).toBe("");
        // A name needs no list.
        expect(result.current.nameOf("crm")).toBe("crm");
    });

    it("gives the name of a Bundle hid once the list is there", async () => {
        const { result } = renderDirectory(createClient(async () => BUNDLES));

        await waitFor(() => expect(result.current.ready).toBe(true));
        expect(result.current.nameOf(ORDERMANAGEMENT_HID)).toBe("ordermanagement");
        expect(result.current.strictNameOf(ORDERMANAGEMENT_HID)).toBe("ordermanagement");
        expect(contentPathOf(INQUIRY, result.current.nameOf)).toBe("content/ordermanagement/inquiry");
    });

    it("hands a hid the list does not hold back only through nameOf", async () => {
        const { result } = renderDirectory(createClient(async () => BUNDLES));

        await waitFor(() => expect(result.current.ready).toBe(true));
        expect(result.current.nameOf(NEW_HID)).toBe(NEW_HID);
        expect(result.current.strictNameOf(NEW_HID)).toBeUndefined();
        // Any other hid is never a bundle.
        expect(result.current.nameOf("Entity.6179165c20b32aa362bfba11")).toBeUndefined();
    });

    it("is ready after a 403, and nameOf falls back to the hid", async () => {
        const queryFn = vi.fn<QueryFn>(async (context) => { throw refused(403, context); });
        const { result } = renderDirectory(createClient(queryFn));

        await waitFor(() => expect(result.current.ready).toBe(true));
        expect(result.current.nameOf(ORDERMANAGEMENT_HID)).toBe(ORDERMANAGEMENT_HID);
        expect(result.current.strictNameOf(ORDERMANAGEMENT_HID)).toBeUndefined();
        expect(contentPathOf(INQUIRY, result.current.nameOf)).toBe(`content/${ORDERMANAGEMENT_HID}/inquiry`);
        // The 403 is not asked again.
        expect(queryFn).toHaveBeenCalledTimes(1);
    });

    it("stays not ready after another failure", async () => {
        const queryFn = vi.fn<QueryFn>(async (context) => { throw refused(500, context); });
        const { result } = renderDirectory(createClient(queryFn));

        // Asked once and retried three times.
        await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(4));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
        expect(result.current.ready).toBe(false);
        expect(result.current.nameOf(ORDERMANAGEMENT_HID)).toBeUndefined();
    });

    it("is ready at the first render with the list the prefetch cached", () => {
        const queryFn = vi.fn<QueryFn>(async () => BUNDLES);
        const client = createClient(queryFn);
        client.setQueryData([BUNDLE_LIST_PATH], BUNDLES);

        const { result } = renderDirectory(client);

        expect(result.current.ready).toBe(true);
        expect(result.current.nameOf(ORDERMANAGEMENT_HID)).toBe("ordermanagement");
        expect(queryFn).not.toHaveBeenCalled();
    });

    it("keeps its callbacks between renders and takes new ones with a new list", async () => {
        const client = createClient(async () => BUNDLES);
        client.setQueryData([BUNDLE_LIST_PATH], BUNDLES);
        const { result, rerender } = renderDirectory(client);
        const first = result.current;

        rerender();
        expect(result.current).toBe(first);
        expect(result.current.nameOf).toBe(first.nameOf);
        expect(result.current.strictNameOf).toBe(first.strictNameOf);

        // A bundle event refetches the list (liveRefresh), here written into the cache directly.
        act(() => {
            client.setQueryData([BUNDLE_LIST_PATH], {
                data: [...BUNDLES.data, { _hid: NEW_HID, type: "bundle", name: "manufacturing", label: "Manufacturing" }],
                length: 3,
            });
        });
        await waitFor(() => expect(result.current.strictNameOf(NEW_HID)).toBe("manufacturing"));
        expect(result.current.nameOf).not.toBe(first.nameOf);
    });
});
