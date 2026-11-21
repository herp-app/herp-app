import type { IFilter, IView } from "herp-types";
import type { FakeSocketListener } from "../../../../test/util/contentPathServer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import {
    INQUIRY_ENTITY, INQUIRY_PATH, ORDERMANAGEMENT_HID, servePaths,
} from "../../../../test/util/contentPathServer";

/**
 * @file Tests that the filter bar of a view asks for the scoped filter schema next to the view's
 * request path, which carries the bundle NAME. The view config carries the bundle as a hid, so the
 * bar must not build the path from it. A base filter that pins the source record of a values field
 * switches the bar to the record's own filter schema. A host may hand the path later (it waits for
 * the bundle name), and the bar follows it. A view with static rows has no path and asks for
 * nothing.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());

vi.mock("../../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});
vi.mock("../../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
// The form and the menu of the bar do not matter here.
vi.mock("../../filter/FilterWidget", () => ({ default: () => null }));
vi.mock("./SavedFiltersMenu", () => ({ default: () => null }));

const { DataContextProvider } = await import("../../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../../systemLogMessages/SystemLogMessagesContext");
const { ViewProvider } = await import("../ViewContext");
const { default: ViewFilter } = await import("./ViewFilter");

const PRODUCT = "Content__ordermanagement__products.6179165c20b32aa362bfba61";

/** A variant view: its values field reads its schema from the product the base filter pins. */
const VIEW: IView = {
    _hid: "View.6179165c20b32aa362bfba62",
    type: "view",
    bundle: ORDERMANAGEMENT_HID,
    name: "inquiries",
    label: "Inquiries",
    entity: {
        ...INQUIRY_ENTITY,
        fields: {
            attributes: { _hid: "Field__dynamicDocumentValues.6179165c20b32aa362bfba63", name: "attributes", fieldType: "dynamicDocumentValues", schemaSource: { referenceField: "product" } },
        },
    },
    viewType: { table: { _hid: "", columns: [] } },
} as unknown as IView;
const PINNED = JSON.stringify({ _hid: "", fields: { product: { $eq: PRODUCT } } } as unknown as IFilter);

/**
 * Renders the bar in a view that the host gives `requestPath`, or static rows without it.
 * `setRequestPath` hands the view another path later.
 */
function renderBar(requestPath?: string) {
    const server = servePaths((path) => {
        if (path.includes("/filter-schema")) return { _hid: "", fields: {} };
        if (path.startsWith("/content/")) return { data: [], length: 0 };
        return undefined;
    });
    const store = createStore();
    const tree = (path?: string) => (
        <QueryClientProvider client={server.client}>
            <Provider store={store}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <ViewProvider
                            configuration={VIEW}
                            requestPath={path}
                            data={path === undefined ? { data: [], length: 0 } : undefined}
                            baseFilter={PINNED}
                        >
                            <ViewFilter filterSchema={{ _hid: "", fields: {} }} />
                        </ViewProvider>
                    </DataContextProvider>
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>
    );
    const result = render(tree(requestPath));
    const setRequestPath = (path: string) => act(() => { result.rerender(tree(path)); });
    return { ...server, setRequestPath };
}

const filterRequests = (requests: ReadonlyArray<string>) => requests.filter((request) => request.includes("/filter-schema"));
const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

beforeEach(() => {
    socket.clear();
    localStorage.clear();
});
afterEach(() => cleanup());

describe("ViewFilter", () => {
    it("asks for the scoped filter schema next to the view's request path", async () => {
        const { requests } = renderBar(INQUIRY_PATH.slice(1));
        await waitFor(() => expect(filterRequests(requests)).toHaveLength(1));
        expect(filterRequests(requests)).toEqual([`${INQUIRY_PATH}/filter-schema?source=${PRODUCT}`]);
    });

    it("follows a request path the host hands later", async () => {
        // A host that waits for the bundle name renders the view with an empty path first.
        const { requests, setRequestPath } = renderBar("");
        await settle(100);
        expect(filterRequests(requests)).toEqual([]);

        setRequestPath(INQUIRY_PATH.slice(1));
        await waitFor(() => expect(filterRequests(requests)).toEqual([`${INQUIRY_PATH}/filter-schema?source=${PRODUCT}`]));
    });

    it("asks for nothing in a view with static rows", async () => {
        const { requests } = renderBar();
        await settle(100);
        expect(filterRequests(requests)).toEqual([]);
    });
});
