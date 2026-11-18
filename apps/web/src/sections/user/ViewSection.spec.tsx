import type { IView } from "herp-types";
import type { FakeSocketListener, PathAnswer } from "../../../test/util/contentPathServer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import {
    BUNDLE_LIST, INQUIRY_ENTITY, INQUIRY_PATH, ORDERMANAGEMENT_HID,
    contentEvent, contentRequests, deferred, emitEvents, inquiryHid, refused, servePaths,
} from "../../../test/util/contentPathServer";

/**
 * @file Tests that the page of a view menu loads its list under the bundle NAME. The view config
 * carries the entity's bundle as a hid (the live case: Bundle.6179… of ordermanagement), and
 * content events carry the name. So only a list under the name loads again when a record is
 * created somewhere else. The page waits for /bundles and sends nothing under the hid first. A
 * role without Bundle:read still loads its list under the hid, as before.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());

vi.mock("../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});
vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
// The header shows the breadcrumb of the menus, which this test does not need.
vi.mock("../../ui/section/SectionHeader", () => ({ default: ({ title }: { title: string }) => <h1>{title}</h1> }));
// The page hands its path to the ViewProvider. Which view type renders the rows does not matter here.
vi.mock("../../components/views/View", () => ({ default: () => <div data-testid="view" /> }));

const { DataContextProvider } = await import("../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../../components/systemLogMessages/SystemLogMessagesContext");
const { default: ViewSection } = await import("./ViewSection");

const VIEW_HID = "View.6179165c20b32aa362bfba31";
const MENU_VIEW = { _hid: VIEW_HID, type: "view" as const, bundle: ORDERMANAGEMENT_HID, name: "inquiries", label: "Inquiries" };
const VIEW: IView = {
    ...MENU_VIEW,
    entity: INQUIRY_ENTITY,
    viewType: { table: { _hid: "", columns: [] } },
} as unknown as IView;

const EMPTY_LIST = { data: [], length: 0 };

/** Renders the page. `answerBundles` answers /bundles, by default with the list. */
function renderSection(answerBundles: PathAnswer = () => BUNDLE_LIST) {
    const server = servePaths((path, context) => {
        if (path === `/views/${VIEW_HID}`) return VIEW;
        if (path === "/bundles") return answerBundles(path, context);
        if (path.startsWith("/content/")) return EMPTY_LIST;
        return undefined;
    });
    render(
        <QueryClientProvider client={server.client}>
            <Provider store={createStore()}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <ViewSection view={MENU_VIEW} />
                    </DataContextProvider>
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>,
    );
    return server;
}

const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
    socket.clear();
    localStorage.clear();
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe("ViewSection", () => {
    it("loads the list under the bundle name, not under the hid of the view config", async () => {
        const { requests } = renderSection();
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        expect(contentRequests(requests)[0].split("&")[0]).toBe(INQUIRY_PATH);
        expect(requests.some((request) => request.includes(ORDERMANAGEMENT_HID) && request.startsWith("/content/"))).toBe(false);
    });

    it("loads the list again within 1 to 3 seconds when an inquiry is created somewhere else", async () => {
        const { requests } = renderSection();
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        await settle();

        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        emitEvents(socket, contentEvent("create", inquiryHid(1)));
        await advance(999);
        expect(contentRequests(requests)).toHaveLength(1);
        await advance(2001);
        expect(contentRequests(requests)).toHaveLength(2);
        expect(contentRequests(requests)[1]).toBe(contentRequests(requests)[0]);
    });

    it("sends nothing under the bundle hid while /bundles is still loading", async () => {
        const bundles = deferred<unknown>();
        const { requests } = renderSection(() => bundles.promise);
        await waitFor(() => expect(requests).toContain("/bundles"));
        await settle(100);
        expect(contentRequests(requests)).toEqual([]);

        await act(async () => { bundles.resolve(BUNDLE_LIST); });
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        expect(contentRequests(requests)[0].split("&")[0]).toBe(INQUIRY_PATH);
    });

    it("loads under the bundle hid for a role without Bundle:read, as before", async () => {
        const { requests } = renderSection((_path, context) => { throw refused(403, context); });
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        expect(contentRequests(requests)[0].split("&")[0]).toBe(`/content/${ORDERMANAGEMENT_HID}/inquiry`);
    });
});
