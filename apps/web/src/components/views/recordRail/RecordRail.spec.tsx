import type { IEntity, IForm, IMenu, ISchema, IValues, IView } from "herp-types";
import type { QueryClient } from "@tanstack/react-query";
import type { FormActionChange, FormActionRef, FormActionSubmit } from "../../forms/FormAction";
import type { FakeSocketListener } from "../../../../test/util/contentPathServer";
import { getSchemaValidation } from "../../forms/SchemaValidator";
import type { Ref } from "react";
import type { Mock } from "vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import axios from "axios";
import {
    BUNDLE_LIST, INQUIRY_ENTITY, INQUIRY_PATH, ORDERMANAGEMENT_HID, deferred, inquiryHid, servePaths,
} from "../../../../test/util/contentPathServer";

/**
 * @file Tests the record rail on its own, without a kanban around it. The rail gets the item actions
 * by prop and shows them as the ⋮ menu of the loaded record. It does not read the actions of a
 * kanban view. A calendar shows records of several sources, each with its own form. So the rail
 * follows a form that changes from one record to the next: the new form gets the new record, the
 * rail key and the save path of the new form. Another record starts a fresh rail. Nothing of the
 * record before stays, and a save that still waits is cleared. The same record in another form
 * keeps its rail, as the kanban always did, so a change that waits still saves. The rail follows a
 * rail place and item actions that change while the record stays open. Its title "Edit" is
 * translated. The save status says "Saving changes" until the api answers with the record. The ⋮
 * menu is small, as the menu of an entry. While the record loads, the section "Edit" has the id of
 * the page section, the same id it has once the form is there. A save sends only the fields the
 * person changed, also when the check of the form turned a date field into a Date. In the preview of
 * the view designer the rail is read only: its controls are off and it saves nothing.
 */

/** What the test reads from the form. It keeps the handlers of the last render and a spy for a save. */
type FormProbe = {
    onChange?: FormActionChange;
    onSubmit?: FormActionSubmit;
    saved: Mock<() => void>;
};

const socket = vi.hoisted(() => new Set<FakeSocketListener>());
const rail = vi.hoisted(() => ({ place: null as HTMLElement | null }));
const form = vi.hoisted((): FormProbe => ({ saved: vi.fn<() => void>() }));
// A test can mark translated text with a prefix. Without one the text stays as it is.
const translation = vi.hoisted(() => ({ prefix: "" }));
// useT gives the same function on every render, as the real one does. A new function on each
// render would run every memo again and hide a missing dependency.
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
}));
// The form keeps its handlers for the test. It shows what it got, what its page host offers it,
// and the contentId of its data context.
vi.mock("../../forms/Form", async () => {
    const { useImperativeHandle } = await import("react");
    const { usePageAreaTargets } = await import("../../../ui/section/PageAreaTargetContext");
    const { useDataContextById } = await import("../../../app/dataContext/DataContext");
    return {
        default: (props: { hid?: string; schema?: ISchema; values?: IValues; onChange?: FormActionChange; onSubmit?: FormActionSubmit; actionRef?: Ref<FormActionRef> }) => {
            form.onChange = props.onChange;
            form.onSubmit = props.onSubmit;
            useImperativeHandle(props.actionRef, () => ({
                saved: () => { form.saved(); },
                validate: () => undefined,
                validateSync: () => [],
                hasUserEdits: () => false,
            }));
            const targets = usePageAreaTargets();
            const context = useDataContextById<IValues>("contentId");
            return <div
                data-testid="form"
                data-hid={props.hid}
                data-schema={Object.keys(props.schema ?? {}).join(",")}
                data-record={String(props.values?._hid)}
                data-content-id={String(context?.contentId)}
                data-place={targets?.sidebarRail === rail.place ? "rail" : "none"}
                data-title={targets?.railPage?.title}
                data-key={targets?.railPage?.storageKey}
                data-disabled={String(!!targets?.disabled)}
            >
                <div data-testid="header">{targets?.railPage?.header}</div>
                <div data-testid="action">{targets?.railPage?.action}</div>
            </div>;
        },
    };
});
// The menu of the item actions shows which actions it got, which record it acts on and its size.
vi.mock("../kanban/ViewKanbanItemActions", () => ({
    default: ({ actions, item, size }: { actions?: IMenu[]; item: IValues; size?: string }) => <span
        data-testid="menu"
        data-actions={(actions ?? []).map((action) => action.label).join(",")}
        data-hid={item._hid}
        data-size={size}
    />,
}));

const { DataContextProvider } = await import("../../../app/dataContext/DataContext");
const { setSidebarRailCollapsedAtom, sidebarRailOpenSectionAtom } = await import("../../../app/AppContext");
const { SIDEBAR_RAIL_PAGE_SECTION } = await import("../../layout/LayoutSidebarRail");
const { viewConfigAtom } = await import("../ViewContext");
const { default: RecordRail } = await import("./RecordRail");

const SHOW = { _hid: "Menu.6179165c20b32aa362bfbf01", label: "Show", action: { display: { _hid: "Display.6179165c20b32aa362bfbf02" } } } as unknown as IMenu;
const CARD_ACTION = { _hid: "Menu.6179165c20b32aa362bfbf03", label: "Card action", action: { display: { _hid: "Display.6179165c20b32aa362bfbf04" } } } as unknown as IMenu;

const INQUIRY_LAYOUT_HID = "Layout.6179165c20b32aa362bfbf06";
const INQUIRY_FORM: IForm = {
    _hid: "Form.6179165c20b32aa362bfbf05", type: "form", bundle: ORDERMANAGEMENT_HID, name: "inquiry", label: "Inquiry",
    entity: INQUIRY_ENTITY,
    layouts: [{ layout: { _hid: INQUIRY_LAYOUT_HID, type: "layout", root: { id: "root", layout: "stack", elements: [] } }, slots: [] }],
} as unknown as IForm;
const INQUIRY = { ...INQUIRY_ENTITY, fields: { title: { _hid: "", name: "title", fieldType: "string" } } } as unknown as IEntity;
const INQUIRY_RECORD = inquiryHid(0xf07);
const OTHER_INQUIRY_RECORD = "Content__ordermanagement__inquiry.6b046edfd48e3cb8f067c588";

// A second form of the inquiries, with its own layout. The view may get it while a record is open.
const INQUIRY_BOARD_LAYOUT_HID = "Layout.6b046edeb658ffec77278dac";
const INQUIRY_BOARD_FORM: IForm = {
    _hid: "Form.6b046edea71a3e9b07abfac5", type: "form", bundle: ORDERMANAGEMENT_HID, name: "inquiryBoard", label: "Inquiry board",
    entity: INQUIRY_ENTITY,
    layouts: [{ layout: { _hid: INQUIRY_BOARD_LAYOUT_HID, type: "layout", root: { id: "root", layout: "stack", elements: [] } }, slots: [] }],
} as unknown as IForm;

// A record of another source: a contact of the crm bundle, in its own form with its own layout.
const CONTACT: IEntity = {
    _hid: "Entity.6179165c20b32aa362bfbf08", type: "entity", bundle: BUNDLE_LIST.data[1]._hid, name: "contact", label: "Contact",
    fields: { name: { _hid: "", name: "name", fieldType: "string" } },
} as unknown as IEntity;
const CONTACT_LAYOUT_HID = "Layout.6179165c20b32aa362bfbf09";
const CONTACT_FORM: IForm = {
    _hid: "Form.6179165c20b32aa362bfbf0a", type: "form", bundle: BUNDLE_LIST.data[1]._hid, name: "contact", label: "Contact",
    entity: CONTACT,
    layouts: [{ layout: { _hid: CONTACT_LAYOUT_HID, type: "layout", root: { id: "root", layout: "stack", elements: [] } }, slots: [] }],
} as unknown as IForm;
const CONTACT_PATH = "/content/crm/contact";
const CONTACT_RECORD = "Content__crm__contact.6179165c20b32aa362bfbf0b";

/** A kanban view with its own card actions. The rail must not take them. */
const KANBAN_VIEW: IView = {
    _hid: "View.6179165c20b32aa362bfbf0c", type: "view", bundle: ORDERMANAGEMENT_HID, name: "board", label: "Board",
    entity: INQUIRY_ENTITY,
    viewType: { kanban: { _hid: "", itemActions: [CARD_ACTION] } },
} as unknown as IView;

/** Serves the records. `inquiry` answers the first inquiry, so a test can let it wait. */
function serve(inquiry: () => unknown = () => ({ _hid: INQUIRY_RECORD, title: "Old" })) {
    return servePaths((path) => {
        if (path === "/bundles") return BUNDLE_LIST;
        if (path === `${INQUIRY_PATH}/${INQUIRY_RECORD}`) return inquiry();
        if (path === `${INQUIRY_PATH}/${OTHER_INQUIRY_RECORD}`) return { _hid: OTHER_INQUIRY_RECORD, title: "Other" };
        if (path === `${CONTACT_PATH}/${CONTACT_RECORD}`) return { _hid: CONTACT_RECORD, name: "Ada" };
        return undefined;
    });
}

/** What the rail shows: the record and its form, entity and actions. */
type Shown = {
    form: IForm;
    entity: IEntity;
    contentId: string;
    itemActions?: IMenu[];
    /** The place of the rail. The test's place when it is left out. */
    target?: HTMLElement | null;
    /** The rail shows the record but saves nothing, as in the preview of the view designer. */
    readOnly?: boolean;
};

const INQUIRY_SHOWN: Shown = { form: INQUIRY_FORM, entity: INQUIRY, contentId: INQUIRY_RECORD };
const CONTACT_SHOWN: Shown = { form: CONTACT_FORM, entity: CONTACT, contentId: CONTACT_RECORD };

/** Renders the rail alone, with no view around it. `show` gives it the next record. */
function renderRail(client: QueryClient, shown: Shown, store: ReturnType<typeof createStore> = createStore()) {
    const ui = (next: Shown) => <QueryClientProvider client={client}>
        <Provider store={store}>
            <DataContextProvider contextName="root">
                <RecordRail
                    form={next.form}
                    entity={next.entity}
                    contentId={next.contentId}
                    target={next.target !== undefined ? next.target : rail.place}
                    itemActions={next.itemActions}
                    {...(next.readOnly ? { readOnly: true } : {})}
                />
            </DataContextProvider>
        </Provider>
    </QueryClientProvider>;
    const result = render(ui(shown));
    return { ...result, show: (next: Shown) => result.rerender(ui(next)) };
}

const header = (): string => screen.getByTestId("header").textContent ?? "";

/** The calls that wrote content. The translations report missing keys with a post, too. */
const contentCalls = (calls: ReadonlyArray<ReadonlyArray<unknown>>): ReadonlyArray<ReadonlyArray<unknown>> =>
    calls.filter(([url]) => String(url).includes("/content/"));

beforeEach(() => {
    socket.clear();
    form.saved = vi.fn<() => void>();
    form.onChange = undefined;
    form.onSubmit = undefined;
    rail.place = document.createElement("div");
    document.body.appendChild(rail.place);
});
afterEach(() => {
    cleanup();
    rail.place?.remove();
    translation.prefix = "";
    // Restore the spies first. A spy on a fake timer would bring the fake back after useRealTimers.
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe("RecordRail", () => {
    it("shows the record in its form as the section Edit of the rail, without a view around it", async () => {
        renderRail(serve().client, INQUIRY_SHOWN);
        const shown = await screen.findByTestId("form");
        expect(shown.getAttribute("data-place")).toBe("rail");
        expect(shown.getAttribute("data-title")).toBe("Edit");
        expect(shown.getAttribute("data-record")).toBe(INQUIRY_RECORD);
    });

    it("offers the item actions it gets as the ⋮ menu of the loaded record", async () => {
        renderRail(serve().client, { ...INQUIRY_SHOWN, itemActions: [SHOW] });
        await screen.findByTestId("form");
        const menu = screen.getByTestId("action").querySelector("[data-testid='menu']");
        expect(menu?.getAttribute("data-actions")).toBe("Show");
        expect(menu?.getAttribute("data-hid")).toBe(INQUIRY_RECORD);
        // Small, as the ⋮ menu of an entry in the view.
        expect(menu?.getAttribute("data-size")).toBe("small");
    });

    it("has no menu without item actions, also inside a kanban view with card actions", async () => {
        const store = createStore();
        store.set(viewConfigAtom, KANBAN_VIEW);
        const first = renderRail(serve().client, INQUIRY_SHOWN, store);
        await screen.findByTestId("form");
        expect(screen.getByTestId("action").firstElementChild).toBeNull();
        first.unmount();

        renderRail(serve().client, { ...INQUIRY_SHOWN, itemActions: [] }, store);
        await screen.findByTestId("form");
        expect(screen.getByTestId("action").firstElementChild).toBeNull();
    });

    it("follows a form that changes with the record: the new form, its rail key and its save path", async () => {
        const put = vi.spyOn(axios, "put").mockResolvedValue({ data: { _hid: CONTACT_RECORD } });
        const { show } = renderRail(serve().client, { ...INQUIRY_SHOWN, itemActions: [SHOW] });
        expect((await screen.findByTestId("form")).getAttribute("data-hid")).toBe(INQUIRY_FORM._hid);

        show({ ...CONTACT_SHOWN, itemActions: [SHOW] });
        await waitFor(() => expect(screen.getByTestId("form").getAttribute("data-hid")).toBe(CONTACT_FORM._hid));
        const shown = screen.getByTestId("form");
        expect(shown.getAttribute("data-schema")).toBe("name");
        expect(shown.getAttribute("data-record")).toBe(CONTACT_RECORD);
        expect(shown.getAttribute("data-content-id")).toBe(CONTACT_RECORD);
        expect(shown.getAttribute("data-key")).toBe(CONTACT_LAYOUT_HID);
        expect(screen.getByTestId("menu").getAttribute("data-hid")).toBe(CONTACT_RECORD);

        await act(async () => { await form.onSubmit?.({ _hid: CONTACT_RECORD, name: "Grace" }, () => undefined); });
        expect(contentCalls(put.mock.calls)).toEqual([[`/api${CONTACT_PATH}/${CONTACT_RECORD}`, { name: "Grace" }]]);
    });

    it("starts fresh for the record of another form: no save status and no save left from the record before", async () => {
        const { show } = renderRail(serve().client, INQUIRY_SHOWN);
        await screen.findByTestId("form");
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        act(() => { form.onChange?.({ _hid: INQUIRY_RECORD, title: "New" }); });
        expect(header()).toContain("Edited");

        // The next record comes before the change of the first one is saved.
        show(CONTACT_SHOWN);
        await act(async () => { await vi.advanceTimersByTimeAsync(50); });
        expect(screen.getByTestId("form").getAttribute("data-hid")).toBe(CONTACT_FORM._hid);
        expect(header()).toBe("");

        await act(async () => { await vi.advanceTimersByTimeAsync(1200); });
        expect(form.saved).not.toHaveBeenCalled();
    });

    it("starts fresh for another record in the same form: no save status and no save left from the record before", async () => {
        // A planner shows many entries in one form. The person edits one entry and then picks the next.
        const { show } = renderRail(serve().client, INQUIRY_SHOWN);
        await screen.findByTestId("form");
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        act(() => { form.onChange?.({ _hid: INQUIRY_RECORD, title: "New" }); });
        expect(header()).toContain("Edited");

        show({ ...INQUIRY_SHOWN, contentId: OTHER_INQUIRY_RECORD });
        await act(async () => { await vi.advanceTimersByTimeAsync(50); });
        expect(screen.getByTestId("form").getAttribute("data-record")).toBe(OTHER_INQUIRY_RECORD);
        expect(header()).toBe("");

        await act(async () => { await vi.advanceTimersByTimeAsync(1200); });
        expect(form.saved).not.toHaveBeenCalled();
    });

    it("keeps the rail for the same record in another form, as the kanban always did: a change that waits still saves", async () => {
        const { show } = renderRail(serve().client, INQUIRY_SHOWN);
        await screen.findByTestId("form");
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        act(() => { form.onChange?.({ _hid: INQUIRY_RECORD, title: "New" }); });
        // The view gets another form for its records while the record is open.
        show({ ...INQUIRY_SHOWN, form: INQUIRY_BOARD_FORM });
        const shown = screen.getByTestId("form");
        expect(shown.getAttribute("data-hid")).toBe(INQUIRY_BOARD_FORM._hid);
        expect(shown.getAttribute("data-key")).toBe(INQUIRY_BOARD_LAYOUT_HID);
        expect(header()).toContain("Edited");

        act(() => { vi.advanceTimersByTime(1200); });
        expect(form.saved).toHaveBeenCalledTimes(1);
    });

    it("clears the save that still waits when the rail goes", async () => {
        const { unmount } = renderRail(serve().client, INQUIRY_SHOWN);
        await screen.findByTestId("form");
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const startTimer = vi.spyOn(globalThis, "setTimeout");
        const stopTimer = vi.spyOn(globalThis, "clearTimeout");

        act(() => { form.onChange?.({ _hid: INQUIRY_RECORD, title: "New" }); });
        // The save waits 1.2 seconds. The cache starts timers of its own when the rail goes, so
        // the test watches the save's timer alone.
        const saveCall = startTimer.mock.calls.findIndex(([, delay]) => delay === 1200);
        const saveTimer: unknown = startTimer.mock.results[saveCall]?.value;
        expect(saveTimer).toBeDefined();

        unmount();
        expect(stopTimer).toHaveBeenCalledWith(saveTimer);
    });

    it("hands the form the rail place that attaches after the record is there", async () => {
        const { show } = renderRail(serve().client, { ...INQUIRY_SHOWN, target: null });
        expect((await screen.findByTestId("form")).getAttribute("data-place")).toBe("none");

        show(INQUIRY_SHOWN);
        expect(screen.getByTestId("form").getAttribute("data-place")).toBe("rail");
    });

    it("follows item actions that change while the same record stays open", async () => {
        const { show } = renderRail(serve().client, { ...INQUIRY_SHOWN, itemActions: [SHOW] });
        await screen.findByTestId("form");
        expect(screen.getByTestId("menu").getAttribute("data-actions")).toBe("Show");

        show({ ...INQUIRY_SHOWN, itemActions: [SHOW, CARD_ACTION] });
        expect(screen.getByTestId("menu").getAttribute("data-actions")).toBe("Show,Card action");
    });

    it("translates the title Edit, while the record loads and once it is there", async () => {
        translation.prefix = "de:";
        const record = deferred<unknown>();
        const { client, requests } = serve(() => record.promise);
        renderRail(client, INQUIRY_SHOWN);
        await waitFor(() => expect(requests).toContain(`${INQUIRY_PATH}/${INQUIRY_RECORD}`));
        expect(screen.queryByTestId("form")).toBeNull();
        expect((rail.place as HTMLElement).textContent).toContain("de:Edit");

        await act(async () => { record.resolve({ _hid: INQUIRY_RECORD, title: "Old" }); });
        expect((await screen.findByTestId("form")).getAttribute("data-title")).toBe("de:Edit");
    });

    it("gives the section Edit the id of the page section while the record loads", async () => {
        // The rail is the strip, so its icon can be pressed. The pressed section is remembered by its id.
        const store = createStore();
        store.set(setSidebarRailCollapsedAtom, { key: INQUIRY_LAYOUT_HID, collapsed: true });
        const record = deferred<unknown>();
        const { client, requests } = serve(() => record.promise);
        renderRail(client, INQUIRY_SHOWN, store);
        await waitFor(() => expect(requests).toContain(`${INQUIRY_PATH}/${INQUIRY_RECORD}`));
        expect(screen.queryByTestId("form")).toBeNull();

        // An icon is its ligature text. The strip of a rail that can open has the button "first_page" before it.
        const strip = Array.from((rail.place as HTMLElement).querySelectorAll("button")).filter((button) => !button.closest("[hidden]"));
        expect(strip.map((button) => button.textContent)).toEqual(["first_page", "edit"]);
        act(() => { fireEvent.click(strip[1]); });
        expect(store.get(sidebarRailOpenSectionAtom)[INQUIRY_LAYOUT_HID]).toBe(SIDEBAR_RAIL_PAGE_SECTION);
    });

    it("keeps saying Saving changes when the api answers without the record's _hid, as the kanban did", async () => {
        vi.spyOn(axios, "put").mockResolvedValue({ data: {} });
        renderRail(serve().client, INQUIRY_SHOWN);
        await screen.findByTestId("form");

        await act(async () => { await form.onSubmit?.({ _hid: INQUIRY_RECORD, title: "New" }, () => undefined); });
        expect(header()).toContain("Saving changes");
    });
});

describe("RecordRail save", () => {
    const INQUIRY_KEY = `${INQUIRY_PATH}/${INQUIRY_RECORD}`;
    const loaded = { _hid: INQUIRY_RECORD, title: "Old", day: "2026-11-23", rank: 2, pinned: false, note: "n" };

    it("is open for changes outside the preview of the view designer", async () => {
        renderRail(serve(() => loaded).client, INQUIRY_SHOWN);
        expect((await screen.findByTestId("form")).getAttribute("data-disabled")).toBe("false");
    });

    it("is locked in the preview of the view designer: its controls are off and nothing is saved", async () => {
        const put = vi.spyOn(axios, "put").mockResolvedValue({ data: { _hid: INQUIRY_RECORD } });
        vi.useFakeTimers({ shouldAdvanceTime: true });
        renderRail(serve(() => loaded).client, { ...INQUIRY_SHOWN, readOnly: true });
        const shown = await screen.findByTestId("form");
        expect(shown.getAttribute("data-disabled")).toBe("true");

        act(() => { form.onChange?.({ ...loaded, title: "New" }); });
        await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
        expect(form.saved).not.toHaveBeenCalled();

        await act(async () => { await form.onSubmit?.({ ...loaded, title: "New" }, () => undefined); });
        expect(contentCalls(put.mock.calls)).toEqual([]);
        expect(header()).not.toContain("Saving");
    });

    it("marks the field of a refused value and fails the save", async () => {
        const refusal = { response: { data: { name: "ValidationError", type: "string", path: ["title"], message: "m", schemaName: "s", errorText: "Too long" } } };
        vi.spyOn(axios, "put").mockRejectedValue(refusal);
        renderRail(serve(() => loaded).client, INQUIRY_SHOWN);
        await screen.findByTestId("form");
        const dispatch = vi.fn();

        let failed: unknown;
        await act(async () => {
            try {
                await form.onSubmit?.({ ...loaded, title: "New" }, dispatch);
            } catch (error) {
                failed = error;
            }
        });
        expect(failed).toBe(refusal);
        expect(dispatch.mock.calls).toEqual([
            [{ type: "SHOW_ERROR", fieldPath: ["title"] }],
            [{ type: "SET_ERROR", fieldPath: ["title"], error: "Too long" }],
        ]);
    });

    it("sends a field the person emptied as null", async () => {
        const put = vi.spyOn(axios, "put").mockResolvedValue({ data: { _hid: INQUIRY_RECORD } });
        renderRail(serve(() => loaded).client, INQUIRY_SHOWN);
        await screen.findByTestId("form");

        await act(async () => { await form.onSubmit?.({ ...loaded, note: null } as unknown as IValues, () => undefined); });
        expect(contentCalls(put.mock.calls)).toEqual([[`/api${INQUIRY_KEY}`, { note: null }]]);
    });

    it("sends only the fields the person changed, not the old values of fields that changed outside the form", async () => {
        // A planner drop moved the open card. The form keeps the values it started with.
        const put = vi.spyOn(axios, "put").mockResolvedValue({ data: { _hid: INQUIRY_RECORD } });
        const { client } = serve(() => loaded);
        renderRail(client, INQUIRY_SHOWN);
        await screen.findByTestId("form");
        act(() => { client.setQueryData([INQUIRY_KEY], { ...loaded, day: "2026-11-25", rank: 1.5, pinned: true }); });

        await act(async () => { await form.onSubmit?.({ ...loaded, title: "New" }, () => undefined); });
        expect(contentCalls(put.mock.calls)).toEqual([[`/api${INQUIRY_KEY}`, { title: "New" }]]);
    });

    it("does not send back the old moment of a date field that changed outside the form", async () => {
        // The form checks its values before it saves, and the check turns a date field into a Date.
        const put = vi.spyOn(axios, "put").mockResolvedValue({ data: { _hid: INQUIRY_RECORD } });
        const timed = { _hid: INQUIRY_RECORD, title: "Old", plannedAt: "2026-11-23T08:00:00.000Z" };
        const schema = {
            title: { name: "title", fieldType: "string", optional: true },
            plannedAt: { name: "plannedAt", fieldType: "date", optional: true },
        } as unknown as ISchema;
        const { client } = serve(() => timed);
        renderRail(client, INQUIRY_SHOWN);
        await screen.findByTestId("form");
        act(() => { client.setQueryData([INQUIRY_KEY], { ...timed, plannedAt: "2026-11-25T08:00:00.000Z" }); });

        const checked = await getSchemaValidation(schema).validate({ ...timed, title: "New" }, { abortEarly: false });
        await act(async () => { await form.onSubmit?.(checked as IValues, () => undefined); });
        expect(contentCalls(put.mock.calls)).toEqual([[`/api${INQUIRY_KEY}`, { title: "New" }]]);
    });

    it("compares a later save with what the rail saved before", async () => {
        const put = vi.spyOn(axios, "put").mockResolvedValue({ data: { _hid: INQUIRY_RECORD } });
        renderRail(serve(() => loaded).client, INQUIRY_SHOWN);
        await screen.findByTestId("form");

        await act(async () => { await form.onSubmit?.({ ...loaded, title: "New" }, () => undefined); });
        await act(async () => { await form.onSubmit?.({ ...loaded, title: "New", note: "more" }, () => undefined); });
        expect(contentCalls(put.mock.calls)).toEqual([
            [`/api${INQUIRY_KEY}`, { title: "New" }],
            [`/api${INQUIRY_KEY}`, { note: "more" }],
        ]);
    });

    it("compares nested values as a whole and sends the whole field", async () => {
        const put = vi.spyOn(axios, "put").mockResolvedValue({ data: { _hid: INQUIRY_RECORD } });
        const nested = { ...loaded, address: { street: "A", city: "B" }, tags: ["x"] };
        renderRail(serve(() => nested).client, INQUIRY_SHOWN);
        await screen.findByTestId("form");

        await act(async () => {
            await form.onSubmit?.({ ...nested, address: { street: "A", city: "B" }, tags: ["x", "y"] } as unknown as IValues, () => undefined);
        });
        expect(contentCalls(put.mock.calls)).toEqual([[`/api${INQUIRY_KEY}`, { tags: ["x", "y"] }]]);
    });

    it("sends nothing when no field changed, and says saved", async () => {
        const put = vi.spyOn(axios, "put").mockResolvedValue({ data: { _hid: INQUIRY_RECORD } });
        renderRail(serve(() => loaded).client, INQUIRY_SHOWN);
        await screen.findByTestId("form");
        act(() => { form.onChange?.({ ...loaded }); });
        expect(header()).toContain("Edited");

        await act(async () => { await form.onSubmit?.({ ...loaded }, () => undefined); });
        expect(contentCalls(put.mock.calls)).toEqual([]);
        expect(header()).not.toContain("Edited");
        expect(header()).not.toContain("Saving changes");
    });
});
