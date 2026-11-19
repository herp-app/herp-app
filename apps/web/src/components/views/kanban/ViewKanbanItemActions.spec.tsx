import type { IMenu, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";

/**
 * @file Specs of the ⋮ menu of an entry: no click on the ⋮ button reaches the card or row
 * underneath (a click, a double-click and a middle click, which would open the entry in a new tab,
 * all stay in the menu); a workflow item keeps the menu open, so its run status and its tooltip stay
 * in view, while a navigation item closes it. A delete item closes the menu and shows one
 * confirmation, for its own entry only, although all entries share the `delete` data context.
 */

vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
vi.mock("../../systemLogMessages/SystemLogMessagesContext", () => ({
    useSystemLogMessage: () => ({ addMessage: () => undefined }),
}));
// The navigation is reported; a delete arm puts the record into the `delete` context, as the real one does.
const navigate = vi.hoisted(() => ({ go: vi.fn(), openInNewTab: vi.fn() }));
vi.mock("../../../app/tabs/useTabNavigate", async () => {
    const { useDataContextSet } = await import("../../../app/dataContext/DataContext");
    return {
        default: () => {
            const [, setDelete] = useDataContextSet("delete");
            return {
                go: (menu: IMenu, item?: IValues) => {
                    navigate.go(menu, item);
                    if (item && menu.action?.delete) setDelete(item);
                },
                openInNewTab: navigate.openInNewTab,
            };
        },
    };
});
const startWorkflow = vi.hoisted(() => vi.fn());
vi.mock("../../menus/useWorkflowMenuTrigger", () => ({
    default: (menu?: IMenu) => ({
        isWorkflowAction: Boolean(menu?.action?.workflow),
        visible: true, disabled: false, status: "idle", tooltip: "", start: startWorkflow,
    }),
}));

const { DataContextProvider } = await import("../../../app/dataContext/DataContext");
const { default: ViewKanbanItemActions } = await import("./ViewKanbanItemActions");

afterEach(() => {
    vi.clearAllMocks();
    cleanup();
});

function renderMenu(actions: Array<IMenu>) {
    return render(<QueryClientProvider client={new QueryClient()}>
        <Provider store={createStore()}>
            <DataContextProvider contextName="root">
                <ViewKanbanItemActions actions={actions} item={{ _hid: "Content__a__b.6526b7e0f1c2a3b4c5d6e752" } as unknown as IValues} />
            </DataContextProvider>
        </Provider>
    </QueryClientProvider>);
}

describe("<ViewKanbanItemActions> delete", () => {
    const remove = { _hid: "Menu.6526b7e0f1c2a3b4c5d6e757", label: "Delete", action: { delete: true } } as unknown as IMenu;
    const entryA = { _hid: "Content__shop__orders.6526b7e0f1c2a3b4c5d6e758", title: "Order A" } as unknown as IValues;
    const entryB = { _hid: "Content__shop__orders.6526b7e0f1c2a3b4c5d6e759", title: "Order B" } as unknown as IValues;

    /** Chooses the delete item in the given ⋮ menu. */
    async function deleteFrom(menuButton: HTMLElement) {
        fireEvent.click(menuButton);
        fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    }

    it("shows one confirmation for the entry whose delete was chosen, and then the next entry's alone", async () => {
        render(<QueryClientProvider client={new QueryClient()}>
            <Provider store={createStore()}>
                <DataContextProvider contextName="root">
                    <ViewKanbanItemActions actions={[remove]} item={entryA} />
                    <ViewKanbanItemActions actions={[remove]} item={entryB} />
                </DataContextProvider>
            </Provider>
        </QueryClientProvider>);
        const [menuA, menuB] = screen.getAllByRole("button", { name: "Actions" });

        await deleteFrom(menuA);
        await waitFor(() => expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull());
        await waitFor(() => expect(screen.getAllByRole("alertdialog")).toHaveLength(1));
        expect(screen.getByRole("alertdialog").textContent).toContain("Order A");

        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

        await deleteFrom(menuB);
        await waitFor(() => expect(screen.getAllByRole("alertdialog")).toHaveLength(1));
        const dialog = screen.getByRole("alertdialog");
        expect(dialog.textContent).toContain("Order B");
        expect(dialog.textContent).not.toContain("Order A");
    });
});

describe("<ViewKanbanItemActions> items", () => {
    const open = { _hid: "Menu.6526b7e0f1c2a3b4c5d6e753", label: "Open", action: { display: "Display.6526b7e0f1c2a3b4c5d6e754" } } as unknown as IMenu;
    const check = { _hid: "Menu.6526b7e0f1c2a3b4c5d6e755", label: "Run check", action: { workflow: { workflow: "Workflow.6526b7e0f1c2a3b4c5d6e756" } } } as unknown as IMenu;

    it("keeps the menu open on a workflow item, so its status stays in view", async () => {
        renderMenu([open, check]);
        fireEvent.click(screen.getByRole("button", { name: "Actions" }));
        fireEvent.click(await screen.findByRole("menuitem", { name: "Run check" }));
        expect(startWorkflow).toHaveBeenCalledTimes(1);
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(screen.getByRole("menuitem", { name: "Run check" })).toBeTruthy();
    });

    it("closes the menu on a navigation item", async () => {
        renderMenu([open, check]);
        fireEvent.click(screen.getByRole("button", { name: "Actions" }));
        fireEvent.click(await screen.findByRole("menuitem", { name: "Open" }));
        expect(navigate.go).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(screen.queryByRole("menuitem", { name: "Run check" })).toBeNull());
    });
});

describe("<ViewKanbanItemActions> button", () => {
    it("keeps a click, a double-click and a middle click on ⋮ from the entry underneath", () => {
        const entry = { click: vi.fn(), doubleClick: vi.fn(), auxClick: vi.fn() };
        const actions = [{ _hid: "Menu.6526b7e0f1c2a3b4c5d6e750", label: "Open", action: { display: "Display.6526b7e0f1c2a3b4c5d6e751" } }] as unknown as Array<IMenu>;
        render(<QueryClientProvider client={new QueryClient()}>
            <Provider store={createStore()}>
                <DataContextProvider contextName="root">
                    <div onClick={entry.click} onDoubleClick={entry.doubleClick} onAuxClick={entry.auxClick}>
                        <ViewKanbanItemActions actions={actions} item={{ _hid: "Content__a__b.6526b7e0f1c2a3b4c5d6e752" } as unknown as IValues} />
                    </div>
                </DataContextProvider>
            </Provider>
        </QueryClientProvider>);
        const button = screen.getByRole("button", { name: "Actions" });

        fireEvent.click(button);
        fireEvent.doubleClick(button);
        fireEvent(button, new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));

        expect(entry.click).not.toHaveBeenCalled();
        expect(entry.doubleClick).not.toHaveBeenCalled();
        expect(entry.auxClick).not.toHaveBeenCalled();
    });
});
