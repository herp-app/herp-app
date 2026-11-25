import type { IEntity, IForm, IView } from "herp-types";
import type { QueryClient } from "@tanstack/react-query";
import type { FormActionSubmit } from "../../forms/FormAction";
import type { FakeSocketListener } from "../../../../test/util/contentPathServer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import axios from "axios";
import {
    BUNDLE_LIST, INQUIRY_ENTITY, INQUIRY_PATH, ORDERMANAGEMENT_HID, deferred, inquiryHid, servePaths,
} from "../../../../test/util/contentPathServer";

/**
 * @file Tests that the sidebar form of a kanban card saves its record under the bundle NAME. The
 * form config carries the entity's bundle as a hid. The sidebar waits for /bundles, so a save
 * never goes out under the hid.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());

vi.mock("../../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});
vi.mock("../../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
// The form is a button that submits fixed values.
vi.mock("../../forms/Form", () => ({
    default: ({ onSubmit }: { onSubmit?: FormActionSubmit }) => (
        <button onClick={() => { void onSubmit?.({ _hid: "", title: "New" }, () => undefined); }}>submit</button>
    ),
}));

const { DataContextProvider } = await import("../../../app/dataContext/DataContext");
const { viewConfigAtom } = await import("../ViewContext");
const { default: ViewKanbanSidebar } = await import("./ViewKanbanSidebar");

const FORM_HID = "Form.6179165c20b32aa362bfbaa1";
const FORM: IForm = {
    _hid: FORM_HID, type: "form", bundle: ORDERMANAGEMENT_HID, name: "inquiry", label: "Inquiry",
    entity: INQUIRY_ENTITY, layouts: [],
} as unknown as IForm;
const VIEW: IView = {
    _hid: "View.6179165c20b32aa362bfbaa2", type: "view", bundle: ORDERMANAGEMENT_HID, name: "board", label: "Board",
    entity: INQUIRY_ENTITY,
    viewType: { kanban: { _hid: "", itemActions: [] } },
} as unknown as IView;
const RECORD = inquiryHid(7);

/** Serves the record and /bundles. `bundles` answers /bundles. */
function serve(bundles: () => unknown = () => BUNDLE_LIST) {
    return servePaths((path) => {
        if (path === "/bundles") return bundles();
        if (path === `${INQUIRY_PATH}/${RECORD}`) return { _hid: RECORD, title: "Old" };
        return undefined;
    });
}

function renderSidebar(client: QueryClient) {
    const store = createStore();
    store.set(viewConfigAtom, VIEW);
    return render(
        <QueryClientProvider client={client}>
            <Provider store={store}>
                <DataContextProvider contextName="root">
                    <ViewKanbanSidebar form={FORM} entity={INQUIRY_ENTITY as IEntity} contentId={RECORD} railTarget={null} />
                </DataContextProvider>
            </Provider>
        </QueryClientProvider>,
    );
}

/** The urls of the calls that wrote content. The translations report missing keys with a post, too. */
const contentCalls = (calls: ReadonlyArray<ReadonlyArray<unknown>>): string[] =>
    calls.map(([url]) => String(url)).filter((url) => url.includes("/content/"));

const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

beforeEach(() => socket.clear());
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe("ViewKanbanSidebar", () => {
    it("saves the record under the bundle name", async () => {
        const put = vi.spyOn(axios, "put").mockResolvedValue({ data: { _hid: RECORD } });
        const { client } = serve();
        renderSidebar(client);

        fireEvent.click(await screen.findByText("submit"));
        await waitFor(() => expect(contentCalls(put.mock.calls)).toHaveLength(1));
        expect(contentCalls(put.mock.calls)).toEqual([`/api${INQUIRY_PATH}/${RECORD}`]);
    });

    it("shows no form while /bundles is still loading", async () => {
        const bundles = deferred<unknown>();
        const { client, requests } = serve(() => bundles.promise);
        renderSidebar(client);
        await waitFor(() => expect(requests).toContain(`${INQUIRY_PATH}/${RECORD}`));
        await settle(100);
        expect(screen.queryByText("submit")).toBeNull();

        await act(async () => { bundles.resolve(BUNDLE_LIST); });
        expect(await screen.findByText("submit")).toBeTruthy();
    });
});
