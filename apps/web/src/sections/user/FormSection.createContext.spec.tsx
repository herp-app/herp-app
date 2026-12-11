import type { IForm } from "herp-types";
import type { QueryClient } from "@tanstack/react-query";
import type { FakeSocketListener } from "../../../test/util/contentPathServer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import { MemoryRouter } from "react-router-dom";
import {
    BUNDLE_LIST, INQUIRY_ENTITY, INQUIRY_PATH, ORDERMANAGEMENT_HID, inquiryHid, servePaths,
} from "../../../test/util/contentPathServer";

/**
 * @file Tests the `contentId` a form page offers the elements of its layout. A create form has no
 * record: an element filtered by `{{context(contentId:/contentId)}}` (the variants of a product on
 * the product form) waits, and that wait is no configuration mistake, so the system log stays
 * empty. The `contentId` of an outer scope (the root, which follows the focused tab of a split)
 * does not reach it. An edit form gives its record.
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
// The form is one layout element: a list filtered by the record of the form, like the variants
// view on the product form. It shows its gate and the filter it would send.
vi.mock("../../components/forms/Form", async () => {
    const { default: useMergedViewFilter } = await import("../../components/views/useMergedViewFilter");
    const viewFilter = JSON.stringify({
        _hid: "",
        fields: { product: { $in: ["{{context(contentId:/contentId;defaultValue:Could not resolve contentId:/contentId )}}"] } },
    });
    function RecordFilteredList() {
        const { gate, filter } = useMergedViewFilter({ viewFilter, requestPath: "content/masterdata/productVariant", diagnostic: "Variants" });
        const state = { blocked: gate.blocked, stalled: gate.stalled, waitingFor: gate.waitingFor, filter: gate.blocked ? undefined : filter };
        return <span data-testid="list">{JSON.stringify(state)}</span>;
    }
    return { default: () => <RecordFilteredList /> };
});

const { DataContextProvider } = await import("../../app/dataContext/DataContext");
const { SystemLogMessagesProvider, useSystemLogMessagesState } = await import("../../components/systemLogMessages/SystemLogMessagesContext");
const { CONTEXT_WAIT_GRACE_MS } = await import("../../app/dataContext/useContextRequestGate");
const { default: FormSection } = await import("./FormSection");

/** Shows the messages of the system log. */
function LogProbe() {
    const { messages } = useSystemLogMessagesState();
    return <span data-testid="log">{JSON.stringify(messages.map(({ message }) => message))}</span>;
}

const FORM_HID = "Form.6179165c20b32aa362bfba91";
const MENU_FORM = { _hid: FORM_HID, type: "form" as const, bundle: ORDERMANAGEMENT_HID, name: "inquiry", label: "Inquiry", entity: String(INQUIRY_ENTITY._hid) };
const FORM: IForm = {
    _hid: FORM_HID, type: "form", bundle: ORDERMANAGEMENT_HID, name: "inquiry", label: "Inquiry",
    entity: INQUIRY_ENTITY, layouts: [],
} as unknown as IForm;
const RECORD = inquiryHid(6);
const OTHER_RECORD = inquiryHid(7);

/** Serves the form, the record and /bundles. */
function serve() {
    return servePaths((path) => {
        if (path === `/forms/${FORM_HID}`) return FORM;
        if (path === "/bundles") return BUNDLE_LIST;
        if (path === `${INQUIRY_PATH}/${RECORD}`) return { _hid: RECORD, title: "Old" };
        return undefined;
    });
}

/** Renders the page in a tab, as an edit of `contentId` when it is given. `rootContentId` is what
 *  the root publishes, like the record of another tab that has the focus. */
function renderPage(client: QueryClient, options: { contentId?: string; rootContentId?: string } = {}) {
    const { contentId, rootContentId } = options;
    const tabData = contentId ? {
        action: { values: { _hid: "", edit: {} }, schema: {} },
        contentId: { values: { _hid: "", contentId }, schema: {} },
    } : undefined;
    const rootData = rootContentId ? { contentId: { values: { _hid: "", contentId: rootContentId }, schema: {} } } : undefined;
    return render(
        <QueryClientProvider client={client}>
            <Provider store={createStore()}>
                <MemoryRouter>
                    <SystemLogMessagesProvider>
                        <DataContextProvider contextName="root" initialData={rootData}>
                            <DataContextProvider contextName="tab" initialData={tabData}>
                                <FormSection form={MENU_FORM} />
                            </DataContextProvider>
                        </DataContextProvider>
                        <LogProbe />
                    </SystemLogMessagesProvider>
                </MemoryRouter>
            </Provider>
        </QueryClientProvider>,
    );
}

type ListState = { blocked: boolean; stalled: boolean; waitingFor: string[]; filter?: unknown };
const listState = (): ListState => JSON.parse(screen.getByTestId("list").textContent ?? "{}") as ListState;
const log = (): string[] => JSON.parse(screen.getByTestId("log").textContent ?? "[]") as string[];

beforeEach(() => socket.clear());
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe("FormSection, the record its layout elements see", () => {
    it("lets an element filtered by the record wait in a create form, without a configuration warning", async () => {
        const { client } = serve();
        renderPage(client);

        await screen.findByTestId("list");
        await waitFor(() => expect(listState().stalled).toBe(true), { timeout: CONTEXT_WAIT_GRACE_MS + 1500 });
        expect(listState().blocked).toBe(true);
        expect(listState().waitingFor).toEqual(["contentId:/contentId"]);
        // A stalled wait would have logged by now (useContextRequestGate logs right on the stall).
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(log()).toEqual([]);
    });

    it("does not let the record of an outer scope reach an element of a create form", async () => {
        const { client } = serve();
        renderPage(client, { rootContentId: OTHER_RECORD });

        await screen.findByTestId("list");
        await waitFor(() => expect(listState().stalled).toBe(true), { timeout: CONTEXT_WAIT_GRACE_MS + 1500 });
        expect(listState().blocked).toBe(true);
        expect(JSON.stringify(listState().filter ?? null)).not.toContain(OTHER_RECORD);
    });

    it("gives the elements of an edit form its record", async () => {
        const { client } = serve();
        renderPage(client, { contentId: RECORD });

        await waitFor(() => expect(listState().blocked).toBe(false));
        expect(JSON.stringify(listState().filter)).toContain(RECORD);
    });
});
