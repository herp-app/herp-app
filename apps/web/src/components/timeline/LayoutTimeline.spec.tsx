import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IMenu, ISchema, IValues } from "herp-types";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";

/**
 * @file Unit tests of the timeline element: its structure reads (a create form, without a host
 * record, reads neither the timeline config nor its target entity; with a host record both are
 * read, quietly) and its own actions, resolved from populated menus or hids, acting on the host record.
 */

// Local-only providers and live updates: the server sync and sockets are not under test.
vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
vi.mock("../../utils/socket/useSystemEvents", () => ({ default: () => undefined }));
vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
// The feed and the composer have their own requests and forms; only the structure reads are under test.
vi.mock("./useTimeline", async (importOriginal) => {
    const original = await importOriginal<typeof import("./useTimeline")>();
    return {
        ...original,
        useTimeline: () => ({
            data: undefined, isLoading: false, refetch: () => undefined,
            fetchNextPage: () => undefined, hasNextPage: false, isFetchingNextPage: false,
        }),
    };
});
vi.mock("./CommentInput", () => ({ default: () => null }));
vi.mock("./TimelineSettings", () => ({ default: () => null }));
// MenuAction reports the menu and the acting record.
vi.mock("../menus/MenuAction", () => ({
    default: ({ menu, item, children }: { menu: IMenu; item?: IValues; children: ReactNode }) => (
        <div data-testid="menu-action" data-menu={String(menu._hid)} data-item={String(item?._hid ?? "")}>{children}</div>
    ),
}));

const { DataContextProvider } = await import("../../app/dataContext/DataContext");
const { default: RecordContextPublisher } = await import("../records/RecordContextPublisher");
const { default: LayoutTimeline } = await import("./LayoutTimeline");
const { menusAtom } = await import("../menus/MenuContext");

const TIMELINE_HID = "Timeline.65f000000000000000000001";
const TARGET_HID = "Entity.65f000000000000000000002";
const RECORD_HID = "Content__shop__order.65f000000000000000000009";
const RECORD: IValues = { _hid: RECORD_HID };
const SCHEMA = {} as ISchema;

function menu(hid: string, label: string): IMenu {
    return { _hid: hid, type: "menu", bundle: "mail", name: label.toLowerCase(), label, action: { _hid: "", link: { _hid: "", type: "form", bundle: "mail", name: "mail" } } };
}

function serve(actions?: ReadonlyArray<IMenu | string>) {
    const requests: Array<{ path: string; meta: Record<string, unknown> | undefined }> = [];
    const queryFn = vi.fn(async ({ queryKey, meta }: QueryFunctionContext) => {
        const path = String(queryKey[0]);
        requests.push({ path, meta });
        if (path === `/timelines/${TIMELINE_HID}`) return { _hid: TIMELINE_HID, target: TARGET_HID, sources: { comments: false }, actions };
        if (path === `/entities/${TARGET_HID}`) return { _hid: TARGET_HID, fields: {} };
        throw new Error(`unexpected request ${path}`);
    });
    const client = new QueryClient({ defaultOptions: { queries: { queryFn, retry: false } } });
    return { client, requests };
}

function renderTimeline(client: QueryClient, hostRecord: boolean, knownMenus: IMenu[] = []) {
    const store = createStore();
    store.set(menusAtom, knownMenus);
    return render(
        <QueryClientProvider client={client}>
            <Provider store={store}>
                <DataContextProvider contextName="root">
                    <DataContextProvider contextName="host" parent>
                        {hostRecord && <RecordContextPublisher hid={RECORD_HID} values={RECORD} schema={SCHEMA} />}
                        <LayoutTimeline configurationId={TIMELINE_HID} />
                    </DataContextProvider>
                </DataContextProvider>
            </Provider>
        </QueryClientProvider>,
    );
}

describe("LayoutTimeline structure reads", () => {
    it("reads neither the config nor the target entity without a host record (create form)", async () => {
        const { client, requests } = serve();
        renderTimeline(client, false);
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(screen.getByText("No timeline available")).toBeDefined();
        expect(requests).toEqual([]);
    });

    it("reads the config and the target entity for a host record, both quiet on 403", async () => {
        const { client, requests } = serve();
        renderTimeline(client, true);
        await waitFor(() => expect(requests.map((request) => request.path)).toEqual([
            `/timelines/${TIMELINE_HID}`,
            `/entities/${TARGET_HID}`,
        ]));
        for (const request of requests) {
            expect(request.meta?.quietStatuses).toEqual([403]);
        }
    });
});

describe("LayoutTimeline actions", () => {
    const CREATE_MAIL = menu("Menu.65f000000000000000000011", "Create E-Mail");
    const CREATE_TASK = menu("Menu.65f000000000000000000012", "Create task");

    it("renders the timeline's actions, populated or by hid, acting on the host record", async () => {
        const { client } = serve([CREATE_MAIL, String(CREATE_TASK._hid), "Menu.65f000000000000000000019"]);
        renderTimeline(client, true, [CREATE_TASK]);
        await screen.findByText("Create E-Mail");
        expect(screen.getByText("Create task")).toBeDefined();
        expect(screen.queryAllByTestId("menu-action").map((element) => [element.dataset.menu, element.dataset.item])).toEqual([
            [CREATE_MAIL._hid, RECORD_HID],
            [CREATE_TASK._hid, RECORD_HID],
        ]);
    });

    it("renders no actions when the timeline has none", async () => {
        const { client, requests } = serve();
        renderTimeline(client, true, [CREATE_MAIL]);
        await waitFor(() => expect(requests.map((request) => request.path)).toContain(`/timelines/${TIMELINE_HID}`));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(screen.queryAllByTestId("menu-action")).toHaveLength(0);
    });
});
