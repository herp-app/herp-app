import type { IEntity, IForm, ISchema, IValues, IView } from "herp-types";
import type { QueryClient, QueryFunctionContext } from "@tanstack/react-query";
import type { FakeSocketListener } from "../../../../test/util/contentPathServer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import {
    BUNDLE_LIST, INQUIRY_ENTITY, INQUIRY_PATH, ORDERMANAGEMENT_HID, deferred, inquiryHid, refused, servePaths,
} from "../../../../test/util/contentPathServer";

/**
 * @file Tests that the form of a chosen kanban card lives in the view's sidebar rail: the sidebar
 * hands its form the rail place and asks for the page as the rail's first section "Edit", with the
 * save status as that section's header and the card's actions as a ⋮ menu beside its title, remembered under the hid of the form's layout (or of the
 * form without one). What the form leaves at the place it is mounted takes no room beside the board.
 * While the record loads, and when it no longer exists, the rail is already
 * there with the section "Edit". The form gets the record and the form's configuration, and the
 * chosen record is the contentId of the data context below the sidebar.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());
const rail = vi.hoisted(() => ({ place: null as HTMLElement | null }));
// useT gives the same function on every render, as the real one does. A new function on each
// render would run every memo again and hide a missing dependency.
const translate = vi.hoisted(() => (text: string): string => text);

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
// The form shows what its page host offers it, what it got, and the contentId of its data context.
vi.mock("../../forms/Form", async () => {
    const { usePageAreaTargets } = await import("../../../ui/section/PageAreaTargetContext");
    const { useDataContextById } = await import("../../../app/dataContext/DataContext");
    return {
        default: (props: { showSaveButton?: boolean; appliesOnChange?: boolean; hid?: string; name?: string; schema?: ISchema; layouts?: IForm["layouts"]; values?: IValues }) => {
            const targets = usePageAreaTargets();
            const context = useDataContextById<IValues>("contentId");
            return <div
                data-testid="form"
                data-save-button={String(props.showSaveButton)}
                data-applies-on-change={String(props.appliesOnChange)}
                data-hid={props.hid}
                data-name={props.name}
                data-schema={Object.keys(props.schema ?? {}).join(",")}
                data-layouts={String(props.layouts?.length)}
                data-title-value={String(props.values?.title)}
                data-content-id={String(context?.contentId)}
                data-place={targets?.sidebarRail === rail.place ? "rail" : "none"}
                data-title={targets?.railPage?.title}
                data-icon={targets?.railPage?.icon}
                data-key={targets?.railPage?.storageKey}
            >
                <div data-testid="header">{targets?.railPage?.header}</div>
                <div data-testid="action">{targets?.railPage?.action}</div>
            </div>;
        },
    };
});

const { DataContextProvider } = await import("../../../app/dataContext/DataContext");
const { setSidebarRailCollapsedAtom } = await import("../../../app/AppContext");
const { viewConfigAtom } = await import("../ViewContext");
const { default: ViewKanbanSidebar } = await import("./ViewKanbanSidebar");

const FORM_HID = "Form.6179165c20b32aa362bfbab1";
const LAYOUT_HID = "Layout.6179165c20b32aa362bfbab3";
const FORM: IForm = {
    _hid: FORM_HID, type: "form", bundle: ORDERMANAGEMENT_HID, name: "inquiry", label: "Inquiry",
    entity: INQUIRY_ENTITY, layouts: [],
} as unknown as IForm;
const FORM_WITH_LAYOUT: IForm = {
    ...FORM,
    layouts: [{ layout: { _hid: LAYOUT_HID, type: "layout", root: { id: "root", layout: "stack", elements: [] } }, slots: [] }],
} as unknown as IForm;
const VIEW: IView = {
    _hid: "View.6179165c20b32aa362bfbab2", type: "view", bundle: ORDERMANAGEMENT_HID, name: "board", label: "Board",
    entity: INQUIRY_ENTITY,
    viewType: { kanban: { _hid: "", itemActions: [] } },
} as unknown as IView;
const VIEW_WITH_ACTIONS: IView = {
    ...VIEW,
    viewType: { kanban: { _hid: "", itemActions: [{ _hid: "Menu.6179165c20b32aa362bfbab4", label: "Show", icon: "visibility", action: { display: { _hid: "Display.6179165c20b32aa362bfbab5" } } }] } },
} as unknown as IView;
const RECORD = inquiryHid(8);

function serve(record: (context: QueryFunctionContext) => unknown = () => ({ _hid: RECORD, title: "Old" })) {
    return servePaths((path, context) => {
        if (path === "/bundles") return BUNDLE_LIST;
        if (path === `${INQUIRY_PATH}/${RECORD}`) return record(context);
        return undefined;
    });
}

type RenderOptions = {
    /** The jotai store, to set what a person left the rail in. */
    store?: ReturnType<typeof createStore>;
    entity?: IEntity;
    /** The data of the context around the sidebar. */
    outerContext?: Record<string, { values: IValues; schema: ISchema }>;
};

function renderSidebar(client: QueryClient, form: IForm = FORM, view: IView = VIEW, options: RenderOptions = {}) {
    const store = options.store ?? createStore();
    store.set(viewConfigAtom, view);
    return render(
        <QueryClientProvider client={client}>
            <Provider store={store}>
                <DataContextProvider contextName="root" initialData={options.outerContext}>
                    <ViewKanbanSidebar form={form} entity={options.entity ?? INQUIRY_ENTITY as IEntity} contentId={RECORD} railTarget={rail.place} />
                </DataContextProvider>
            </Provider>
        </QueryClientProvider>,
    );
}

beforeEach(() => {
    socket.clear();
    rail.place = document.createElement("div");
    document.body.appendChild(rail.place);
});
afterEach(() => {
    cleanup();
    rail.place?.remove();
    vi.restoreAllMocks();
});

describe("ViewKanbanSidebar in the rail", () => {
    it("hands its form the rail place and asks for the page as the section Edit, with the save status as its header", async () => {
        const { client } = serve();
        renderSidebar(client);
        const form = await screen.findByTestId("form");
        expect(form.getAttribute("data-place")).toBe("rail");
        expect(form.getAttribute("data-title")).toBe("Edit");
        // The save status arrives as the section's header.
        expect(screen.getByTestId("header").firstElementChild).not.toBeNull();
    });

    it("offers the card's actions as a ⋮ menu beside the section's title, not as buttons above the form", async () => {
        const { client } = serve();
        renderSidebar(client, FORM, VIEW_WITH_ACTIONS);
        await screen.findByTestId("form");
        const action = screen.getByTestId("action");
        expect(action.querySelector("[aria-label='Actions']")).not.toBeNull();
        // The actions themselves are in the menu, which is closed: nothing of them shows yet.
        expect(screen.queryByText("Show")).toBeNull();
        expect(screen.getByTestId("header").textContent).not.toContain("Show");
    });

    it("has no menu for a view without card actions", async () => {
        const { client } = serve();
        renderSidebar(client);
        await screen.findByTestId("form");
        expect(screen.getByTestId("action").firstElementChild).toBeNull();
    });

    it("takes no room beside the board: what the form leaves where it is mounted is hidden, and it has no save button of its own", async () => {
        const { client } = serve();
        renderSidebar(client);
        const form = await screen.findByTestId("form");
        // The form's page is in the rail. Its own empty box and its save button would sit beside
        // the board and push it aside (the record saves by itself a moment after each change).
        expect(form.closest("[hidden]")).not.toBeNull();
        expect(form.getAttribute("data-save-button")).toBe("false");
    });

    it("remembers the rail under the form's layout, or under the form without a layout", async () => {
        const { client } = serve();
        const first = renderSidebar(client);
        expect((await screen.findByTestId("form")).getAttribute("data-key")).toBe(FORM_HID);
        first.unmount();
        renderSidebar(serve().client, FORM_WITH_LAYOUT);
        expect((await screen.findByTestId("form")).getAttribute("data-key")).toBe(LAYOUT_HID);
    });

    it("shows the rail with the section Edit while the record loads, without a form", async () => {
        const record = deferred<unknown>();
        const { client, requests } = serve(() => record.promise);
        renderSidebar(client);
        await waitFor(() => expect(requests).toContain(`${INQUIRY_PATH}/${RECORD}`));
        const place = rail.place as HTMLElement;
        expect(place.querySelector("aside")).not.toBeNull();
        expect(place.textContent).toContain("Edit");
        expect(screen.queryByTestId("form")).toBeNull();

        await act(async () => { record.resolve({ _hid: RECORD, title: "Old" }); });
        expect(await screen.findByTestId("form")).toBeTruthy();
    });

    it("says in the rail that the record no longer exists", async () => {
        // A missing record is not asked for again, so the notice shows at once.
        const { client } = serve((context) => { throw refused(404, context); });
        renderSidebar(client);
        const place = rail.place as HTMLElement;
        await waitFor(() => expect(place.textContent).toContain("The record no longer exists."));
        expect(screen.queryByTestId("form")).toBeNull();
    });

    it("says in the rail that the record could not be loaded when the api fails", async () => {
        const { client } = serve((context) => { throw refused(500, context); });
        // A failed request is asked for again a few times. Do it without a pause.
        client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retryDelay: 0 } });
        renderSidebar(client);
        const place = rail.place as HTMLElement;
        await waitFor(() => expect(place.textContent).toContain("The record could not be loaded."));
        expect(place.textContent).not.toContain("The record no longer exists.");
        expect(screen.queryByTestId("form")).toBeNull();
    });

    it("shows placeholder rows in the section Edit while the record loads", async () => {
        const record = deferred<unknown>();
        const { client, requests } = serve(() => record.promise);
        renderSidebar(client);
        await waitFor(() => expect(requests).toContain(`${INQUIRY_PATH}/${RECORD}`));
        expect((rail.place as HTMLElement).querySelectorAll("[data-variant='rectangular']").length).toBeGreaterThan(0);
    });

    it("remembers the rail under the form's layout also while the record loads", async () => {
        // The person left this layout's rail collapsed.
        const store = createStore();
        store.set(setSidebarRailCollapsedAtom, { key: LAYOUT_HID, collapsed: true });
        const record = deferred<unknown>();
        const { client, requests } = serve(() => record.promise);
        renderSidebar(client, FORM_WITH_LAYOUT, VIEW, { store });
        await waitFor(() => expect(requests).toContain(`${INQUIRY_PATH}/${RECORD}`));
        expect((rail.place as HTMLElement).querySelector("aside")?.hasAttribute("data-collapsed")).toBe(true);
    });

    it("gives the section Edit the icon edit, while the record loads and once it is there", async () => {
        const record = deferred<unknown>();
        const { client, requests } = serve(() => record.promise);
        renderSidebar(client);
        await waitFor(() => expect(requests).toContain(`${INQUIRY_PATH}/${RECORD}`));
        // An icon is its ligature text.
        const icons = Array.from((rail.place as HTMLElement).querySelectorAll("[data-size]")).map((icon) => icon.textContent);
        expect(icons).toContain("edit");

        await act(async () => { record.resolve({ _hid: RECORD, title: "Old" }); });
        expect((await screen.findByTestId("form")).getAttribute("data-icon")).toBe("edit");
    });

    it("gives its form the loaded record and the form's configuration, as a form that applies each change", async () => {
        const entity = { ...INQUIRY_ENTITY, fields: { title: { _hid: "", name: "title", fieldType: "string" } } } as unknown as IEntity;
        renderSidebar(serve().client, FORM_WITH_LAYOUT, VIEW, { entity });
        const form = await screen.findByTestId("form");
        expect(form.getAttribute("data-title-value")).toBe("Old");
        expect(form.getAttribute("data-hid")).toBe(FORM_HID);
        expect(form.getAttribute("data-name")).toBe("inquiry");
        expect(form.getAttribute("data-schema")).toBe("title");
        expect(form.getAttribute("data-layouts")).toBe("1");
        expect(form.getAttribute("data-applies-on-change")).toBe("true");
    });

    it("publishes the chosen record as the contentId of its own data context, over the one around it", async () => {
        const outerContext = { contentId: { values: { _hid: "", contentId: inquiryHid(99) }, schema: {} } };
        renderSidebar(serve().client, FORM, VIEW, { outerContext });
        expect((await screen.findByTestId("form")).getAttribute("data-content-id")).toBe(RECORD);
    });
});
