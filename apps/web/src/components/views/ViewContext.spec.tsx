import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IQuery, ISchema, IValues, IView, IViewState } from "herp-types";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore, useAtomValue, useSetAtom } from "jotai";

/**
 * @file Unit tests of the view's fail-closed context wait: no request while a filter expression has
 * no value, exactly one with the real value once it is published, a neutral hint when the value
 * never comes — with one log entry only when no data context publishes its key at all, for a
 * placeholder pill and for an `error:` pill alike (also for the next pill behind the same hint) —
 * an explicitly empty fallback dropping its condition, and no delay for a view whose filter has no
 * expressions.
 * The second block tests the filter merge. The view's own filter, the filter of its placement and
 * the live filter of the user go into one request, and empty values are dropped. It also tests
 * what the provider publishes for the filter bar, for "select all matching" and for the rows.
 * The third block tests a view type that loads its records itself (`ownLoading`, like planner and
 * calendar). The provider sends no list request, takes no cached list rows and never looks like
 * loading, but it still resolves the filters and publishes them.
 * The last block tests the sendable query the provider publishes for such a view type. It holds the
 * resolved filter (also the filter of the placement), the search text, the sort and the populate of
 * the view type, but never the paging of the list. It says when the filter waits and when the wait
 * stalled, and never holds a placeholder. A calendar with one source reads it and resolves only the
 * filter of its source, so a stall writes one log entry. A list view does not get it.
 */

// Local-only providers and live updates: the server sync and sockets are not under test.
vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
vi.mock("../../utils/socket/useSystemEvents", () => ({ default: () => undefined }));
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
const { SystemLogMessagesProvider, useSystemLogMessagesState } = await import("../systemLogMessages/SystemLogMessagesContext");
const { CONTEXT_WAIT_GRACE_MS } = await import("../../app/dataContext/useContextRequestGate");
const { ViewProvider, setViewQueryAtom, viewContextWaitAtom, viewDataAtom, viewDataFetchingAtom, viewEffectiveQueryAtom, viewResolvedBaseFilterAtom, viewSendableQueryAtom } = await import("./ViewContext");
const { VIEW_TYPE_BEHAVIORS } = await import("./viewTypeBehaviors");
const { default: View } = await import("./View");
const { default: useMergedViewFilter } = await import("./useMergedViewFilter");
const { mergeFilters } = await import("../filter/mergeFilters");
const { andBranch } = await import("./viewQueryHelpers");

const USER_HID = "Content__system__users.65f000000000000000000001";
const REQUEST_PATH = "content/shop/orders";
const pill = (key: string, path: string): string => `{{context(${key}:${path};defaultValue:Could not resolve ${key}:${path} )}}`;

function viewConfig(hid: string, defaultFilter?: string): IView {
    return {
        _hid: hid,
        type: "view",
        bundle: "shop",
        name: "orders",
        label: "Orders",
        entity: { _hid: "Entity.65f000000000000000000002", bundle: "shop", name: "orders", fields: {} },
        viewType: { table: { _hid: "", columns: [] } },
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

/** Publishes `currentUser` like CurrentUserContextPublisher once a hid is given; clears it again
 *  when the hid goes away. */
function CurrentUser({ hid }: { hid?: string }) {
    const [setContext] = useDataContextSet("currentUser");
    const clear = useDataContextClear("currentUser");
    useEffect(() => {
        if (hid) setContext({ _hid: hid, currentUser: hid } as IValues, {} as ISchema);
        else clear();
    }, [hid, setContext, clear]);
    return null;
}

/** Publishes `formValues` like a form with the given field values. */
function FormValues({ values }: { values: IValues }) {
    const [setContext] = useDataContextSet("formValues");
    useEffect(() => {
        setContext(values, {} as ISchema);
    }, [values, setContext]);
    return null;
}

function FetchingProbe() {
    return <span data-testid="fetching">{String(useAtomValue(viewDataFetchingAtom))}</span>;
}

function LogProbe() {
    const { messages } = useSystemLogMessagesState();
    return <span data-testid="log">{JSON.stringify(messages.map(({ message, readableOnUi, variant }) => ({ message, readableOnUi, variant })))}</span>;
}

function renderView(client: QueryClient, view: IView, userHid?: string, formValues?: IValues) {
    const tree = (hid?: string, form: IValues | undefined = formValues) => (
        <QueryClientProvider client={client}>
            <Provider store={store}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <CurrentUser hid={hid} />
                        {form && <FormValues values={form} />}
                        <ViewProvider configuration={view} requestPath={REQUEST_PATH}>
                            <FetchingProbe />
                            <View view={view} disableActions={true} />
                        </ViewProvider>
                        <LogProbe />
                    </DataContextProvider>
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>
    );
    const store = createStore();
    const rendered = render(tree(userHid));
    return { ...rendered, publish: (hid?: string, form?: IValues) => rendered.rerender(tree(hid, form ?? formValues)) };
}

const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

describe("ViewProvider context wait", () => {
    it("sends no request while currentUser is unpublished, then exactly one with the real hid", async () => {
        const { client, requests } = serve();
        const view = viewConfig("View.65f000000000000000000010", JSON.stringify({ _hid: "", fields: { createdBy: { $eq: pill("currentUser", "/currentUser") } } }));
        const { publish } = renderView(client, view);

        await settle();
        expect(requests).toEqual([]);
        // The wait looks like loading, not like an empty list.
        expect(screen.getByTestId("fetching").textContent).toBe("true");

        publish(USER_HID);
        await waitFor(() => expect(requests).toHaveLength(1));
        await settle(100);
        expect(requests).toHaveLength(1);
        expect(requests[0]).toContain(`"createdBy":{"$eq":"${USER_HID}"}`);
        expect(requests[0]).not.toContain("Could not resolve");
        expect(screen.getByTestId("fetching").textContent).toBe("false");
    });

    it("keeps its last query while the value is briefly gone — never sends the placeholder", async () => {
        const { client, requests } = serve();
        const view = viewConfig("View.65f000000000000000000011", JSON.stringify({ _hid: "", fields: { createdBy: { $eq: pill("currentUser", "/currentUser") } } }));
        const { publish } = renderView(client, view, USER_HID);
        await waitFor(() => expect(requests).toHaveLength(1));

        publish(undefined);
        await settle();
        publish(USER_HID);
        await settle();
        expect(requests.every((request) => !request.includes("Could not resolve"))).toBe(true);
        expect(screen.queryByText(/The filter of this list/)).toBeNull();
    });

    it("never sends a filter whose key nobody publishes: a hint after the grace period and one log entry", async () => {
        const { client, requests } = serve();
        const view = viewConfig("View.65f000000000000000000012", JSON.stringify({ _hid: "", fields: { product: { $in: [pill("contentId", "/contentId")] } } }));
        renderView(client, view, USER_HID);

        await settle();
        expect(screen.queryByText(/The filter of this list/)).toBeNull();

        await waitFor(
            () => expect(screen.getByText("The filter of this list uses contentId:/contentId, which has no value here.")).toBeDefined(),
            { timeout: CONTEXT_WAIT_GRACE_MS + 1500 },
        );
        expect(requests).toEqual([]);
        // No endless skeleton: the hint stands in for the list.
        expect(screen.getByTestId("fetching").textContent).toBe("false");

        const log = JSON.parse(screen.getByTestId("log").textContent ?? "[]") as Array<{ message: string; readableOnUi: boolean; variant: string }>;
        expect(log).toHaveLength(1);
        expect(log[0].readableOnUi).toBe(false);
        expect(log[0].variant).toBe("warning");
        expect(log[0].message).toContain("View View.65f000000000000000000012");
        expect(log[0].message).toContain("contentId:/contentId");
    });

    it("waits without a log entry when the key is published but has no value here", async () => {
        const { client, requests } = serve();
        const view = viewConfig("View.65f000000000000000000015", JSON.stringify({ _hid: "", fields: { product: { $eq: pill("formValues", "/product") } } }));
        renderView(client, view, USER_HID, { _hid: "" });

        await waitFor(
            () => expect(screen.getByText("The filter of this list uses formValues:/product, which has no value here.")).toBeDefined(),
            { timeout: CONTEXT_WAIT_GRACE_MS + 1500 },
        );
        await settle();
        expect(requests).toEqual([]);
        expect(screen.getByTestId("log").textContent).toBe("[]");
    });

    it("drops the condition of an explicitly empty fallback and loads at once", async () => {
        const { client, requests } = serve();
        const view = viewConfig("View.65f000000000000000000016", JSON.stringify({ _hid: "", fields: { product: { $eq: "{{context(formValues:/product;defaultValue:)}}" } } }));
        renderView(client, view, USER_HID, { _hid: "" });

        await waitFor(() => expect(requests).toHaveLength(1), { timeout: 200 });
        expect(requests[0]).not.toContain("product");
        expect(screen.queryByText(/The filter of this list/)).toBeNull();
    });

    it("settles for an `error:` pill without a message: no request, no endless skeleton", async () => {
        const { client, requests } = serve();
        const view = viewConfig("View.65f000000000000000000014", JSON.stringify({ _hid: "", fields: { product: { $eq: "{{context(formValues:/product;error:)}}" } } }));
        renderView(client, view, USER_HID, { _hid: "" });

        // The resolver reports it as an error all the same (callers test `error` for truthiness).
        await waitFor(
            () => expect(screen.getByText("A context value this expression needs is missing.")).toBeDefined(),
            { timeout: CONTEXT_WAIT_GRACE_MS + 1500 },
        );
        await settle();
        expect(requests).toEqual([]);
        expect(screen.getByTestId("fetching").textContent).toBe("false");
        // A published key without a value behind the author's own hint: an expected state.
        expect(screen.getByTestId("log").textContent).toBe("[]");
    });

    it("logs an `error:` pill whose key nobody publishes once, next to the author's hint", async () => {
        const { client, requests } = serve();
        const view = viewConfig("View.65f000000000000000000017", JSON.stringify({ _hid: "", fields: { product: { $eq: "{{context(formValues:/product;error:Pick a product first)}}" } } }));
        renderView(client, view, USER_HID);

        await waitFor(
            () => expect(screen.getByText("Pick a product first")).toBeDefined(),
            { timeout: CONTEXT_WAIT_GRACE_MS + 1500 },
        );
        await settle();
        expect(requests).toEqual([]);

        const log = JSON.parse(screen.getByTestId("log").textContent ?? "[]") as Array<{ message: string; readableOnUi: boolean; variant: string }>;
        expect(log).toHaveLength(1);
        expect(log[0].readableOnUi).toBe(false);
        expect(log[0].variant).toBe("warning");
        expect(log[0].message).toContain("View View.65f000000000000000000017");
        expect(log[0].message).toContain("formValues:/product");
        expect(log[0].message).not.toContain("no data context here to resolve");
    });

    it("logs a next `error:` pill behind the same hint once its key turns out unpublished", async () => {
        const { client, requests } = serve();
        const hint = "Pick a product and an order first";
        const view = viewConfig("View.65f000000000000000000018", JSON.stringify({ _hid: "", fields: {
            product: { $eq: `{{context(formValues:/product;error:${hint})}}` },
            // Not contentValues: in a form that key is served by formValues (the contentValues alias).
            order: { $eq: `{{context(documentValues:/order;error:${hint})}}` },
        } }));
        const { publish } = renderView(client, view, USER_HID, { _hid: "" });

        await waitFor(() => expect(screen.getByText(hint)).toBeDefined(), { timeout: CONTEXT_WAIT_GRACE_MS + 1500 });
        await settle();
        // formValues is published, only empty: an expected state.
        expect(screen.getByTestId("log").textContent).toBe("[]");

        // The product is picked: now the order pill fires, with the same hint, on a key nobody publishes.
        publish(USER_HID, { _hid: "", product: "Content__shop__products.65f000000000000000000003" } as IValues);
        await settle(100);
        expect(requests).toEqual([]);
        expect(screen.getByText(hint)).toBeDefined();
        const log = JSON.parse(screen.getByTestId("log").textContent ?? "[]") as Array<{ message: string }>;
        expect(log).toHaveLength(1);
        expect(log[0].message).toContain("documentValues:/order");
        expect(log[0].message).not.toContain("formValues");
    });

    it("loads a view without context expressions at once", async () => {
        const { client, requests } = serve();
        renderView(client, viewConfig("View.65f000000000000000000013"));

        await waitFor(() => expect(requests).toHaveLength(1), { timeout: 200 });
        expect(requests[0].startsWith(`/${REQUEST_PATH}`)).toBe(true);
        expect(screen.queryByText(/The filter of this list/)).toBeNull();
    });
});

const OPEN_FILTER = JSON.stringify({ _hid: "", fields: { open: { $eq: true } } });
const USER_FILTER = JSON.stringify({ _hid: "", fields: { createdBy: { $eq: pill("currentUser", "/currentUser") } } });
const ROW_HID = "Content__shop__orders.65f000000000000000000009";

/** Shows what the provider publishes for the filter bar, "select all matching", the rows and the hint.
 *  Its button changes the live filter like the filter bar does. */
function MergeProbe() {
    const effective = useAtomValue(viewEffectiveQueryAtom);
    const base = useAtomValue(viewResolvedBaseFilterAtom);
    const data = useAtomValue(viewDataAtom);
    const wait = useAtomValue(viewContextWaitAtom);
    const setQuery = useSetAtom(setViewQueryAtom);
    return <>
        <span data-testid="effective">{effective === undefined ? "undefined" : JSON.stringify(effective)}</span>
        <span data-testid="base">{base === undefined ? "undefined" : JSON.stringify(base)}</span>
        <span data-testid="rows">{(data?.data ?? []).map((row) => row._hid).join(",")}</span>
        <span data-testid="wait">{wait === undefined ? "none" : JSON.stringify(wait)}</span>
        <button data-testid="filterDone" onClick={() => setQuery({ filter: { _hid: "", fields: { state: { $eq: "done" } } } })} />
    </>;
}

type MergeOptions = {
    view: IView;
    userHid?: string;
    formValues?: IValues;
    placementFilter?: string;
    query?: Partial<IQuery>;
    /** Static rows, like a host that hands the data itself. */
    rows?: IViewState["data"];
    /** Leave it out for the usual path. An empty text renders the view without a request path. */
    requestPath?: string;
    /** False renders the view without any data context around it. */
    dataContext?: boolean;
};

/** Renders the provider with probes. `publish` changes the current user and the form values later. */
function renderMerge(client: QueryClient, options: MergeOptions) {
    const { view, placementFilter, query, rows, requestPath = REQUEST_PATH, dataContext = true } = options;
    const store = createStore();
    const tree = (userHid: string | undefined, formValues: IValues | undefined) => {
        const provider = (
            <ViewProvider
                configuration={view}
                {...(requestPath ? { requestPath } : {})}
                {...(placementFilter ? { baseFilter: placementFilter } : {})}
                {...(query ? { query } : {})}
                {...(rows ? { data: rows } : {})}
            >
                <FetchingProbe />
                <MergeProbe />
            </ViewProvider>
        );
        return (
            <QueryClientProvider client={client}>
                <Provider store={store}>
                    <SystemLogMessagesProvider>
                        {dataContext
                            ? <DataContextProvider contextName="root">
                                <CurrentUser hid={userHid} />
                                {formValues && <FormValues values={formValues} />}
                                {provider}
                            </DataContextProvider>
                            : provider}
                        <LogProbe />
                    </SystemLogMessagesProvider>
                </Provider>
            </QueryClientProvider>
        );
    };
    const rendered = render(tree(options.userHid, options.formValues));
    return {
        ...rendered,
        publish: (userHid?: string, formValues: IValues | undefined = options.formValues) => rendered.rerender(tree(userHid, formValues)),
    };
}

const probe = (id: string) => screen.getByTestId(id).textContent ?? "";

describe("ViewProvider filter merge", () => {
    it("sends the filter of its placement together with its own filter", async () => {
        const { client, requests } = serve();
        renderMerge(client, { view: viewConfig("View.65f000000000000000000020", OPEN_FILTER), placementFilter: USER_FILTER, userHid: USER_HID });

        await waitFor(() => expect(requests).toHaveLength(1));
        expect(requests[0]).toContain('"open":{"$eq":true}');
        expect(requests[0]).toContain(`"createdBy":{"$eq":"${USER_HID}"}`);
    });

    it("resolves a context value in the live filter of the user and waits for it", async () => {
        const { client, requests } = serve();
        const { publish } = renderMerge(client, {
            view: viewConfig("View.65f000000000000000000021"),
            query: { filter: JSON.parse(USER_FILTER) as IQuery["filter"] },
        });

        await settle();
        expect(requests).toEqual([]);

        publish(USER_HID);
        await waitFor(() => expect(requests).toHaveLength(1));
        expect(requests[0]).toContain(`"createdBy":{"$eq":"${USER_HID}"}`);
        expect(requests[0]).not.toContain("context(");
    });

    it("drops empty values of a live filter without expressions", async () => {
        const { client, requests } = serve();
        renderMerge(client, {
            view: viewConfig("View.65f000000000000000000022"),
            query: { filter: { _hid: "", fields: { state: { $in: ["open", ""] }, title: { $eq: "" } } } },
        });

        await waitFor(() => expect(requests).toHaveLength(1));
        expect(requests[0]).toContain('"state":{"$in":["open"]}');
        expect(requests[0]).not.toContain("title");
    });

    it("drops the condition of an empty fallback in the live filter", async () => {
        const { client, requests } = serve();
        renderMerge(client, {
            view: viewConfig("View.65f000000000000000000023"),
            userHid: USER_HID,
            formValues: { _hid: "" },
            query: { filter: { _hid: "", fields: {
                product: { $eq: "{{context(formValues:/product;defaultValue:)}}" },
                state: { $eq: "open" },
            } } },
        });

        await waitFor(() => expect(requests).toHaveLength(1));
        expect(requests[0]).toContain('"state":{"$eq":"open"}');
        expect(requests[0]).not.toContain("product");
    });

    it("loads a view with a plain live filter at once, also without a data context", async () => {
        const { client, requests } = serve();
        renderMerge(client, {
            view: viewConfig("View.65f000000000000000000024"),
            query: { filter: { _hid: "", fields: { state: { $eq: "open" } } } },
            dataContext: false,
        });

        await waitFor(() => expect(requests).toHaveLength(1), { timeout: 200 });
        expect(requests[0]).toContain('"state":{"$eq":"open"}');
    });

    it("sends nothing when no data context is in reach for its filter", async () => {
        const { client, requests } = serve();
        renderMerge(client, { view: viewConfig("View.65f000000000000000000025", OPEN_FILTER), dataContext: false });

        await waitFor(() => expect(probe("log")).toContain("no data context here"), { timeout: CONTEXT_WAIT_GRACE_MS + 1500 });
        expect(requests).toEqual([]);
    });

    it("never waits and sends nothing when it shows static rows without a request path", async () => {
        const { client, requests } = serve();
        renderMerge(client, {
            view: viewConfig("View.65f000000000000000000026", JSON.stringify({ _hid: "", fields: { product: { $eq: pill("contentId", "/contentId") } } })),
            rows: { data: [{ _hid: ROW_HID }], length: 1 },
            requestPath: "",
            userHid: USER_HID,
        });

        await settle(CONTEXT_WAIT_GRACE_MS + 300);
        expect(requests).toEqual([]);
        expect(probe("rows")).toBe(ROW_HID);
        expect(probe("wait")).toBe("none");
        expect(probe("log")).toBe("[]");
    });

    it("publishes the resolved base filter for the filter bar and keeps it while a value is briefly gone", async () => {
        const { client, requests } = serve();
        const { publish } = renderMerge(client, { view: viewConfig("View.65f000000000000000000027", USER_FILTER), userHid: USER_HID });
        await waitFor(() => expect(requests).toHaveLength(1));
        expect(probe("base")).toContain(`"createdBy":{"$eq":"${USER_HID}"}`);

        publish(undefined);
        await settle();
        expect(probe("base")).toContain(`"createdBy":{"$eq":"${USER_HID}"}`);
        expect(probe("base")).not.toContain("Could not resolve");
    });

    it("publishes the query it sends and keeps it without a skeleton while a value is briefly gone", async () => {
        const { client, requests } = serve();
        const { publish } = renderMerge(client, { view: viewConfig("View.65f000000000000000000028", USER_FILTER) });
        await settle();
        // Nothing is sendable yet. The published query stays empty and does not go away.
        expect(probe("effective")).toBe("{}");

        publish(USER_HID);
        await waitFor(() => expect(requests).toHaveLength(1));
        await settle();
        expect(probe("effective")).toContain(`"createdBy":{"$eq":"${USER_HID}"}`);

        publish(undefined);
        await settle();
        expect(probe("effective")).toContain(`"createdBy":{"$eq":"${USER_HID}"}`);
        expect(probe("effective")).not.toContain("Could not resolve");
        expect(probe("fetching")).toBe("false");
    });

    it("shows no rows once the wait for a lost value stalls", async () => {
        const { client, requests } = serve([ROW_HID]);
        const { publish } = renderMerge(client, { view: viewConfig("View.65f000000000000000000029", USER_FILTER), userHid: USER_HID });
        await waitFor(() => expect(probe("rows")).toBe(ROW_HID));

        publish(undefined);
        await settle();
        expect(probe("rows")).toBe(ROW_HID);
        await waitFor(() => expect(probe("rows")).toBe(""), { timeout: CONTEXT_WAIT_GRACE_MS + 1500 });
        expect(requests).toHaveLength(1);
    });

    it("shows no cached rows of its path while it waits for its first value", async () => {
        const { client, requests } = serve();
        // Another list of the same path, loaded without any query.
        client.setQueryData([`/${REQUEST_PATH}`], { data: [{ _hid: ROW_HID }], length: 1 });
        renderMerge(client, { view: viewConfig("View.65f00000000000000000002a", USER_FILTER) });

        await settle();
        expect(requests).toEqual([]);
        expect(probe("rows")).toBe("");
    });

    it("looks like loading again when it waits for another value after a stall", async () => {
        const { client, requests } = serve();
        const view = viewConfig("View.65f00000000000000000002b", JSON.stringify({ _hid: "", fields: {
            product: { $eq: pill("formValues", "/product") },
            order: { $eq: pill("formValues", "/order") },
        } }));
        const { publish } = renderMerge(client, { view, userHid: USER_HID, formValues: { _hid: "" } });
        expect(probe("fetching")).toBe("true");
        await waitFor(() => expect(probe("wait")).not.toBe("none"), { timeout: CONTEXT_WAIT_GRACE_MS + 1500 });
        expect(probe("fetching")).toBe("false");

        // The product is picked. Now the view waits for the order only, a new short wait.
        publish(USER_HID, { _hid: "", product: "Content__shop__products.65f000000000000000000003" } as IValues);
        await settle();
        expect(probe("wait")).toBe("none");
        expect(probe("fetching")).toBe("true");
        await waitFor(() => expect(probe("wait")).toContain("formValues:/order"), { timeout: CONTEXT_WAIT_GRACE_MS + 1500 });
        expect(probe("fetching")).toBe("false");
        expect(requests).toEqual([]);
    });
});

describe("ViewProvider for a view type that loads its records itself", () => {
    // The table entry stands in for a planner or a calendar.
    const tableBehavior = VIEW_TYPE_BEHAVIORS.table;
    beforeEach(() => { VIEW_TYPE_BEHAVIORS.table = { ...tableBehavior, ownLoading: true }; });
    afterEach(() => { VIEW_TYPE_BEHAVIORS.table = tableBehavior; });

    it("sends no list request and does not look like loading", async () => {
        const { client, requests } = serve([ROW_HID]);
        renderMerge(client, { view: viewConfig("View.65f000000000000000000030", OPEN_FILTER), userHid: USER_HID });

        await waitFor(() => expect(probe("effective")).toContain('"open":{"$eq":true}'));
        await settle(100);
        expect(requests).toEqual([]);
        expect(probe("fetching")).toBe("false");
        expect(probe("rows")).toBe("");
    });

    it("takes no cached rows of its list path", async () => {
        const { client, requests } = serve();
        // Another list of the same path and query, loaded before.
        client.setQueryData([`/${REQUEST_PATH}`, "limit=50"], { data: [{ _hid: ROW_HID }], length: 1 });
        renderMerge(client, { view: viewConfig("View.65f000000000000000000034"), userHid: USER_HID });

        await waitFor(() => expect(probe("effective")).toContain('"limit":50'));
        await settle();
        expect(probe("rows")).toBe("");
        expect(requests).toEqual([]);
    });

    it("still resolves the filter of the view, of its placement and of the user and publishes them", async () => {
        const { client, requests } = serve();
        renderMerge(client, {
            view: viewConfig("View.65f000000000000000000031", USER_FILTER),
            placementFilter: OPEN_FILTER,
            query: { filter: { _hid: "", fields: { state: { $in: ["open", ""] } } } },
            userHid: USER_HID,
        });

        await waitFor(() => expect(probe("base")).toContain(`"createdBy":{"$eq":"${USER_HID}"}`));
        expect(probe("base")).toContain('"open":{"$eq":true}');
        expect(probe("effective")).toContain(`"createdBy":{"$eq":"${USER_HID}"}`);
        expect(probe("effective")).toContain('"open":{"$eq":true}');
        expect(probe("effective")).toContain('"state":{"$in":["open"]}');
        expect(requests).toEqual([]);
    });

    it("does not look like loading while it waits for its first value, and shows the hint once the wait stalls", async () => {
        const { client, requests } = serve();
        renderMerge(client, { view: viewConfig("View.65f000000000000000000032", USER_FILTER) });

        expect(probe("fetching")).toBe("false");
        await waitFor(() => expect(probe("wait")).toContain("currentUser:/currentUser"), { timeout: CONTEXT_WAIT_GRACE_MS + 1500 });
        expect(probe("fetching")).toBe("false");
        expect(requests).toEqual([]);
    });

    it("does not look like loading after the user changes the filter", async () => {
        const { client, requests } = serve();
        renderMerge(client, { view: viewConfig("View.65f000000000000000000033"), userHid: USER_HID });
        await settle();

        act(() => { fireEvent.click(screen.getByTestId("filterDone")); });
        await waitFor(() => expect(probe("effective")).toContain('"state":{"$eq":"done"}'));
        await settle(100);
        expect(probe("fetching")).toBe("false");
        expect(requests).toEqual([]);
    });
});

/** Shows the sendable query the provider publishes and keeps every value it had. Its button
 *  changes the live filter and the search text like the filter bar does. */
function SendableProbe({ seen }: { seen: string[] }) {
    const sendable = JSON.stringify(useAtomValue(viewSendableQueryAtom));
    const effective = useAtomValue(viewEffectiveQueryAtom);
    const setQuery = useSetAtom(setViewQueryAtom);
    seen.push(sendable);
    return <>
        <span data-testid="sendable">{sendable}</span>
        <span data-testid="effective">{JSON.stringify(effective)}</span>
        <button data-testid="searchDone" onClick={() => setQuery({ filter: { _hid: "", fields: { state: { $eq: "done" } } }, q: "late" })} />
    </>;
}

type SendableScene = { userHid?: string; requestPath?: string; placementFilter?: string };

/** Renders the provider with the sendable probe and an optional child, like the component of a view
 *  type. `update` changes the current user and the request path later. */
function renderSendable(client: QueryClient, view: IView, scene: SendableScene, query?: Partial<IQuery>, child?: ReactNode) {
    const store = createStore();
    const seen: string[] = [];
    const tree = ({ userHid, requestPath, placementFilter }: SendableScene) => (
        <QueryClientProvider client={client}>
            <Provider store={store}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <CurrentUser hid={userHid} />
                        <ViewProvider
                            configuration={view}
                            {...(requestPath ? { requestPath } : {})}
                            {...(placementFilter ? { baseFilter: placementFilter } : {})}
                            {...(query ? { query } : {})}
                        >
                            <FetchingProbe />
                            <SendableProbe seen={seen} />
                            {child}
                        </ViewProvider>
                    </DataContextProvider>
                    <LogProbe />
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>
    );
    let current = scene;
    const rendered = render(tree(current));
    return {
        seen,
        update: (next: Partial<SendableScene>) => {
            current = { ...current, ...next };
            rendered.rerender(tree(current));
        },
    };
}

type SendableValue = { query?: IQuery; blocked: boolean; stalled: boolean };
const sendable = (): SendableValue => JSON.parse(probe("sendable")) as SendableValue;
const userFilterOf = (hid: string) => ({ _hid: "", fields: { createdBy: { $eq: hid } } });
const SOURCE_FILTER = JSON.stringify({ _hid: "", fields: { kind: { $eq: "visit" } } });

/** A calendar with one source, wired as the docs of useMergedViewFilter say. It reads the query of
 *  its main entity from the provider and resolves only the filter of its source. */
function OneSourceCalendar() {
    const main = useAtomValue(viewSendableQueryAtom);
    const source = useMergedViewFilter({ viewFilter: SOURCE_FILTER, requestPath: REQUEST_PATH, diagnostic: "Calendar cal" });
    const waiting = main.blocked || !main.query || source.gate.blocked || !source.ready;
    const filter = mergeFilters(main.query?.filter, andBranch(source.sendableFilter));
    return <span data-testid="calendar">{waiting ? "waiting" : JSON.stringify(filter)}</span>;
}

/** Keeps every new value of the sendable query, so a test sees when the provider publishes again. */
function SendableChanges({ changes }: { changes: unknown[] }) {
    const value = useAtomValue(viewSendableQueryAtom);
    useEffect(() => { changes.push(value); }, [value, changes]);
    return null;
}

describe("ViewProvider publishes the sendable query for a view type that loads its records itself", () => {
    // The table entry stands in for a planner or a calendar.
    const tableBehavior = VIEW_TYPE_BEHAVIORS.table;
    beforeEach(() => { VIEW_TYPE_BEHAVIORS.table = { ...tableBehavior, ownLoading: true }; });
    afterEach(() => { VIEW_TYPE_BEHAVIORS.table = tableBehavior; });

    it("publishes no query and blocked while it waits for its first value, then the resolved filter, the search text and the sort", async () => {
        const { client, requests } = serve();
        const { seen, update } = renderSendable(client, viewConfig("View.65f000000000000000000040", USER_FILTER), { requestPath: REQUEST_PATH }, { q: "epson", sort: { title: 1 } });

        await settle();
        expect(sendable()).toEqual({ blocked: true, stalled: false });

        update({ userHid: USER_HID });
        await waitFor(() => expect(sendable().blocked).toBe(false));
        expect(sendable().stalled).toBe(false);
        expect(sendable().query?.filter).toEqual(userFilterOf(USER_HID));
        expect(sendable().query?.q).toBe("epson");
        expect(sendable().query?.sort).toEqual({ title: 1 });
        expect(seen.some((value) => value.includes("Could not resolve"))).toBe(false);
        expect(requests).toEqual([]);
        expect(probe("fetching")).toBe("false");
    });

    it("keeps the last query while a value is briefly gone, says blocked and later stalled", async () => {
        const { client } = serve();
        const { seen, update } = renderSendable(client, viewConfig("View.65f000000000000000000041", USER_FILTER), { requestPath: REQUEST_PATH, userHid: USER_HID });
        await waitFor(() => expect(sendable().query?.filter).toEqual(userFilterOf(USER_HID)));
        const before = sendable().query;

        update({ userHid: undefined });
        await waitFor(() => expect(sendable().blocked).toBe(true));
        expect(sendable().stalled).toBe(false);
        expect(sendable().query).toEqual(before);

        await waitFor(() => expect(sendable().stalled).toBe(true), { timeout: CONTEXT_WAIT_GRACE_MS + 1500 });
        expect(sendable().blocked).toBe(true);
        expect(sendable().query).toEqual(before);
        expect(seen.some((value) => value.includes("Could not resolve"))).toBe(false);
    });

    it("takes the filter and the search text of the user into the query", async () => {
        const { client, requests } = serve();
        renderSendable(client, viewConfig("View.65f000000000000000000042", OPEN_FILTER), { requestPath: REQUEST_PATH, userHid: USER_HID });
        await waitFor(() => expect(sendable().query?.filter).toEqual({ _hid: "", fields: { open: { $eq: true } } }));

        act(() => { fireEvent.click(screen.getByTestId("searchDone")); });
        await waitFor(() => expect(sendable().query?.q).toBe("late"));
        expect(sendable().query?.filter).toEqual({ _hid: "", fields: { open: { $eq: true }, state: { $eq: "done" } } });
        expect(sendable().blocked).toBe(false);
        expect(requests).toEqual([]);
    });

    it("publishes no query without a request path, also when its filter does not wait", async () => {
        const { client } = serve();
        const { seen } = renderSendable(client, viewConfig("View.65f000000000000000000043", JSON.stringify({ _hid: "", fields: { product: { $eq: pill("contentId", "/contentId") } } })), { userHid: USER_HID });

        // The effective query of the view takes the placeholder, as before.
        await waitFor(() => expect(probe("effective")).toContain("Could not resolve"));
        await settle(100);
        expect(sendable()).toEqual({ blocked: false, stalled: false });
        expect(seen.some((value) => value.includes('"query"'))).toBe(false);
    });

    it("takes no placeholder when the path comes later while its filter waits", async () => {
        const { client } = serve();
        const { seen, update } = renderSendable(client, viewConfig("View.65f000000000000000000044", USER_FILTER), {});
        await settle();
        expect(sendable().query).toBeUndefined();

        update({ requestPath: REQUEST_PATH });
        await settle();
        expect(sendable()).toEqual({ blocked: true, stalled: false });

        update({ userHid: USER_HID });
        await waitFor(() => expect(sendable().query?.filter).toEqual(userFilterOf(USER_HID)));
        expect(seen.some((value) => value.includes("Could not resolve"))).toBe(false);
    });

    it("gives two views side by side their own query", async () => {
        const { client } = serve();
        const store = createStore();
        function Side({ id, view }: { id: string; view: IView }) {
            return <ViewProvider configuration={view} requestPath={REQUEST_PATH}><SideProbe id={id} /></ViewProvider>;
        }
        function SideProbe({ id }: { id: string }) {
            return <span data-testid={id}>{JSON.stringify(useAtomValue(viewSendableQueryAtom))}</span>;
        }
        render(
            <QueryClientProvider client={client}>
                <Provider store={store}>
                    <SystemLogMessagesProvider>
                        <DataContextProvider contextName="root">
                            <CurrentUser hid={USER_HID} />
                            <Side id="open" view={viewConfig("View.65f000000000000000000046", OPEN_FILTER)} />
                            <Side id="mine" view={viewConfig("View.65f000000000000000000047", USER_FILTER)} />
                        </DataContextProvider>
                    </SystemLogMessagesProvider>
                </Provider>
            </QueryClientProvider>,
        );

        await waitFor(() => expect(probe("mine")).toContain(USER_HID));
        await waitFor(() => expect(probe("open")).toContain('"open":{"$eq":true}'));
        expect(probe("open")).not.toContain(USER_HID);
        expect(probe("mine")).not.toContain('"open"');
    });

    it("takes the populate of its view type into the query", async () => {
        VIEW_TYPE_BEHAVIORS.table = { ...tableBehavior, ownLoading: true, populate: () => ["customer"] };
        const { client } = serve();
        renderSendable(client, viewConfig("View.65f000000000000000000049", OPEN_FILTER), { requestPath: REQUEST_PATH, userHid: USER_HID });

        await waitFor(() => expect(sendable().query?.filter).toEqual({ _hid: "", fields: { open: { $eq: true } } }));
        expect(sendable().query?.populate).toEqual(["customer"]);
    });

    it("holds only the filter, the search text, the sort and the populate, never the paging of the list", async () => {
        VIEW_TYPE_BEHAVIORS.table = { ...tableBehavior, ownLoading: true, populate: () => ["customer"] };
        const { client } = serve();
        const query = { skip: 100, limit: 20, populateLevel: 2, q: "epson", sort: { title: 1 as const } };
        renderSendable(client, viewConfig("View.65f00000000000000000004a", OPEN_FILTER), { requestPath: REQUEST_PATH, userHid: USER_HID }, query);

        await waitFor(() => expect(sendable().query?.filter).toEqual({ _hid: "", fields: { open: { $eq: true } } }));
        expect(sendable().query).toEqual({
            filter: { _hid: "", fields: { open: { $eq: true } } },
            q: "epson",
            sort: { title: 1 },
            populate: ["customer"],
        });
    });

    it("leaves out the default paging of the list, too", async () => {
        const { client } = serve();
        renderSendable(client, viewConfig("View.65f00000000000000000004b"), { requestPath: REQUEST_PATH, userHid: USER_HID });

        // The list request of the view would hold `limit: 50`.
        await waitFor(() => expect(probe("effective")).toContain('"limit":50'));
        await waitFor(() => expect(sendable().query).toBeDefined());
        expect(sendable().query).toEqual({});
    });

    it("publishes the query when the path comes later and drops it when the path goes away, also for a filter that does not wait", async () => {
        const { client } = serve();
        const { update } = renderSendable(client, viewConfig("View.65f00000000000000000004e", OPEN_FILTER), { userHid: USER_HID });
        await settle();
        expect(sendable().query).toBeUndefined();

        update({ requestPath: REQUEST_PATH });
        await waitFor(() => expect(sendable().query?.filter).toEqual({ _hid: "", fields: { open: { $eq: true } } }));

        update({ requestPath: undefined });
        await waitFor(() => expect(sendable().query).toBeUndefined());
    });

    it("keeps the same value while its query stays the same", async () => {
        const { client } = serve();
        const changes: unknown[] = [];
        const { update } = renderSendable(
            client,
            viewConfig("View.65f00000000000000000004f", OPEN_FILTER),
            { requestPath: REQUEST_PATH, userHid: USER_HID },
            undefined,
            <SendableChanges changes={changes} />,
        );
        await waitFor(() => expect(sendable().query?.filter).toEqual({ _hid: "", fields: { open: { $eq: true } } }));
        await settle();
        const before = changes.length;

        update({});
        await settle();
        update({});
        await settle();
        expect(changes).toHaveLength(before);
    });

    it("holds the filter of its placement, so a view type does not need the placement text", async () => {
        const { client } = serve();
        renderSendable(client, viewConfig("View.65f00000000000000000004c", USER_FILTER), { requestPath: REQUEST_PATH, userHid: USER_HID, placementFilter: OPEN_FILTER });

        await waitFor(() => expect(sendable().query?.filter).toEqual({ _hid: "", fields: { createdBy: { $eq: USER_HID }, open: { $eq: true } } }));
    });

    it("lets a calendar with one source add only the filter of its source, so a stall writes one log entry", async () => {
        const { client, requests } = serve();
        const { update } = renderSendable(
            client,
            viewConfig("View.65f00000000000000000004d", USER_FILTER),
            { requestPath: REQUEST_PATH, placementFilter: OPEN_FILTER },
            undefined,
            <OneSourceCalendar />,
        );

        await waitFor(() => expect(sendable().stalled).toBe(true), { timeout: CONTEXT_WAIT_GRACE_MS + 1500 });
        await settle();
        expect(probe("calendar")).toBe("waiting");
        const log = JSON.parse(probe("log")) as Array<{ message: string }>;
        expect(log).toHaveLength(1);
        expect(log[0].message).toContain("View View.65f00000000000000000004d");

        update({ userHid: USER_HID });
        await waitFor(() => expect(probe("calendar")).not.toBe("waiting"));
        expect(JSON.parse(probe("calendar"))).toEqual({
            _hid: "",
            fields: { createdBy: { $eq: USER_HID }, open: { $eq: true }, $and: [{ kind: { $eq: "visit" } }] },
        });
        expect(requests).toEqual([]);
    });
});

describe("ViewProvider for a list view", () => {
    it("does not publish the sendable query, its list request is the one it sends", async () => {
        const { client, requests } = serve();
        const { seen } = renderSendable(client, viewConfig("View.65f000000000000000000045", OPEN_FILTER), { requestPath: REQUEST_PATH, userHid: USER_HID });

        await waitFor(() => expect(requests).toHaveLength(1));
        await settle();
        expect(sendable()).toEqual({ blocked: false, stalled: false });
        expect(seen.every((value) => value === '{"blocked":false,"stalled":false}')).toBe(true);
    });
});
