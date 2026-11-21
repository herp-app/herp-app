import type { IElementViewVariant, IView } from "herp-types";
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
 * @file Tests that a view placed in a layout loads its list under the bundle NAME, so a record
 * created somewhere else shows up in it. The view config carries the bundle as a hid. The element
 * waits for /bundles and sends nothing under the hid first. Without Bundle:read it loads under the
 * hid, as before.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());

vi.mock("../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});
vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
// Which view type renders the rows does not matter here.
vi.mock("../views/View", () => ({ default: () => <div data-testid="view" /> }));

const { DataContextProvider } = await import("../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../systemLogMessages/SystemLogMessagesContext");
const { default: LayoutView } = await import("./LayoutView");

const VIEW_HID = "View.6179165c20b32aa362bfba41";
const VIEW: IView = {
    _hid: VIEW_HID,
    type: "view",
    bundle: ORDERMANAGEMENT_HID,
    name: "inquiries",
    label: "Inquiries",
    entity: INQUIRY_ENTITY,
    viewType: { table: { _hid: "", columns: [] } },
} as unknown as IView;
const VARIANT = { viewReference: VIEW_HID } as unknown as IElementViewVariant;

/** Renders the element. `answerBundles` answers /bundles, by default with the list. */
function renderElement(answerBundles: PathAnswer = () => BUNDLE_LIST) {
    const server = servePaths((path, context) => {
        if (path === `/views/${VIEW_HID}`) return VIEW;
        if (path === "/bundles") return answerBundles(path, context);
        if (path.startsWith("/content/")) return { data: [], length: 0 };
        return undefined;
    });
    render(
        <QueryClientProvider client={server.client}>
            <Provider store={createStore()}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <LayoutView view={VARIANT} />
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

describe("LayoutView", () => {
    it("loads the list under the bundle name", async () => {
        const { requests } = renderElement();
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        expect(contentRequests(requests)[0].split("&")[0]).toBe(INQUIRY_PATH);
    });

    it("loads the list again when an inquiry is created somewhere else", async () => {
        const { requests } = renderElement();
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        await settle();

        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        emitEvents(socket, contentEvent("create", inquiryHid(1)));
        await advance(3000);
        expect(contentRequests(requests)).toHaveLength(2);
    });

    it("sends nothing under the bundle hid while /bundles is still loading", async () => {
        const bundles = deferred<unknown>();
        const { requests } = renderElement(() => bundles.promise);
        await waitFor(() => expect(requests).toContain("/bundles"));
        await settle(100);
        expect(contentRequests(requests)).toEqual([]);

        await act(async () => { bundles.resolve(BUNDLE_LIST); });
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        expect(contentRequests(requests)[0].split("&")[0]).toBe(INQUIRY_PATH);
    });

    it("loads under the bundle hid for a role without Bundle:read, as before", async () => {
        const { requests } = renderElement((_path, context) => { throw refused(403, context); });
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        expect(contentRequests(requests)[0].split("&")[0]).toBe(`/content/${ORDERMANAGEMENT_HID}/inquiry`);
    });
});
