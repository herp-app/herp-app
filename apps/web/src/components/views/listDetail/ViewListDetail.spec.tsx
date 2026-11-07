import type { IEntity, IMenu, IValues, IView, IViewListDetail } from "herp-types";
import type { ITabState } from "../../../app/tabs/ITab";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";

/**
 * @file Unit tests of the list + detail view: a click opens the record beside the list — in the tab
 * entry when the view is the tab's page (and only that view), else in the view's own state — the open
 * entry is marked and
 * the pane closes again; the tab record is set without a history step and only while its entry is
 * current; the pane opens the detail action's display or edit form with the record in its data
 * context, says when the action opens neither, and falls back to the entity's default display.
 */

vi.mock("../../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
vi.mock("../../../utils/socket/useSystemEvents", () => ({ default: () => undefined }));
vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
// A display draws the record's title; the sections report what they were opened with.
vi.mock("../../displays/Display", () => ({
    default: ({ values }: { values: IValues }) => <span>{String(values.title)}</span>,
}));
vi.mock("../../../sections/user/DisplaySection", async () => {
    const { useDataContextById } = await import("../../../app/dataContext/DataContext");
    return {
        default: ({ display }: { display: { _hid: string } }) => {
            const contentId = useDataContextById<{ _hid: string; contentId: string }>("contentId")?.contentId;
            return <div>display {display._hid} of {contentId}</div>;
        },
    };
});
vi.mock("../../../sections/user/FormSection", async () => {
    const { useDataContextById } = await import("../../../app/dataContext/DataContext");
    return {
        default: ({ form }: { form: { _hid: string } }) => {
            const contentId = useDataContextById<{ _hid: string; contentId: string }>("contentId")?.contentId;
            const action = useDataContextById<{ _hid: string; edit?: unknown }>("action");
            return <div>form {form._hid} of {contentId}{action?.edit ? " (edit)" : ""}</div>;
        },
    };
});
const defaultDisplay = vi.hoisted(() => ({ hid: "" }));
vi.mock("../../../utils/resolveDefaultDisplayHid", () => ({
    resolveDefaultDisplayHid: async () => defaultDisplay.hid || undefined,
}));

const { DataContextProvider } = await import("../../../app/dataContext/DataContext");
const { ViewProvider } = await import("../ViewContext");
const { ViewRecordBindingContext } = await import("../viewRecordBinding");
const { menusAtom } = await import("../../menus/MenuContext");
const { tabAtom, TabIdProvider } = await import("../../../app/tabs/TabContext");
const { default: useTabRecord } = await import("../../../app/tabs/useTabRecord");
const { default: ViewListDetail } = await import("./ViewListDetail");
const { default: ListDetailPane, paneTargetOf } = await import("./ListDetailPane");

const ONE = "Content__mail__threads.65f000000000000000000001";
const TWO = "Content__mail__threads.65f000000000000000000002";
const ENTITY = { _hid: "Entity.65f000000000000000000003", bundle: "mail", name: "threads", label: "Conversation", fields: {} } as unknown as IEntity;

function view(listDetail: Partial<IViewListDetail> = {}): IView {
    return {
        _hid: "View.65f000000000000000000004",
        type: "view",
        bundle: "mail",
        name: "threads",
        label: "Conversations",
        entity: ENTITY,
        viewType: {
            listDetail: {
                display: { _hid: "Display.65f000000000000000000005", layouts: [] },
                settings: { disableSorting: true, disablePagination: true, disableBulkOperations: true },
                ...listDetail,
            },
        },
    } as unknown as IView;
}

const getHidOf = (configuration: IView): string => String(configuration._hid);

const rows = { data: [{ _hid: ONE, title: "Offer" }, { _hid: TWO, title: "Flyer" }], length: 2 };

function renderView(configuration: IView, binding?: { viewHid?: string; contentId?: string; setContentId: (hid?: string) => void }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const list = <ViewProvider configuration={configuration} data={rows}>
        <ViewListDetail view={configuration} />
    </ViewProvider>;
    return render(<QueryClientProvider client={client}>
        <Provider store={createStore()}>
            <DataContextProvider contextName="root">
                {binding
                    ? <ViewRecordBindingContext.Provider value={{ viewHid: getHidOf(configuration), ...binding }}>{list}</ViewRecordBindingContext.Provider>
                    : list}
            </DataContextProvider>
        </Provider>
    </QueryClientProvider>);
}

describe("ViewListDetail", () => {
    it("opens a clicked record in the tab entry when the view is the tab's page", () => {
        const setContentId = vi.fn();
        renderView(view(), { setContentId });

        fireEvent.click(screen.getByText("Flyer"));

        expect(setContentId).toHaveBeenCalledWith(TWO);
    });

    it("shows the record the tab entry names beside the list, marked in the list", async () => {
        defaultDisplay.hid = "Display.65f000000000000000000006";
        renderView(view(), { contentId: ONE, setContentId: vi.fn() });

        expect(await screen.findByText(`display Display.65f000000000000000000006 of ${ONE}`)).toBeTruthy();
        expect(screen.getByText("Offer").closest("[role=button]")?.getAttribute("aria-current")).toBe("true");
        expect(screen.getByText("Flyer").closest("[role=button]")?.getAttribute("aria-current")).toBeNull();
    });

    it("leaves the tab's record to the view that is the tab's page, not to a view below it", () => {
        const setContentId = vi.fn();
        renderView(view(), { viewHid: "View.65f0000000000000000000ff", contentId: ONE, setContentId });

        expect(screen.queryByText(/display Display/)).toBeNull();
        fireEvent.click(screen.getByText("Flyer"));
        expect(setContentId).not.toHaveBeenCalled();
    });

    it("keeps the open record in its own state when embedded, and closes it again", async () => {
        defaultDisplay.hid = "Display.65f000000000000000000006";
        renderView(view());

        fireEvent.click(screen.getByText("Offer"));
        expect(await screen.findByText(`display Display.65f000000000000000000006 of ${ONE}`)).toBeTruthy();

        fireEvent.click(screen.getByLabelText("Close"));
        expect(screen.queryByText(/display Display/)).toBeNull();
    });
});

describe("ListDetailPane", () => {
    const displayMenu = {
        _hid: "Menu.65f000000000000000000007", type: "menu", bundle: "mail", name: "show", label: "Show",
        action: { _hid: "", display: { _hid: "Display.65f000000000000000000008", type: "display", bundle: "mail", name: "thread", label: "Thread" } },
    } as unknown as IMenu;
    const editMenu = {
        _hid: "Menu.65f000000000000000000009", type: "menu", bundle: "mail", name: "edit", label: "Edit",
        action: { _hid: "", edit: { _hid: "Form.65f00000000000000000000a", type: "form", bundle: "mail", name: "thread", label: "Thread" } },
    } as unknown as IMenu;
    const workflowMenu = {
        _hid: "Menu.65f00000000000000000000b", type: "menu", bundle: "mail", name: "run", label: "Run",
        action: { _hid: "", workflow: { _hid: "", workflow: "Workflow.65f00000000000000000000c" } },
    } as unknown as IMenu;

    function renderPane(listDetail: Partial<IViewListDetail>, menus: IMenu[] = []) {
        const store = createStore();
        store.set(menusAtom, menus);
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        return render(<QueryClientProvider client={client}>
            <Provider store={store}>
                <DataContextProvider contextName="root">
                    <ListDetailPane
                        contentId={ONE}
                        listDetail={{ display: { _hid: "" }, ...listDetail } as IViewListDetail}
                        entity={ENTITY}
                        onClose={() => undefined}
                    />
                </DataContextProvider>
            </Provider>
        </QueryClientProvider>);
    }

    it("tells a display action from an edit action and from anything else", () => {
        expect(paneTargetOf(displayMenu)).toMatchObject({ kind: "display", menuHid: displayMenu._hid });
        expect(paneTargetOf(editMenu)).toMatchObject({ kind: "form", menuHid: editMenu._hid });
        expect(paneTargetOf(workflowMenu)).toBeUndefined();
    });

    it("opens the detail action's display with the record in its context", () => {
        renderPane({ detailAction: { _hid: displayMenu._hid } as unknown as IMenu }, [displayMenu]);
        expect(screen.getByText(`display Display.65f000000000000000000008 of ${ONE}`)).toBeTruthy();
    });

    it("opens the detail action's edit form in edit mode", () => {
        renderPane({ detailAction: editMenu }, []);
        expect(screen.getByText(`form Form.65f00000000000000000000a of ${ONE} (edit)`)).toBeTruthy();
    });

    it("says when the detail action opens neither a display nor a form, or is unknown", () => {
        renderPane({ detailAction: workflowMenu }, [workflowMenu]);
        expect(screen.getByText("The detail action of this view opens neither a display nor an edit form.")).toBeTruthy();
    });

    it("says when the entity has no display to fall back to", async () => {
        defaultDisplay.hid = "";
        renderPane({});
        expect(await screen.findByText("This entity has no display to show the record with.")).toBeTruthy();
    });
});

describe("useTabRecord", () => {
    function tabState(contentId?: string): ITabState {
        return {
            tabs: [{
                id: "tab-1",
                panelId: "panel-1",
                breadcrumbOverrides: {},
                navStack: [{ menuHid: "Menu.view", action: { _hid: "", link: { _hid: "", type: "view", bundle: "mail", name: "threads" } }, ...(contentId ? { contentId } : {}) }],
            }],
            panels: [{ id: "panel-1", activeTabId: "tab-1", size: 100 }],
            activePanelId: "panel-1",
            maximizedPanelId: null,
        };
    }

    it("sets and clears the record of the current entry without a history step", () => {
        const store = createStore();
        store.set(tabAtom, { type: "TAB_RESTORE", state: tabState() });
        const { result } = renderHook(() => useTabRecord(), {
            wrapper: ({ children }) => <Provider store={store}><TabIdProvider tabId="tab-1">{children}</TabIdProvider></Provider>,
        });

        act(() => result.current?.setContentId(ONE));
        expect(result.current?.contentId).toBe(ONE);
        expect(store.get(tabAtom).tabs[0].backHistory ?? []).toHaveLength(0);

        act(() => result.current?.setContentId(undefined));
        expect(store.get(tabAtom).tabs[0].navStack[0]).not.toHaveProperty("contentId");
    });

    it("changes nothing once the tab has moved on to another entry", () => {
        const store = createStore();
        store.set(tabAtom, { type: "TAB_RESTORE", state: tabState(ONE) });
        store.set(tabAtom, { type: "TAB_SET_CONTENT_ID", tabId: "tab-1", menuHid: "Menu.other", contentId: TWO });
        expect(store.get(tabAtom).tabs[0].navStack[0].contentId).toBe(ONE);
    });
});
