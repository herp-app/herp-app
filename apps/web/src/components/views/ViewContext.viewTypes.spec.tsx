import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IView } from "herp-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore, useAtomValue } from "jotai";

/**
 * @file Tests what the view provider does different for each view type: the sort a kanban starts
 * with, the runtime settings, the block settings that fix sort and limit, and the references a
 * table lets the list request populate. A planner and a calendar load their records themselves:
 * the provider sends no list request for them and publishes the query they may send, without the
 * paging of a list.
 */

// Local-only providers and live updates: the server sync and sockets are not under test.
vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
vi.mock("../../utils/socket/useSystemEvents", () => ({ default: () => undefined }));

const { DataContextProvider } = await import("../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../systemLogMessages/SystemLogMessagesContext");
const { ViewProvider, viewSettingsAtom, viewSendableQueryAtom } = await import("./ViewContext");

const REQUEST_PATH = "content/shop/orders";
const VIEW_HID = "View.65f000000000000000000010";

const entity = {
    _hid: "Entity.65f000000000000000000002",
    bundle: "shop",
    name: "orders",
    fields: {
        position: { name: "orderPosition", fieldType: "number" },
        state: { name: "orderState", fieldType: "enumeration" },
        customer: { name: "orderCustomer", fieldType: "reference" },
        title: { name: "orderTitle", fieldType: "string" },
    },
};

function viewConfig(viewType: Record<string, unknown>, more: Partial<IView> = {}): IView {
    return {
        _hid: VIEW_HID,
        type: "view",
        bundle: "shop",
        name: "orders",
        label: "Orders",
        entity,
        viewType,
        ...more,
    } as unknown as IView;
}

function serve() {
    const requests: string[] = [];
    const queryFn = vi.fn(async ({ queryKey }: QueryFunctionContext) => {
        requests.push(queryKey.join("&"));
        return { data: [], length: 0 };
    });
    const client = new QueryClient({ defaultOptions: { queries: { queryFn, retry: false } } });
    return { client, requests };
}

function SettingsProbe() {
    return <>
        <span data-testid="settings">{JSON.stringify(useAtomValue(viewSettingsAtom))}</span>
        <span data-testid="sendable">{JSON.stringify(useAtomValue(viewSendableQueryAtom))}</span>
    </>;
}

function renderProvider(view: IView) {
    const { client, requests } = serve();
    render(
        <QueryClientProvider client={client}>
            <Provider store={createStore()}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <ViewProvider configuration={view} requestPath={REQUEST_PATH}>
                            <SettingsProbe />
                        </ViewProvider>
                    </DataContextProvider>
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>,
    );
    return requests;
}

const settings = () => screen.getByTestId("settings").textContent;

afterEach(() => {
    cleanup();
    localStorage.clear();
});

describe("ViewProvider by view type", () => {

    describe("kanban", () => {
        const kanban = viewConfig({ kanban: { columns: entity.fields.state, weight: entity.fields.position, cardDisplay: {} } });

        it("starts sorted by its weight field, under the key the entity has for it", async () => {
            const requests = renderProvider(kanban);
            await waitFor(() => expect(requests).toHaveLength(1));
            expect(requests[0]).toContain('sort={"position":-1}');
        });

        it("starts with the kanban settings", async () => {
            renderProvider(kanban);
            expect(settings()).toBe('{"type":"kanbanSettings","scrollColumnsSeparately":true}');
        });
    });

    describe("table", () => {
        const table = viewConfig({
            table: { columns: [{ field: entity.fields.title }, { field: entity.fields.customer }] },
        });

        it("starts with the table settings and without a sort", async () => {
            const requests = renderProvider(table);
            expect(settings()).toBe('{"type":"tableSettings"}');
            await waitFor(() => expect(requests).toHaveLength(1));
            expect(requests[0]).not.toContain("sort=");
        });

        it("lets the list request populate its reference columns", async () => {
            const requests = renderProvider(table);
            await waitFor(() => expect(requests).toHaveLength(1));
            expect(requests[0]).toContain('populate=customer');
        });

        it("asks for no populate without a reference column", async () => {
            const requests = renderProvider(viewConfig({ table: { columns: [{ field: entity.fields.title }] } }));
            await waitFor(() => expect(requests).toHaveLength(1));
            expect(requests[0]).not.toContain("populate=");
        });
    });

    describe("card list and list + detail", () => {
        it("start without runtime settings, sort and populate", async () => {
            for (const viewType of [{ cardList: { display: {}, columnsCount: 4 } }, { listDetail: { display: {} } }]) {
                const requests = renderProvider(viewConfig(viewType));
                expect(settings()).toBe("{}");
                await waitFor(() => expect(requests).toHaveLength(1));
                expect(requests[0]).not.toContain("sort=");
                expect(requests[0]).not.toContain("populate=");
                cleanup();
            }
        });
    });

    describe.each(["planner", "calendar"])("%s", (key) => {
        it("sends no list request and publishes the query without paging, with the sort of the view", async () => {
            localStorage.setItem("views", JSON.stringify({ [VIEW_HID]: { query: { limit: 99, skip: 50, q: "epson" } } }));
            const requests = renderProvider(viewConfig({ [key]: { settings: {} } }, { defaultSort: '{"createdAt":-1}', defaultFilter: '{"_hid":"","fields":{"title":{"$eq":"a"}}}' }));
            await waitFor(() => expect(JSON.parse(screen.getByTestId("sendable").textContent ?? "{}").query).toBeDefined());
            expect(JSON.parse(screen.getByTestId("sendable").textContent ?? "{}")).toEqual({
                query: { q: "epson", sort: { createdAt: -1 }, filter: { _hid: "", fields: { title: { $eq: "a" } } } },
                blocked: false,
                stalled: false,
            });
            await new Promise((resolve) => setTimeout(resolve, 50));
            expect(requests).toEqual([]);
            expect(settings()).toBe("{}");
        });
    });

    describe("block settings", () => {
        // What a user had chosen before: another limit and another sort.
        const rememberUserQuery = () => localStorage.setItem("views", JSON.stringify({
            [VIEW_HID]: { query: { limit: 99, sort: { title: 1 } } },
        }));

        it.each(["table", "kanban", "cardList", "listDetail"])("a %s view without pagination keeps the limit of the view", async (key) => {
            rememberUserQuery();
            const requests = renderProvider(viewConfig({ [key]: { columns: [], settings: { disablePagination: true } } }, { defaultLimit: 7 }));
            await waitFor(() => expect(requests).toHaveLength(1));
            expect(requests[0]).toContain('limit=7');
        });

        it.each(["table", "kanban", "cardList", "listDetail"])("a %s view without sorting keeps the sort of the view", async (key) => {
            rememberUserQuery();
            const requests = renderProvider(viewConfig({ [key]: { columns: [], settings: { disableSorting: true } } }, { defaultSort: '{"createdAt":-1}' }));
            await waitFor(() => expect(requests).toHaveLength(1));
            expect(requests[0]).toContain('sort={"createdAt":-1}');
        });

        it("a view with pagination and sorting takes what the user had chosen", async () => {
            rememberUserQuery();
            const requests = renderProvider(viewConfig({ cardList: { display: {}, columnsCount: 4 } }, { defaultLimit: 7, defaultSort: '{"createdAt":-1}' }));
            await waitFor(() => expect(requests).toHaveLength(1));
            expect(requests[0]).toContain('limit=99');
            expect(requests[0]).toContain('sort={"title":1}');
        });
    });

    it("a view without a view type starts with empty settings and loads its list", async () => {
        const requests = renderProvider(viewConfig({}));
        expect(settings()).toBe("{}");
        await waitFor(() => expect(requests).toHaveLength(1));
    });
});
