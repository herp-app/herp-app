import type { IDisplay, IElementDisplayVariant, IValues } from "herp-types";
import type { FakeSocketListener, PathAnswer } from "../../../test/util/contentPathServer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import {
    BUNDLE_LIST, INQUIRY_ENTITY, INQUIRY_PATH, ORDERMANAGEMENT_HID,
    contentEvent, deferred, emitEvents, inquiryHid, servePaths,
} from "../../../test/util/contentPathServer";

/**
 * @file Tests that a display placed in a layout keeps its record under the key the live refresh
 * uses: `/content/<bundle name>/<entity>/<hid>`, with the bundle name taken from the content hid.
 * So a content update of the record shows up at once. The display config carries the bundle as a
 * hid and is not used for a content hid. Only a temp id of the designer takes the bundle name
 * from /bundles.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());

vi.mock("../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});
// The display shows the title of the record it gets, nothing else.
vi.mock("../displays/Display", () => ({
    default: ({ values }: { values: IValues }) => <div data-testid="display">{String(values.title)}</div>,
}));

const { DataContextProvider } = await import("../../app/dataContext/DataContext");
const { default: useLiveQueryRefresh } = await import("../../app/useLiveQueryRefresh");
const { default: LayoutDisplay } = await import("./LayoutDisplay");

const DISPLAY_HID = "Display.6179165c20b32aa362bfba51";
const DISPLAY: IDisplay = {
    _hid: DISPLAY_HID,
    type: "display",
    bundle: ORDERMANAGEMENT_HID,
    name: "inquiry",
    label: "Inquiry",
    entity: INQUIRY_ENTITY,
    layouts: [],
} as unknown as IDisplay;
const RECORD = inquiryHid(5);

/** The app's live refresh, mounted once like in App.tsx. */
function LiveRefresh() {
    useLiveQueryRefresh();
    return null;
}

/**
 * Renders the element for `contentId`. The record answers with the next title on every request.
 * `answerBundles` answers /bundles, by default with the list.
 */
function renderElement(contentId: string, answerBundles: PathAnswer = () => BUNDLE_LIST) {
    const titles = ["first", "second", "third"];
    const server = servePaths((path, context) => {
        if (path === `/displays/${DISPLAY_HID}`) return DISPLAY;
        if (path === "/bundles") return answerBundles(path, context);
        if (path.startsWith("/content/")) return { _hid: contentId, title: titles.shift() ?? "last" };
        return undefined;
    });
    const variant = { displayReference: DISPLAY_HID, contentId } as unknown as IElementDisplayVariant;
    render(
        <QueryClientProvider client={server.client}>
            <Provider store={createStore()}>
                <DataContextProvider contextName="root">
                    <LiveRefresh />
                    <LayoutDisplay display={variant} />
                </DataContextProvider>
            </Provider>
        </QueryClientProvider>,
    );
    return server;
}

const recordRequests = (requests: ReadonlyArray<string>) => requests.filter((request) => request.startsWith("/content/"));

beforeEach(() => socket.clear());
afterEach(() => cleanup());

describe("LayoutDisplay", () => {
    it("keys the record by the bundle name its hid carries", async () => {
        const { requests } = renderElement(RECORD);
        await waitFor(() => expect(recordRequests(requests)).toHaveLength(1));
        expect(recordRequests(requests)[0]).toBe(`${INQUIRY_PATH}/${RECORD}`);
        expect((await screen.findByTestId("display")).textContent).toBe("first");
    });

    it("shows a content update of the record at once", async () => {
        const { requests } = renderElement(RECORD);
        expect((await screen.findByTestId("display")).textContent).toBe("first");

        emitEvents(socket, contentEvent("update", RECORD));
        await waitFor(() => expect(screen.getByTestId("display").textContent).toBe("second"));
        expect(recordRequests(requests)).toEqual([`${INQUIRY_PATH}/${RECORD}`, `${INQUIRY_PATH}/${RECORD}`]);
    });

    it("does not wait for /bundles for a content hid", async () => {
        const bundles = deferred<unknown>();
        const { requests } = renderElement(RECORD, () => bundles.promise);
        expect((await screen.findByTestId("display")).textContent).toBe("first");
        expect(recordRequests(requests)).toEqual([`${INQUIRY_PATH}/${RECORD}`]);
        await act(async () => { bundles.resolve(BUNDLE_LIST); });
    });

    it("takes the bundle name of a temp id from /bundles", async () => {
        const { requests } = renderElement("__tmp_inquiry");
        expect((await screen.findByTestId("display")).textContent).toBe("first");
        expect(recordRequests(requests)).toEqual([`${INQUIRY_PATH}/__tmp_inquiry`]);
    });
});
