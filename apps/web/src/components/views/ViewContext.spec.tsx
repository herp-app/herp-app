import type { QueryFunctionContext } from "@tanstack/react-query";
import type { ISchema, IValues, IView } from "herp-types";
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore, useAtomValue } from "jotai";

/**
 * @file Unit tests of the view's fail-closed context wait: no request while a filter expression has
 * no value, exactly one with the real value once it is published, a neutral hint when the value
 * never comes — with one log entry only when no data context publishes its key at all, for a
 * placeholder pill and for an `error:` pill alike (also for the next pill behind the same hint) —
 * an explicitly empty fallback dropping its condition, and no delay for a view whose filter has no
 * expressions.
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
const { ViewProvider, viewDataFetchingAtom } = await import("./ViewContext");
const { default: View } = await import("./View");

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

function serve() {
    const requests: string[] = [];
    const queryFn = vi.fn(async ({ queryKey }: QueryFunctionContext) => {
        requests.push(queryKey.join("&"));
        return { data: [], length: 0 };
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
            order: { $eq: `{{context(contentValues:/order;error:${hint})}}` },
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
        expect(log[0].message).toContain("contentValues:/order");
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
