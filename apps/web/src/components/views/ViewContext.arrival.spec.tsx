import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IEventLog, ISchema, IValues, IView } from "herp-types";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";

/**
 * @file Tests that an open view loads its list again when a record of its entity is created or
 * deleted somewhere else (another tab, the API Gateway, a workflow). The view waits a random time
 * between 1 and 3 seconds, and a burst of events loads only once. A list + detail view also loads
 * again on an update, and so does a view with a fixed filter, because an update can move a record
 * into it. Other views do not. A delete of a row the view shows loads at once through
 * the row listener, and only once. A view that waits for a context value sends nothing, also when
 * it loses the value after its first load. A create in such a wait is not lost: the view loads
 * again when the value comes back.
 * The last block tests more rules. A list + detail view loads twice on an update of a row it
 * shows. A create during the first wait gives no second load. A stalled view forgets its rows. A
 * view without a path and an event of another bundle load nothing. A view type that loads its
 * records itself gets no list load from the provider.
 * The socket is a fake, but the real useSystemEvents matches the source and the action. The wait
 * bounds come from useEntityArrival, the provider does not export them.
 */

// The fake socket: every "log" listener of the /events namespace gets the events the test emits.
const socket = vi.hoisted(() => new Set<{ type: string; namespace?: string; callback: (message: IEventLog) => void }>());

vi.mock("../../utils/socket/useSocketListener", async () => {
    const { useEffect } = await import("react");
    return {
        useSocketListener: (callback: (message: IEventLog) => void, type: string, namespace?: string) => {
            useEffect(() => {
                const listener = { type, namespace, callback };
                socket.add(listener);
                return () => { socket.delete(listener); };
            });
        },
    };
});
vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
vi.mock("../translation/Translation", async () => {
    const { translateText } = await import("herp-expressions");
    return {
        default: ({ children, replace }: { children: string; replace?: Record<string, unknown> }) => <>{translateText(children, replace ?? {})}</>,
        t: (text: string, replace?: Record<string, unknown>) => translateText(text, replace ?? {}),
        useT: () => (text: string, replace?: Record<string, unknown>) => translateText(text, replace ?? {}),
        getTranslations: () => ({}),
        reportMissingTranslationKey: () => undefined,
    };
});

const { DataContextProvider, useDataContextClear, useDataContextSet } = await import("../../app/dataContext/DataContext");
const { CONTEXT_WAIT_GRACE_MS } = await import("../../app/dataContext/useContextRequestGate");
const { SystemLogMessagesProvider } = await import("../systemLogMessages/SystemLogMessagesContext");
const { ViewProvider } = await import("./ViewContext");
const { arrivalRefetchDelay, ARRIVAL_REFETCH_MIN_MS, ARRIVAL_REFETCH_MAX_MS } = await import("./useEntityArrival");
const { VIEW_TYPE_BEHAVIORS } = await import("./viewTypeBehaviors");
const { default: View } = await import("./View");

// The bounds the user agreed to. They are kept here too, so a wrong export does not move the tests with it.
const MIN_MS = 1000;
const MAX_MS = 3000;

const REQUEST_PATH = "content/shop/orders";
const pill = (key: string, path: string): string => `{{context(${key}:${path};defaultValue:Could not resolve ${key}:${path} )}}`;
const hidOf = (n: number, entity = "orders") => `Content__shop__${entity}.65f0000000000000000000${n.toString(16).padStart(2, "0")}`;
const USER = "Content__system__users.65f000000000000000000001";
const OPEN_FILTER = JSON.stringify({ _hid: "", fields: { open: { $eq: true } } });
const EMPTY_FILTER = JSON.stringify({ _hid: "", fields: {} });
const USER_FILTER = JSON.stringify({ _hid: "", fields: { createdBy: { $eq: pill("currentUser", "/currentUser") } } });

function viewConfig(hid: string, kind: "table" | "listDetail", defaultFilter?: string): IView {
    return {
        _hid: hid,
        type: "view",
        bundle: "shop",
        name: "orders",
        label: "Orders",
        entity: { _hid: "Entity.65f000000000000000000002", bundle: "shop", name: "orders", fields: {} },
        viewType: kind === "listDetail"
            ? { listDetail: { _hid: "" }, table: { _hid: "", columns: [] } }
            : { table: { _hid: "", columns: [] } },
        ...(defaultFilter ? { defaultFilter } : {}),
    } as unknown as IView;
}

/** A query client that records every request. The list holds the records with the given hids. */
function serve(rows: string[] = []) {
    const requests: string[] = [];
    const queryFn = vi.fn(async ({ queryKey }: QueryFunctionContext) => {
        requests.push(queryKey.join("&"));
        return { data: rows.map((_hid) => ({ _hid })), length: rows.length };
    });
    const client = new QueryClient({ defaultOptions: { queries: { queryFn, retry: false } } });
    return { client, requests };
}

/** Publishes the current user like the app does, or clears it when `hid` is empty. */
function CurrentUser({ hid }: { hid?: string }) {
    const [setContext] = useDataContextSet("currentUser");
    const clear = useDataContextClear("currentUser");
    useEffect(() => {
        if (hid) setContext({ _hid: hid, currentUser: hid } as IValues, {} as ISchema);
        else clear();
    }, [hid, setContext, clear]);
    return null;
}

/** Renders the view. With `user` the root data context publishes a current user, and
 *  `setUser` changes or clears it later. An empty `requestPath` renders the view without a path. */
function renderView(client: QueryClient, view: IView, user?: string, placementFilter?: string, requestPath = REQUEST_PATH) {
    const store = createStore();
    const publishesUser = user !== undefined;
    const tree = (userHid?: string) => (
        <QueryClientProvider client={client}>
            <Provider store={store}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        {publishesUser && <CurrentUser hid={userHid} />}
                        <ViewProvider configuration={view} {...(requestPath ? { requestPath } : {})} {...(placementFilter ? { baseFilter: placementFilter } : {})}>
                            <View view={view} disableActions={true} />
                        </ViewProvider>
                    </DataContextProvider>
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>
    );
    const result = render(tree(user));
    const setUser = (userHid?: string) => act(() => { result.rerender(tree(userHid)); });
    return { ...result, setUser };
}

function contentEvent(action: "create" | "update" | "delete", hid: string, entity = "orders"): IEventLog {
    return {
        source: ["content", "shop", entity, hid],
        action,
        name: `content:${action}`,
        payload: { content: hid },
    } as unknown as IEventLog;
}

function emit(...events: IEventLog[]) {
    act(() => {
        events.forEach((event) => socket.forEach((listener) => {
            if (listener.type === "log" && listener.namespace === "/events") listener.callback(event);
        }));
    });
}

const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

/** Moves the fake clock on and lets react-query run its fetch. */
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

/** Waits until the first load is done and its rows are in the view. */
async function firstLoad(requests: string[]) {
    await waitFor(() => expect(requests).toHaveLength(1));
    await settle();
}

/** The first load runs on the real clock. Only the wait for an arrival runs on the fake one. */
const useFakeClock = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

beforeEach(() => socket.clear());
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("arrivalRefetchDelay", () => {
    it("is between 1 and 3 seconds and comes from the random source", () => {
        expect(ARRIVAL_REFETCH_MIN_MS).toBe(MIN_MS);
        expect(ARRIVAL_REFETCH_MAX_MS).toBe(MAX_MS);
        expect(arrivalRefetchDelay(() => 0)).toBe(1000);
        expect(arrivalRefetchDelay(() => 0.5)).toBe(2000);
        expect(arrivalRefetchDelay(() => 0.9999999)).toBeLessThanOrEqual(3000);
        expect(arrivalRefetchDelay(() => 0.9999999)).toBeGreaterThan(2990);
        for (let i = 0; i < 200; i++) {
            const delay = arrivalRefetchDelay();
            expect(Number.isInteger(delay)).toBe(true);
            expect(delay).toBeGreaterThanOrEqual(1000);
            expect(delay).toBeLessThanOrEqual(3000);
        }
    });
});

describe("ViewProvider arrival refetch", () => {
    it("a table view loads its list again once after a record of its entity is created", async () => {
        const { client, requests } = serve();
        renderView(client, viewConfig("View.65f000000000000000000030", "table"));
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("create", hidOf(1)));
        await advance(MAX_MS);
        expect(requests).toHaveLength(2);
        expect(requests[1]).toBe(requests[0]);
    });

    it("sends nothing before 1 second", async () => {
        const { client, requests } = serve();
        renderView(client, viewConfig("View.65f000000000000000000031", "table"));
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("create", hidOf(1)));
        await advance(MIN_MS - 1);
        expect(requests).toHaveLength(1);
        await advance(MAX_MS - MIN_MS + 1);
        expect(requests).toHaveLength(2);
    });

    it.each(["table", "listDetail"] as const)("a %s view waits as long as the random source says", async (kind) => {
        const { client, requests } = serve();
        renderView(client, viewConfig(`View.65f00000000000000000004${kind === "table" ? "0" : "1"}`, kind));
        await firstLoad(requests);

        // 0.99 of the span: 2980 ms.
        vi.spyOn(Math, "random").mockReturnValue(0.99);
        useFakeClock();
        emit(contentEvent("create", hidOf(1)));
        await advance(2979);
        expect(requests).toHaveLength(1);
        await advance(1);
        expect(requests).toHaveLength(2);
    });

    it("a burst of 20 creates loads the list again exactly once", async () => {
        const { client, requests } = serve();
        renderView(client, viewConfig("View.65f000000000000000000032", "table"));
        await firstLoad(requests);

        useFakeClock();
        emit(...Array.from({ length: 20 }, (_, i) => contentEvent("create", hidOf(i + 1))));
        await advance(MAX_MS);
        await advance(MAX_MS);
        expect(requests).toHaveLength(2);

        // A create after the refetch loads again.
        emit(contentEvent("create", hidOf(21)));
        await advance(MAX_MS);
        expect(requests).toHaveLength(3);
    });

    it.each(["table", "listDetail"] as const)("a %s view that waits for a context value sends nothing on a create", async (kind) => {
        const { client, requests } = serve();
        renderView(client, viewConfig(`View.65f00000000000000000003${kind === "table" ? "3" : "4"}`, kind, USER_FILTER));
        await settle(100);
        expect(requests).toEqual([]);

        useFakeClock();
        emit(contentEvent("create", hidOf(1)));
        await advance(MAX_MS);
        expect(requests).toEqual([]);
    });

    it.each(["table", "listDetail"] as const)("a %s view that lost its context value sends nothing on a create", async (kind) => {
        const { client, requests } = serve([hidOf(9)]);
        const { setUser } = renderView(client, viewConfig(`View.65f00000000000000000005${kind === "table" ? "0" : "1"}`, kind, USER_FILTER), USER);
        await firstLoad(requests);
        expect(requests[0]).toContain(USER);

        // The user goes away, and the wait stalls: the view shows no rows now.
        useFakeClock();
        setUser(undefined);
        await advance(CONTEXT_WAIT_GRACE_MS);

        emit(contentEvent("create", hidOf(1)));
        await advance(MAX_MS);
        expect(requests).toHaveLength(1);
    });

    it("a view that loses its context value before the wait is over sends nothing", async () => {
        const { client, requests } = serve([hidOf(9)]);
        const { setUser } = renderView(client, viewConfig("View.65f000000000000000000052", "table", USER_FILTER), USER);
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("create", hidOf(1)));
        await advance(MIN_MS - 1);
        setUser(undefined);
        await advance(MAX_MS);
        expect(requests).toHaveLength(1);
    });

    it("a create during a short wait for a context value is not lost", async () => {
        const { client, requests } = serve([hidOf(9)]);
        const { setUser } = renderView(client, viewConfig("View.65f000000000000000000053", "table", USER_FILTER), USER);
        await firstLoad(requests);

        // The value is back long before the view loads again.
        useFakeClock();
        setUser(undefined);
        emit(contentEvent("create", hidOf(1)));
        await advance(200);
        setUser(USER);
        await advance(MAX_MS);
        expect(requests).toHaveLength(2);
        expect(requests[1]).toBe(requests[0]);
    });

    it("a create during a long wait for a context value loads when the value comes back", async () => {
        const { client, requests } = serve([hidOf(9)]);
        const { setUser } = renderView(client, viewConfig("View.65f000000000000000000054", "table", USER_FILTER), USER);
        await firstLoad(requests);

        // React Query's clock moves too, so it sees the list as old when the value comes back.
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        setUser(undefined);
        await advance(CONTEXT_WAIT_GRACE_MS);
        emit(contentEvent("create", hidOf(1)));
        await advance(MAX_MS);
        expect(requests).toHaveLength(1);

        setUser(USER);
        await advance(0);
        expect(requests).toHaveLength(2);
        expect(requests[1]).toBe(requests[0]);
    });

    it("a create of another entity does not load the list again", async () => {
        const { client, requests } = serve();
        renderView(client, viewConfig("View.65f000000000000000000035", "table"));
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("create", hidOf(1, "customers"), "customers"));
        await advance(MAX_MS);
        expect(requests).toHaveLength(1);
    });

    it("a table view does not load again on an update of a record it does not show", async () => {
        const { client, requests } = serve([hidOf(2)]);
        renderView(client, viewConfig("View.65f000000000000000000036", "table"));
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("update", hidOf(1)));
        await advance(MAX_MS);
        expect(requests).toHaveLength(1);
    });

    it("a table view loads again at once on an update of a record it shows", async () => {
        const { client, requests } = serve([hidOf(2)]);
        renderView(client, viewConfig("View.65f000000000000000000037", "table"));
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("update", hidOf(2)));
        await advance(0);
        expect(requests).toHaveLength(2);
    });

    it("a table view with a fixed filter loads again after an update of a record it does not show", async () => {
        // The update can move the record into the filter: a ticket that is checked in now.
        const { client, requests } = serve([hidOf(2)]);
        renderView(client, viewConfig("View.65f000000000000000000050", "table", OPEN_FILTER));
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("update", hidOf(1)));
        await advance(MIN_MS - 1);
        expect(requests).toHaveLength(1);
        await advance(MAX_MS - MIN_MS + 1);
        expect(requests).toHaveLength(2);
        expect(requests[1]).toBe(requests[0]);
    });

    it("a table view whose placement has a fixed filter loads again after such an update, too", async () => {
        const { client, requests } = serve([hidOf(2)]);
        renderView(client, viewConfig("View.65f000000000000000000051", "table"), undefined, OPEN_FILTER);
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("update", hidOf(1)));
        await advance(MAX_MS);
        expect(requests).toHaveLength(2);
    });

    it("a burst of updates loads a view with a fixed filter again exactly once", async () => {
        const { client, requests } = serve([hidOf(2)]);
        renderView(client, viewConfig("View.65f000000000000000000052", "table", OPEN_FILTER));
        await firstLoad(requests);

        useFakeClock();
        emit(...Array.from({ length: 20 }, (_, index) => contentEvent("update", hidOf(10 + index))));
        await advance(MAX_MS);
        expect(requests).toHaveLength(2);
    });

    it("a table view with a fixed filter loads once, at once, on an update of a record it shows", async () => {
        const { client, requests } = serve([hidOf(2)]);
        renderView(client, viewConfig("View.65f000000000000000000053", "table", OPEN_FILTER));
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("update", hidOf(2)));
        await advance(0);
        expect(requests).toHaveLength(2);
        await advance(MAX_MS);
        expect(requests).toHaveLength(2);
    });

    it("a filter without a condition is no fixed filter", async () => {
        const { client, requests } = serve([hidOf(2)]);
        renderView(client, viewConfig("View.65f000000000000000000054", "table", EMPTY_FILTER), undefined, "not json");
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("update", hidOf(1)));
        await advance(MAX_MS);
        expect(requests).toHaveLength(1);
    });

    it("a list + detail view still loads again on an update of a record it does not show", async () => {
        const { client, requests } = serve();
        renderView(client, viewConfig("View.65f000000000000000000038", "listDetail"));
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("update", hidOf(1)));
        await advance(MIN_MS - 1);
        expect(requests).toHaveLength(1);
        await advance(MAX_MS - MIN_MS + 1);
        expect(requests).toHaveLength(2);
    });

    it.each(["table", "listDetail"] as const)("a %s view loads again once after a record it does not show is deleted", async (kind) => {
        const { client, requests } = serve([hidOf(2)]);
        renderView(client, viewConfig(`View.65f00000000000000000006${kind === "table" ? "0" : "1"}`, kind));
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("delete", hidOf(1)));
        await advance(MIN_MS - 1);
        expect(requests).toHaveLength(1);
        await advance(MAX_MS - MIN_MS + 1);
        expect(requests).toHaveLength(2);
        expect(requests[1]).toBe(requests[0]);
    });

    it.each(["table", "listDetail"] as const)("a %s view loads again at once when a record it shows is deleted, and only once", async (kind) => {
        const { client, requests } = serve([hidOf(2)]);
        renderView(client, viewConfig(`View.65f00000000000000000006${kind === "table" ? "2" : "3"}`, kind));
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("delete", hidOf(2)));
        await advance(0);
        expect(requests).toHaveLength(2);
        await advance(MAX_MS);
        await advance(MAX_MS);
        expect(requests).toHaveLength(2);
    });

    it("a burst of creates and deletes loads the list again exactly once", async () => {
        const { client, requests } = serve([hidOf(2)]);
        renderView(client, viewConfig("View.65f000000000000000000064", "table"));
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("delete", hidOf(1)), contentEvent("create", hidOf(3)), contentEvent("delete", hidOf(4)));
        await advance(MAX_MS);
        await advance(MAX_MS);
        expect(requests).toHaveLength(2);
    });

    it("a delete of another entity does not load the list again", async () => {
        const { client, requests } = serve();
        renderView(client, viewConfig("View.65f000000000000000000065", "table"));
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("delete", hidOf(1, "customers"), "customers"));
        await advance(MAX_MS);
        expect(requests).toHaveLength(1);
    });

    it("a view that waits for a context value sends nothing on a delete", async () => {
        const { client, requests } = serve();
        renderView(client, viewConfig("View.65f000000000000000000066", "table", USER_FILTER));
        await settle(100);
        expect(requests).toEqual([]);

        useFakeClock();
        emit(contentEvent("delete", hidOf(1)));
        await advance(MAX_MS);
        expect(requests).toEqual([]);
    });

    it("an unmounted view loads nothing", async () => {
        const { client, requests } = serve();
        const { unmount } = renderView(client, viewConfig("View.65f000000000000000000039", "table"));
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("create", hidOf(1)));
        unmount();
        await advance(MAX_MS);
        expect(requests).toHaveLength(1);
    });
});

describe("ViewProvider arrival refetch, more rules", () => {
    it("a list + detail view loads again at once and again after the wait on an update of a record it shows", async () => {
        const { client, requests } = serve([hidOf(2)]);
        renderView(client, viewConfig("View.65f000000000000000000070", "listDetail"));
        await firstLoad(requests);

        useFakeClock();
        emit(contentEvent("update", hidOf(2)));
        await advance(0);
        expect(requests).toHaveLength(2);
        await advance(MAX_MS);
        expect(requests).toHaveLength(3);
    });

    it("a create during the first wait for a context value gives only the first load", async () => {
        const { client, requests } = serve();
        // An empty user hid publishes no current user yet.
        const { setUser } = renderView(client, viewConfig("View.65f000000000000000000071", "table", USER_FILTER), "");
        await settle(100);
        expect(requests).toEqual([]);

        useFakeClock();
        emit(contentEvent("create", hidOf(1)));
        await advance(200);
        setUser(USER);
        await advance(0);
        expect(requests).toHaveLength(1);
        await advance(MAX_MS);
        expect(requests).toHaveLength(1);
    });

    it("a view that lost its context value does not load again when a row it showed changes", async () => {
        const { client, requests } = serve([hidOf(9)]);
        const { setUser } = renderView(client, viewConfig("View.65f000000000000000000072", "table", USER_FILTER), USER);
        await firstLoad(requests);

        // The wait stalls, so the view shows no rows now.
        useFakeClock();
        setUser(undefined);
        await advance(CONTEXT_WAIT_GRACE_MS);
        emit(contentEvent("update", hidOf(9)), contentEvent("delete", hidOf(9)));
        await advance(MAX_MS);
        expect(requests).toHaveLength(1);
    });

    it("a view without a request path loads nothing on a content event", async () => {
        const { client, requests } = serve();
        renderView(client, viewConfig("View.65f000000000000000000073", "table"), undefined, undefined, "");
        await settle(100);
        expect(requests).toEqual([]);

        // Such a view listens to an empty bundle. This event fits it anyway.
        useFakeClock();
        emit({ ...contentEvent("create", hidOf(1)), source: ["content", "", "", hidOf(1)] } as IEventLog);
        await advance(MAX_MS);
        expect(requests).toEqual([]);
    });

    it("a create of the same entity in another bundle does not load the list again", async () => {
        const { client, requests } = serve();
        renderView(client, viewConfig("View.65f000000000000000000074", "table"));
        await firstLoad(requests);

        useFakeClock();
        emit({ ...contentEvent("create", hidOf(1)), source: ["content", "otherShop", "orders", hidOf(1)] } as IEventLog);
        await advance(MAX_MS);
        expect(requests).toHaveLength(1);
    });

    it("a view type that loads its records itself gets no list load from the provider on a content event", async () => {
        // The table entry stands in for a planner or a calendar. They listen to their records themselves.
        const tableBehavior = VIEW_TYPE_BEHAVIORS.table;
        VIEW_TYPE_BEHAVIORS.table = { ...tableBehavior, ownLoading: true };
        try {
            const { client, requests } = serve([hidOf(2)]);
            renderView(client, viewConfig("View.65f000000000000000000075", "table", OPEN_FILTER));
            await settle(100);
            expect(requests).toEqual([]);

            useFakeClock();
            emit(contentEvent("create", hidOf(1)), contentEvent("update", hidOf(3)), contentEvent("delete", hidOf(4)));
            await advance(MAX_MS);
            expect(requests).toEqual([]);
        } finally {
            VIEW_TYPE_BEHAVIORS.table = tableBehavior;
        }
    });
});
