import type { IForm, IMenu, ISchema, IValues } from "herp-types";
import type { QueryClient } from "@tanstack/react-query";
import type { FormActionRef, FormActionSubmit } from "../../forms/FormAction";
import type { FakeSocketListener } from "../../../../test/util/contentPathServer";
import type { ComponentProps, Ref } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import { MemoryRouter } from "react-router-dom";
import axios from "axios";
import { BUNDLE_LIST, INQUIRY_ENTITY, INQUIRY_PATH, ORDERMANAGEMENT_HID, inquiryHid, servePaths } from "../../../../test/util/contentPathServer";

/**
 * @file Tests the create form of a view in its sidebar rail. A click on a free slot of a calendar
 * opens it. The rail shows the title of the create menu and a close button, and the form of the
 * menu with the values of the slot. They win over the menu's own prefill. Another slot starts the
 * form again with its values. The save is a button. After the save the host gets the hid of the
 * new record, and the tab is not promoted. A record the user may not read is told to the host on
 * its own. The record of the page the view sits on does not reach the form. A refused value of the
 * menu's prefill drops only itself, not the slot. The close button cancels. Only a menu whose action
 * links a form can create in the rail.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());
const rail = vi.hoisted(() => ({ place: null as HTMLElement | null }));
const tab = vi.hoisted(() => ({ promoteToEdit: vi.fn<(formHid: string, contentId: string) => void>() }));
// What the test reads from the form: its handler, and how often it mounted.
const form = vi.hoisted(() => ({ onSubmit: undefined as FormActionSubmit | undefined, mounts: 0 }));
// A test can mark translated text with a prefix. Without one the text stays as it is.
const translation = vi.hoisted(() => ({ prefix: "" }));
const translate = vi.hoisted(() => (text: string): string => translation.prefix + text);

vi.mock("../../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});
vi.mock("../../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: translate,
    useT: () => translate,
    // The prefill of the menu is resolved with the translations.
    getTranslations: () => ({}),
    reportMissingTranslationKey: () => undefined,
}));
vi.mock("../../../app/tabs/useTabNavigate", () => ({
    default: () => ({ backOne: () => undefined, promoteToEdit: tab.promoteToEdit }),
}));
// The form shows the values it starts with, and the record a layout element of it (a timeline)
// would take from the data context. Its save submits the values, as the save button of the page
// asks it to.
vi.mock("../../forms/Form", async () => {
    const { useEffect, useImperativeHandle } = await import("react");
    const { useDataContextById } = await import("../../../app/dataContext/DataContext");
    return {
        default: (props: { hid?: string; values?: IValues; onSubmit?: FormActionSubmit; actionRef?: Ref<FormActionRef> }) => {
            const hostRecord = useDataContextById<{ _hid: string; contentId: string }>("contentId")?.contentId;
            form.onSubmit = props.onSubmit;
            useEffect(() => { form.mounts += 1; }, []);
            useImperativeHandle(props.actionRef, () => ({
                saved: (callback?: (success: boolean) => void) => {
                    void props.onSubmit?.(props.values ?? { _hid: "" }, () => undefined)
                        .then(() => callback?.(true), () => callback?.(false));
                },
                validate: () => undefined,
                validateSync: () => [],
                hasUserEdits: () => false,
            }));
            const { _hid: _ignored, ...shown } = props.values ?? { _hid: "" };
            return <div data-testid="form" data-hid={props.hid} data-host={hostRecord ?? "none"} data-values={JSON.stringify(shown)} />;
        },
    };
});

const { DataContextProvider } = await import("../../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../../systemLogMessages/SystemLogMessagesContext");
const { default: RecordRailCreate, canCreateInRail } = await import("./RecordRailCreate");

const FORM_HID = "Form.6179165c20b32aa362bfbc01";
const SCHEMA = {
    title: { name: "title", fieldType: "string", optional: true },
    start: { name: "start", fieldType: "string", optional: true },
    end: { name: "end", fieldType: "string", optional: true },
    count: { name: "count", fieldType: "number", optional: true },
} as unknown as ISchema;
const FORM: IForm = {
    _hid: FORM_HID, type: "form", bundle: ORDERMANAGEMENT_HID, name: "appointment", label: "Appointment",
    entity: { ...INQUIRY_ENTITY, fields: SCHEMA }, layouts: [],
} as unknown as IForm;
const LINK = { _hid: FORM_HID, type: "form", bundle: ORDERMANAGEMENT_HID, name: "appointment", label: "Appointment", entity: String(INQUIRY_ENTITY._hid) };

/** The create action of the view: it links the form and fills the title and a start of its own. */
const CREATE: IMenu = {
    _hid: "Menu.6179165c20b32aa362bfbc02", type: "menu", bundle: ORDERMANAGEMENT_HID, name: "newAppointment",
    label: "New appointment",
    action: { _hid: "", link: LINK },
    prefill: [{ field: "title", source: "Meeting" }, { field: "start", source: "menu start" }],
} as unknown as IMenu;

const SLOT = { _hid: "", start: "2026-11-25T08:00:00.000Z", end: "2026-11-25T09:00:00.000Z" };
const NEXT_SLOT = { _hid: "", start: "2026-11-26T10:00:00.000Z", end: "2026-11-26T11:00:00.000Z" };
const NEW_RECORD = inquiryHid(0xc03);

function serve() {
    return servePaths((path) => {
        if (path === `/forms/${FORM_HID}`) return FORM;
        if (path === "/bundles") return BUNDLE_LIST;
        if (path === `${INQUIRY_PATH}/${NEW_RECORD}`) return { _hid: NEW_RECORD, title: "Meeting" };
        return undefined;
    });
}

type Shown = { menu?: IMenu; prefill?: IValues; onCreated?: (hid: string) => void; onCreatedUnreadable?: () => void; onCancel?: () => void };

/** What the tab around the view holds in its data context. */
type TabData = ComponentProps<typeof DataContextProvider>["initialData"];

/** Renders the create rail alone, inside a tab scope. `show` gives it new props. */
function renderCreate(client: QueryClient, shown: Shown = {}, tabData?: TabData) {
    const store = createStore();
    const ui = (next: Shown) => <QueryClientProvider client={client}>
        <Provider store={store}>
            <MemoryRouter>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <DataContextProvider contextName="tab" initialData={tabData}>
                            <RecordRailCreate
                                menu={next.menu ?? CREATE}
                                prefill={next.prefill ?? SLOT}
                                target={rail.place}
                                onCreated={next.onCreated ?? (() => undefined)}
                                onCreatedUnreadable={next.onCreatedUnreadable}
                                onCancel={next.onCancel ?? (() => undefined)}
                            />
                        </DataContextProvider>
                    </DataContextProvider>
                </SystemLogMessagesProvider>
            </MemoryRouter>
        </Provider>
    </QueryClientProvider>;
    const result = render(ui(shown));
    return { ...result, show: (next: Shown) => result.rerender(ui(next)) };
}

const shownValues = (): IValues => JSON.parse(screen.getByTestId("form").getAttribute("data-values") ?? "{}") as IValues;

/** The calls that wrote content. The translations report missing keys with a post, too. */
const contentCalls = (calls: ReadonlyArray<ReadonlyArray<unknown>>): ReadonlyArray<ReadonlyArray<unknown>> =>
    calls.filter(([url]) => String(url).includes("/content/"));

beforeEach(() => {
    socket.clear();
    tab.promoteToEdit = vi.fn<(formHid: string, contentId: string) => void>();
    form.onSubmit = undefined;
    form.mounts = 0;
    rail.place = document.createElement("div");
    document.body.appendChild(rail.place);
});
afterEach(() => {
    cleanup();
    rail.place?.remove();
    translation.prefix = "";
    vi.restoreAllMocks();
});

describe("RecordRailCreate", () => {
    it("shows the form of the menu in the rail with the values of the slot, which win over the menu's prefill", async () => {
        renderCreate(serve().client);
        const shown = await screen.findByTestId("form");
        expect(rail.place?.contains(shown)).toBe(true);
        expect(shown.getAttribute("data-hid")).toBe(FORM_HID);
        expect(shownValues()).toEqual({ title: "Meeting", start: SLOT.start, end: SLOT.end });
    });

    it("shows the translated title of the menu", async () => {
        translation.prefix = "de:";
        renderCreate(serve().client);
        await screen.findByTestId("form");
        expect(rail.place?.textContent).toContain("de:New appointment");
    });

    it("saves with a button, gives the new hid to the host and does not promote the tab", async () => {
        const post = vi.spyOn(axios, "post").mockResolvedValue({ data: { _hid: NEW_RECORD } });
        const onCreated = vi.fn<(hid: string) => void>();
        renderCreate(serve().client, { onCreated });
        await screen.findByTestId("form");

        fireEvent.click(within(rail.place as HTMLElement).getByRole("button", { name: /Save/ }));
        await waitFor(() => expect(onCreated).toHaveBeenCalledWith(NEW_RECORD));
        expect(contentCalls(post.mock.calls)).toEqual([[`/api${INQUIRY_PATH}`, { title: "Meeting", start: SLOT.start, end: SLOT.end }]]);
        expect(tab.promoteToEdit).not.toHaveBeenCalled();
    });

    it("creates also in a tab that edits a record, and the prefill of the tab does not reach the form", async () => {
        const post = vi.spyOn(axios, "post").mockResolvedValue({ data: { _hid: NEW_RECORD } });
        const onCreated = vi.fn<(hid: string) => void>();
        const withoutPrefill = { ...CREATE, prefill: [] } as unknown as IMenu;
        renderCreate(serve().client, { menu: withoutPrefill, onCreated }, {
            action: { values: { _hid: "", edit: LINK }, schema: {} },
            contentId: { values: { _hid: "", contentId: inquiryHid(0xc07) }, schema: {} },
            prefill: { values: { _hid: "", title: "From the tab" }, schema: {} },
        });
        await screen.findByTestId("form");
        expect(shownValues()).toEqual({ start: SLOT.start, end: SLOT.end });

        fireEvent.click(within(rail.place as HTMLElement).getByRole("button", { name: /Save/ }));
        await waitFor(() => expect(onCreated).toHaveBeenCalledWith(NEW_RECORD));
        expect(contentCalls(post.mock.calls)).toEqual([[`/api${INQUIRY_PATH}`, { start: SLOT.start, end: SLOT.end }]]);
    });

    it("hides the record of the host page from the layout elements of the form", async () => {
        renderCreate(serve().client, {}, {
            contentId: { values: { _hid: "", contentId: inquiryHid(0xc07) }, schema: {} },
        });
        const shown = await screen.findByTestId("form");
        expect(shown.getAttribute("data-host")).toBe("");
    });

    it("keeps the values of the slot when a value of the menu's prefill is refused", async () => {
        const wrongPrefill = { ...CREATE, prefill: [{ field: "title", source: "Meeting" }, { field: "count", source: "not a number" }] } as unknown as IMenu;
        renderCreate(serve().client, { menu: wrongPrefill });
        await screen.findByTestId("form");
        expect(shownValues()).toEqual({ title: "Meeting", start: SLOT.start, end: SLOT.end });
    });

    it("tells the host when the new record may not be read", async () => {
        vi.spyOn(axios, "post").mockResolvedValue({ data: {} });
        const onCreated = vi.fn<(hid: string) => void>();
        const onCreatedUnreadable = vi.fn<() => void>();
        renderCreate(serve().client, { onCreated, onCreatedUnreadable });
        await screen.findByTestId("form");

        fireEvent.click(within(rail.place as HTMLElement).getByRole("button", { name: /Save/ }));
        await waitFor(() => expect(onCreatedUnreadable).toHaveBeenCalledTimes(1));
        expect(onCreated).not.toHaveBeenCalled();
    });

    it("cancels with the close button", async () => {
        const onCancel = vi.fn<() => void>();
        renderCreate(serve().client, { onCancel });
        await screen.findByTestId("form");

        fireEvent.click(within(rail.place as HTMLElement).getByRole("button", { name: "Close" }));
        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it("starts the form again with the values of another slot", async () => {
        const { show } = renderCreate(serve().client);
        await screen.findByTestId("form");
        expect(form.mounts).toBe(1);

        show({ prefill: NEXT_SLOT });
        await waitFor(() => expect(shownValues()).toEqual({ title: "Meeting", start: NEXT_SLOT.start, end: NEXT_SLOT.end }));
        expect(form.mounts).toBe(2);
    });

    it("keeps the form while the same slot comes again", async () => {
        const { show } = renderCreate(serve().client);
        await screen.findByTestId("form");

        show({ prefill: { ...SLOT } });
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
        expect(form.mounts).toBe(1);
    });
});

describe("canCreateInRail", () => {
    const menuWith = (action: IValues): IMenu => ({ ...CREATE, action } as unknown as IMenu);

    it("is true for a menu whose action links a form, as an object or as a hid", () => {
        expect(canCreateInRail(CREATE)).toBe(true);
        expect(canCreateInRail(menuWith({ _hid: "", link: FORM_HID }))).toBe(true);
    });

    it("is false for a link to a view, an edit, a display, a workflow and no menu", () => {
        expect(canCreateInRail(undefined)).toBe(false);
        expect(canCreateInRail(menuWith({ _hid: "", link: { _hid: "View.6179165c20b32aa362bfbc04", type: "view", bundle: "", name: "" } }))).toBe(false);
        expect(canCreateInRail(menuWith({ _hid: "", link: "View.6179165c20b32aa362bfbc04" }))).toBe(false);
        expect(canCreateInRail(menuWith({ _hid: "", edit: LINK }))).toBe(false);
        expect(canCreateInRail(menuWith({ _hid: "", display: { _hid: "Display.6179165c20b32aa362bfbc05", type: "display", bundle: "", name: "" } }))).toBe(false);
        expect(canCreateInRail(menuWith({ _hid: "", workflow: { _hid: "", workflow: "Workflow.6179165c20b32aa362bfbc06" } }))).toBe(false);
    });
});
