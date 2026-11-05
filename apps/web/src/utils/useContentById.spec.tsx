import type { AxiosAdapter } from "axios";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Axios from "axios";
import { Provider, createStore } from "jotai";
import { DataContextProvider } from "../app/dataContext/DataContext";
import { queryClient as appQueryClient } from "./queryClient";
import useContentById from "./useContentById";

/**
 * @file Unit tests of the path `useContentById` asks: a config hid below its type's `restPath`, a
 * content hid below its content path, and no request at all for a hid whose type names no endpoint
 * or is a family member, whose query fails on its own and at once.
 */

const HEX = "6ae8ca8a3824e59a3c731c5f";

/** react-query logs every failed query; the failures here are the point of the tests. */
const silentLogger = { log: () => undefined, warn: () => undefined, error: () => undefined };

function Probe({ hid }: { hid: string }) {
    const { status, error } = useContentById(hid, undefined, { retry: false });
    return <div data-testid="probe">{`${status}|${error instanceof Error ? error.message : ""}`}</div>;
}

/** The hook's own retry, as a caller without options gets it. */
function OwnRetryProbe({ hid }: { hid: string }) {
    const { status, failureCount } = useContentById(hid);
    return <div data-testid="own-retry">{`${status}|${failureCount}`}</div>;
}

describe("useContentById", () => {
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

    function renderProbe(hid: string) {
        render(
            <QueryClientProvider client={client}>
                <Provider store={createStore()}>
                    <DataContextProvider contextName="root"><Probe hid={hid} /></DataContextProvider>
                </Provider>
            </QueryClientProvider>,
        );
    }

    it.each([
        [`Entity.${HEX}`, `/entities/Entity.${HEX}`],
        [`FieldWidget.${HEX}`, `/fieldWidgets/FieldWidget.${HEX}`],
        [`FieldWidgetType.${HEX}`, `/fieldWidgets/types/FieldWidgetType.${HEX}`],
        [`LayoutEmbedded.${HEX}`, `/layouts/embedded/LayoutEmbedded.${HEX}`],
        [`Content__crm__customers.${HEX}`, `/content/crm/customers/Content__crm__customers.${HEX}`],
    ])("asks for %s at its endpoint", async (hid, path) => {
        renderProbe(hid);
        await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe("success|"));
        expect(requested).toEqual([path]);
    });

    it("fails at once for a hid without a path, with no retry to wait for", async () => {
        render(
            <QueryClientProvider client={client}>
                <Provider store={createStore()}>
                    <DataContextProvider contextName="root"><OwnRetryProbe hid={`Counter.${HEX}`} /></DataContextProvider>
                </Provider>
            </QueryClientProvider>,
        );
        await waitFor(() => expect(screen.getByTestId("own-retry").textContent).toBe("error|1"));
        expect(requested).toEqual([]);
    });

    it.each([`User.${HEX}`, `Counter.${HEX}`, `Translation.${HEX}`, `Field__string.${HEX}`, `Content__crm.${HEX}`])("sends no request for %s", async (hid) => {
        renderProbe(hid);
        await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe("error|No path is given"));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(requested).toEqual([]);
    });
});
