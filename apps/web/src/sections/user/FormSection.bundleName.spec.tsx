import type { IForm } from "herp-types";
import type { QueryClient } from "@tanstack/react-query";
import type { FormActionSubmit } from "../../components/forms/FormAction";
import type { FakeSocketListener } from "../../../test/util/contentPathServer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import { MemoryRouter } from "react-router-dom";
import axios from "axios";
import {
    BUNDLE_LIST, INQUIRY_ENTITY, INQUIRY_PATH, ORDERMANAGEMENT_HID, deferred, inquiryHid, servePaths,
} from "../../../test/util/contentPathServer";

/**
 * @file Tests that the form page of a menu creates and updates its record under the bundle NAME.
 * The form config carries the entity's bundle as a hid. The page waits for /bundles, so a save
 * never goes out under the hid.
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
vi.mock("../../app/tabs/useTabNavigate", () => ({
    default: () => ({ backOne: () => undefined, promoteToEdit: () => undefined }),
}));
// The form is a button that submits fixed values.
vi.mock("../../components/forms/Form", () => ({
    default: ({ onSubmit }: { onSubmit?: FormActionSubmit }) => (
        <button onClick={() => { void onSubmit?.({ _hid: "", title: "New" }, () => undefined); }}>submit</button>
    ),
}));

const { DataContextProvider } = await import("../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../../components/systemLogMessages/SystemLogMessagesContext");
const { default: FormSection } = await import("./FormSection");

const FORM_HID = "Form.6179165c20b32aa362bfba91";
const MENU_FORM = { _hid: FORM_HID, type: "form" as const, bundle: ORDERMANAGEMENT_HID, name: "inquiry", label: "Inquiry", entity: String(INQUIRY_ENTITY._hid) };
const FORM: IForm = {
    _hid: FORM_HID, type: "form", bundle: ORDERMANAGEMENT_HID, name: "inquiry", label: "Inquiry",
    entity: INQUIRY_ENTITY, layouts: [],
} as unknown as IForm;
const RECORD = inquiryHid(6);

/** Serves the form, the record and /bundles. `bundles` answers /bundles. */
function serve(bundles: () => unknown = () => BUNDLE_LIST) {
    return servePaths((path) => {
        if (path === `/forms/${FORM_HID}`) return FORM;
        if (path === "/bundles") return bundles();
        if (path === `${INQUIRY_PATH}/${RECORD}`) return { _hid: RECORD, title: "Old" };
        return undefined;
    });
}

/** Renders the page, as an edit of `contentId` when it is given. */
function renderPage(client: QueryClient, contentId?: string) {
    const initialData = contentId ? {
        action: { values: { _hid: "", edit: {} }, schema: {} },
        contentId: { values: { _hid: "", contentId }, schema: {} },
    } : undefined;
    return render(
        <QueryClientProvider client={client}>
            <Provider store={createStore()}>
                <MemoryRouter>
                    <SystemLogMessagesProvider>
                        <DataContextProvider contextName="root">
                            <DataContextProvider contextName="tab" initialData={initialData}>
                                <FormSection form={MENU_FORM} />
                            </DataContextProvider>
                        </DataContextProvider>
                    </SystemLogMessagesProvider>
                </MemoryRouter>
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

describe("FormSection", () => {
    it("creates a record under the bundle name", async () => {
        const post = vi.spyOn(axios, "post").mockResolvedValue({ data: { _hid: inquiryHid(9) } });
        const { client } = serve();
        renderPage(client);

        fireEvent.click(await screen.findByText("submit"));
        await waitFor(() => expect(contentCalls(post.mock.calls)).toHaveLength(1));
        expect(contentCalls(post.mock.calls)).toEqual([`/api${INQUIRY_PATH}`]);
    });

    it("updates a record under the bundle name", async () => {
        const put = vi.spyOn(axios, "put").mockResolvedValue({ data: { _hid: RECORD } });
        const { client } = serve();
        renderPage(client, RECORD);

        fireEvent.click(await screen.findByText("submit"));
        await waitFor(() => expect(contentCalls(put.mock.calls)).toHaveLength(1));
        expect(contentCalls(put.mock.calls)).toEqual([`/api${INQUIRY_PATH}/${RECORD}`]);
    });

    it("shows no form while /bundles is still loading", async () => {
        const bundles = deferred<unknown>();
        const { client, requests } = serve(() => bundles.promise);
        renderPage(client);
        await waitFor(() => expect(requests).toContain(`/forms/${FORM_HID}`));
        await settle(100);
        expect(screen.queryByText("submit")).toBeNull();

        await act(async () => { bundles.resolve(BUNDLE_LIST); });
        expect(await screen.findByText("submit")).toBeTruthy();
    });
});
