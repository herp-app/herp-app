import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IEventLog, ISchema, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";

/**
 * @file Spec of the plug-in listener of the timeline element. A plug-in source is a record of
 * another entity, so its content events carry the bundle NAME and the entity name of that
 * entity. The listener subscribes to exactly that prefix and refetches the feed on a change.
 * Without the right to read the bundle list the name stays unknown, and no change refetches.
 */

type Subscription = { source: string[]; actions: string[]; callback: (event: IEventLog) => void };

const { subscriptions, refetch } = vi.hoisted(() => ({
    subscriptions: [] as Array<{ source: string[]; actions: string[]; callback: (event: IEventLog) => void }>,
    refetch: vi.fn<() => void>(),
}));

// Live updates are recorded instead of sent over a socket.
vi.mock("../../utils/socket/useSystemEvents", () => ({
    default: (source: string[], actions: string[], callback: (event: IEventLog) => void) => {
        subscriptions.push({ source, actions, callback });
    },
}));
vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
// The feed itself is not under test, only that a change refetches it.
vi.mock("./useTimeline", async (importOriginal) => {
    const original = await importOriginal<typeof import("./useTimeline")>();
    return {
        ...original,
        useTimeline: () => ({
            data: undefined, isLoading: false, refetch,
            fetchNextPage: () => undefined, hasNextPage: false, isFetchingNextPage: false,
        }),
    };
});
vi.mock("./CommentInput", () => ({ default: () => null }));
vi.mock("./TimelineSettings", () => ({ default: () => null }));

const { DataContextProvider } = await import("../../app/dataContext/DataContext");
const { default: RecordContextPublisher } = await import("../records/RecordContextPublisher");
const { default: LayoutTimeline } = await import("./LayoutTimeline");

const TIMELINE_HID = "Timeline.65f000000000000000000101";
const TARGET_HID = "Entity.65f000000000000000000102";
const PLUGIN_ENTITY_HID = "Entity.65f000000000000000000103";
const BUNDLE_HID = "Bundle.6179165c20b32aa362bfba11";
const RECORD_HID = "Content__shop__order.65f000000000000000000109";
const RECORD: IValues = { _hid: RECORD_HID };
const SCHEMA = {} as ISchema;

const BUNDLE = { _hid: BUNDLE_HID, type: "bundle", name: "ordermanagement", label: "Order management" };
const OTHER_BUNDLE = { _hid: "Bundle.6179165c20b32aa362bfba12", type: "bundle", name: "crm", label: "CRM" };

/** An axios-like 403, the answer of a bundle read without the right to it. Like the default query
 *  function, it carries the quiet statuses of its request, so a quiet read is not retried. */
function forbidden(meta: Record<string, unknown> | undefined): Error {
    return Object.assign(new Error("Forbidden"), { response: { status: 403 }, config: { quietStatuses: meta?.quietStatuses } });
}

function serve({ bundleForbidden = false }: { bundleForbidden?: boolean } = {}) {
    const requests: Array<{ path: string; meta: Record<string, unknown> | undefined }> = [];
    const queryFn = vi.fn(async ({ queryKey, meta }: QueryFunctionContext) => {
        const path = String(queryKey[0]);
        requests.push({ path, meta });
        if (path === `/timelines/${TIMELINE_HID}`) {
            return { _hid: TIMELINE_HID, target: TARGET_HID, sources: { comments: false, plugins: [{ entity: PLUGIN_ENTITY_HID }] } };
        }
        if (path === `/entities/${TARGET_HID}`) return { _hid: TARGET_HID, name: "order", fields: {} };
        if (path === `/entities/${PLUGIN_ENTITY_HID}`) return { _hid: PLUGIN_ENTITY_HID, name: "inquiry", bundle: BUNDLE_HID, fields: {} };
        // The bundle name comes from the bundle itself or from the bundle list.
        if (path === `/bundles/${BUNDLE_HID}`) {
            if (bundleForbidden) throw forbidden(meta);
            return BUNDLE;
        }
        if (path === "/bundles") {
            if (bundleForbidden) throw forbidden(meta);
            return [OTHER_BUNDLE, BUNDLE];
        }
        throw new Error(`unexpected request ${path}`);
    });
    const client = new QueryClient({ defaultOptions: { queries: { queryFn, retry: false } } });
    return { client, requests };
}

function renderTimeline(client: QueryClient) {
    return render(
        <QueryClientProvider client={client}>
            <Provider store={createStore()}>
                <DataContextProvider contextName="root">
                    <DataContextProvider contextName="host" parent>
                        <RecordContextPublisher hid={RECORD_HID} values={RECORD} schema={SCHEMA} />
                        <LayoutTimeline configurationId={TIMELINE_HID} />
                    </DataContextProvider>
                </DataContextProvider>
            </Provider>
        </QueryClientProvider>,
    );
}

/** The latest subscription of the plug-in listener: a content prefix with bundle and entity. */
function pluginSubscription(): Subscription | undefined {
    return [...subscriptions].reverse().find((subscription) => subscription.source[0] === "content" && subscription.source.length === 3);
}

function contentEvent(action: string): IEventLog {
    return {
        source: ["content", "ordermanagement", "inquiry", "Content__ordermanagement__inquiry.65f000000000000000000110"],
        action,
    } as unknown as IEventLog;
}

afterEach(() => {
    subscriptions.length = 0;
    refetch.mockReset();
});

describe("LayoutTimeline plug-in listener", () => {
    it("subscribes to the content events of the plug-in entity under its bundle name", async () => {
        const { client } = serve();
        renderTimeline(client);
        await waitFor(() => expect(pluginSubscription()?.source).toEqual(["content", "ordermanagement", "inquiry"]));
        expect(pluginSubscription()?.actions).toEqual(["create", "update", "delete"]);
    });

    it("refetches the feed when a record of the plug-in entity changes", async () => {
        const { client } = serve();
        renderTimeline(client);
        await waitFor(() => expect(pluginSubscription()?.source[1]).toBe("ordermanagement"));
        act(() => pluginSubscription()?.callback(contentEvent("create")));
        expect(refetch).toHaveBeenCalledTimes(1);
    });

    it("reads the bundle quietly and refetches nothing without the right to read it", async () => {
        const { client, requests } = serve({ bundleForbidden: true });
        renderTimeline(client);
        await waitFor(() => expect(requests.some((request) => request.path.startsWith("/bundles"))).toBe(true));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        for (const request of requests.filter((entry) => entry.path.startsWith("/bundles"))) {
            expect(request.meta?.quietStatuses).toEqual([403]);
        }
        expect(pluginSubscription()?.source[1]).toBe("");
        act(() => pluginSubscription()?.callback(contentEvent("update")));
        expect(refetch).not.toHaveBeenCalled();
    });
});
