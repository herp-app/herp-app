import type { IForm } from "herp-types";
import type { QueryClient } from "@tanstack/react-query";
import type { FormActionRef, FormActionSubmit } from "../../components/forms/FormAction";
import type { FakeSocketListener } from "../../../test/util/contentPathServer";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import { MemoryRouter } from "react-router-dom";
import axios from "axios";
import {
    BUNDLE_LIST, INQUIRY_ENTITY, INQUIRY_PATH, ORDERMANAGEMENT_HID, contentEvent, emitEvents, inquiryHid, servePaths,
} from "../../../test/util/contentPathServer";

/**
 * @file Tests what the form page does with update events of its record around its own save. The
 * first event after a save is the echo and changes nothing. A further one is a write that followed
 * the save (a workflow the save started): the form takes the new data over when nothing was typed
 * since, and stays quiet when something was. Without a save of this form an update is somebody
 * else's: taken over silently when nothing was typed, else the form warns.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());
/** Whether the user typed into the form, as the form's action handle answers it. */
const typed = vi.hoisted(() => ({ value: false }));

vi.mock("../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});
vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
// The header shows the breadcrumb of the menus, which this test does not need. Its actions hold the save button.
vi.mock("../../ui/section/SectionHeader", () => ({
    default: ({ title, actions }: { title: string; actions?: React.ReactNode }) => <div><h1>{title}</h1>{actions}</div>,
}));
vi.mock("../../app/tabs/useTabNavigate", () => ({
    default: () => ({ backOne: () => undefined, promoteToEdit: () => undefined }),
}));
// The form is a button that submits fixed values and says whether the user typed.
vi.mock("../../components/forms/Form", () => ({
    default: ({ onSubmit, actionRef }: { onSubmit?: FormActionSubmit; actionRef?: React.MutableRefObject<FormActionRef | null> }) => {
        if (actionRef) {
            actionRef.current = { saved: () => undefined, validate: () => undefined, validateSync: () => [], hasUserEdits: () => typed.value };
        }
        return <button onClick={() => { void onSubmit?.({ _hid: "", title: "New" }, () => undefined); }}>submit</button>;
    },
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
const RECORD_PATH = `${INQUIRY_PATH}/${RECORD}`;

function serve() {
    return servePaths((path) => {
        if (path === `/forms/${FORM_HID}`) return FORM;
        if (path === "/bundles") return BUNDLE_LIST;
        if (path === RECORD_PATH) return { _hid: RECORD, title: "Old" };
        return undefined;
    });
}

function renderPage(client: QueryClient) {
    const initialData = {
        action: { values: { _hid: "", edit: {} }, schema: {} },
        contentId: { values: { _hid: "", contentId: RECORD }, schema: {} },
    };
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

const settle = (ms = 60) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
/** How often the record was read. */
const reads = (requests: ReadonlyArray<string>): number => requests.filter((request) => request.startsWith(RECORD_PATH)).length;
/** What the save button says once the form warns that its record was changed under it. */
const WARNING = "Reload required";

/** Opens the record and saves it once; answers the server with the reads so far. */
async function saved() {
    vi.spyOn(axios, "put").mockResolvedValue({ data: { _hid: RECORD } });
    const server = serve();
    renderPage(server.client);
    fireEvent.click(await screen.findByText("submit"));
    await waitFor(() => expect(vi.mocked(axios.put)).toHaveBeenCalled());
    // The save reloads the record itself.
    await settle();
    return server;
}

beforeEach(() => {
    socket.clear();
    typed.value = false;
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe("FormSection and the update events around its own save", () => {
    it("changes nothing on the echo of its own save", async () => {
        const { requests } = await saved();
        const before = reads(requests);
        emitEvents(socket, contentEvent("update", RECORD));
        await settle();
        expect(reads(requests)).toBe(before);
        expect(screen.queryByText(WARNING)).toBeNull();
    });

    it("takes over a write that followed the save, like a workflow's, when nothing was typed since", async () => {
        const { requests } = await saved();
        emitEvents(socket, contentEvent("update", RECORD));
        await settle();
        const before = reads(requests);
        emitEvents(socket, contentEvent("update", RECORD));
        await settle();
        expect(reads(requests)).toBe(before + 1);
        expect(screen.queryByText(WARNING)).toBeNull();
    });

    it("stays quiet about a write that followed the save while the user types on", async () => {
        const { requests } = await saved();
        emitEvents(socket, contentEvent("update", RECORD));
        await settle();
        typed.value = true;
        const before = reads(requests);
        emitEvents(socket, contentEvent("update", RECORD));
        await settle();
        expect(reads(requests)).toBe(before);
        expect(screen.queryByText(WARNING)).toBeNull();
    });

    it("takes over somebody else's write silently when nothing was typed, and warns when something was", async () => {
        const server = serve();
        renderPage(server.client);
        await screen.findByText("submit");
        await settle();
        const before = reads(server.requests);
        emitEvents(socket, contentEvent("update", RECORD));
        await settle();
        expect(reads(server.requests)).toBe(before + 1);
        expect(screen.queryByText(WARNING)).toBeNull();

        typed.value = true;
        emitEvents(socket, contentEvent("update", RECORD));
        await settle();
        expect(await screen.findByText(WARNING)).toBeTruthy();
    });
});
