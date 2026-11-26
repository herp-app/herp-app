import type { IForm } from "herp-types";
import type { QueryClient } from "@tanstack/react-query";
import type { FormActionSubmit } from "../../components/forms/FormAction";
import type { FakeSocketListener } from "../../../test/util/contentPathServer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import { MemoryRouter } from "react-router-dom";
import axios from "axios";
import { BUNDLE_LIST, INQUIRY_ENTITY, ORDERMANAGEMENT_HID, inquiryHid, servePaths } from "../../../test/util/contentPathServer";

/**
 * @file Tests the `onCreated` prop of the form page. A host that shows the create form in its own
 * place (the rail of a calendar) passes it. After a create it gets the hid of the new record, and the
 * tab is not promoted to the edit of that record, and the form does not switch to it either. When the
 * answer holds no record the user may read, the form starts again and `onCreatedUnreadable` tells
 * the host. Without the props the tab is promoted, as before.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());
const tab = vi.hoisted(() => ({ promoteToEdit: vi.fn<(formHid: string, contentId: string) => void>() }));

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
    default: () => ({ backOne: () => undefined, promoteToEdit: tab.promoteToEdit }),
}));
// The form is a button that submits fixed values. It shows how often the page started it again.
vi.mock("../../components/forms/Form", () => ({
    default: ({ onSubmit, resetSignal }: { onSubmit?: FormActionSubmit; resetSignal?: number }) => (
        <button data-reset={resetSignal} onClick={() => { void onSubmit?.({ _hid: "", title: "New" }, () => undefined); }}>submit</button>
    ),
}));

const { DataContextProvider, useOwnDataContextById } = await import("../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../../components/systemLogMessages/SystemLogMessagesContext");
const { default: FormSection } = await import("./FormSection");

const FORM_HID = "Form.6179165c20b32aa362bfba92";
const MENU_FORM = { _hid: FORM_HID, type: "form" as const, bundle: ORDERMANAGEMENT_HID, name: "inquiry", label: "Inquiry", entity: String(INQUIRY_ENTITY._hid) };
const FORM: IForm = {
    _hid: FORM_HID, type: "form", bundle: ORDERMANAGEMENT_HID, name: "inquiry", label: "Inquiry",
    entity: INQUIRY_ENTITY, layouts: [],
} as unknown as IForm;
const NEW_RECORD = inquiryHid(9);

/** Every contentId the scope of the form held, in order. */
const seenContentIds: Array<string | undefined> = [];

/** Reads the contentId of the scope the form sits in, as the form does. */
const ContentIdProbe = () => {
    seenContentIds.push(useOwnDataContextById<{ _hid: string; contentId: string }>("contentId")?.contentId);
    return null;
};

function serve() {
    return servePaths((path) => {
        if (path === `/forms/${FORM_HID}`) return FORM;
        if (path === "/bundles") return BUNDLE_LIST;
        return undefined;
    });
}

type Hosts = { onCreated?: (hid: string) => void; onCreatedUnreadable?: () => void };

/** Renders the page as a create form. */
function renderPage(client: QueryClient, hosts: Hosts = {}) {
    return render(
        <QueryClientProvider client={client}>
            <Provider store={createStore()}>
                <MemoryRouter>
                    <SystemLogMessagesProvider>
                        <DataContextProvider contextName="root">
                            <DataContextProvider contextName="tab">
                                <FormSection form={MENU_FORM} onCreated={hosts.onCreated} onCreatedUnreadable={hosts.onCreatedUnreadable} />
                                <ContentIdProbe />
                            </DataContextProvider>
                        </DataContextProvider>
                    </SystemLogMessagesProvider>
                </MemoryRouter>
            </Provider>
        </QueryClientProvider>,
    );
}

beforeEach(() => {
    socket.clear();
    seenContentIds.length = 0;
    tab.promoteToEdit = vi.fn<(formHid: string, contentId: string) => void>();
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe("FormSection onCreated", () => {
    it("gives the hid of the new record to onCreated and does not promote the tab", async () => {
        vi.spyOn(axios, "post").mockResolvedValue({ data: { _hid: NEW_RECORD } });
        const onCreated = vi.fn<(hid: string) => void>();
        renderPage(serve().client, { onCreated });

        fireEvent.click(await screen.findByText("submit"));
        await waitFor(() => expect(onCreated).toHaveBeenCalledWith(NEW_RECORD));
        expect(onCreated).toHaveBeenCalledTimes(1);
        expect(tab.promoteToEdit).not.toHaveBeenCalled();
    });

    it("does not switch the form to the new record when onCreated takes it", async () => {
        vi.spyOn(axios, "post").mockResolvedValue({ data: { _hid: NEW_RECORD } });
        const onCreated = vi.fn<(hid: string) => void>();
        renderPage(serve().client, { onCreated });

        fireEvent.click(await screen.findByText("submit"));
        await waitFor(() => expect(onCreated).toHaveBeenCalledWith(NEW_RECORD));
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(seenContentIds).not.toContain(NEW_RECORD);
        expect(screen.getByText("submit")).toBeTruthy();
    });

    it("starts the form again and tells the host when the answer has no readable record", async () => {
        const post = vi.spyOn(axios, "post").mockResolvedValue({ data: {} });
        const onCreated = vi.fn<(hid: string) => void>();
        const onCreatedUnreadable = vi.fn<() => void>();
        renderPage(serve().client, { onCreated, onCreatedUnreadable });
        const before = Number((await screen.findByText("submit")).getAttribute("data-reset"));

        fireEvent.click(screen.getByText("submit"));
        await waitFor(() => expect(onCreatedUnreadable).toHaveBeenCalledTimes(1));
        expect(post.mock.calls.some(([url]) => String(url).includes("/content/"))).toBe(true);
        expect(Number(screen.getByText("submit").getAttribute("data-reset"))).toBe(before + 1);
        expect(onCreated).not.toHaveBeenCalled();
        expect(tab.promoteToEdit).not.toHaveBeenCalled();
    });

    it("promotes the tab to the edit of the new record without onCreated, as before", async () => {
        vi.spyOn(axios, "post").mockResolvedValue({ data: { _hid: NEW_RECORD } });
        renderPage(serve().client);

        fireEvent.click(await screen.findByText("submit"));
        await waitFor(() => expect(tab.promoteToEdit).toHaveBeenCalledWith(FORM_HID, NEW_RECORD));
    });
});
