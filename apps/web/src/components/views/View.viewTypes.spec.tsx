import type { IView } from "herp-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Tests which component a view renders for each view type, with its actions and the wait
 * hint above it, and what it shows for a view without a known view type.
 */

// Small stand-ins for the view components. They print their name and what they got.
const standIn = (name: string) => ({
    default: (props: { view: IView; slotComponents?: unknown; columnComponents?: unknown }) => (
        <div data-testid="view-component">
            {name}|{props.view.name}|slots:{String(props.slotComponents !== undefined)}|columns:{String(props.columnComponents !== undefined)}
        </div>
    ),
});
vi.mock("./table/ViewTable", () => standIn("table"));
vi.mock("./kanban/ViewKanban", () => standIn("kanban"));
vi.mock("./cardList/ViewCardList", () => standIn("cardList"));
vi.mock("./listDetail/ViewListDetail", () => standIn("listDetail"));
vi.mock("./planner/ViewPlanner", () => standIn("planner"));
vi.mock("./calendar/ViewCalendar", () => standIn("calendar"));
vi.mock("./ViewActions", () => ({
    default: (props: { actions?: Array<unknown> }) => <div data-testid="view-actions">{props.actions?.length ?? 0} actions</div>,
}));
vi.mock("./ContextWaitHint", () => ({ default: () => <div data-testid="wait-hint" /> }));
vi.mock("./ViewContext", async () => {
    const { atom } = await import("jotai");
    return { viewSelectedAtom: atom<string[]>([]), viewContextWaitAtom: atom<{ waitingFor: string[] } | undefined>(undefined) };
});

const { default: View } = await import("./View");
const { viewContextWaitAtom } = await import("./ViewContext");

// Renders the view like a view whose filter waits for a context value.
function renderWaiting(view: IView) {
    const store = createStore();
    store.set(viewContextWaitAtom, { waitingFor: ["contentId:/contentId"] });
    return render(<Provider store={store}><View view={view} /></Provider>);
}

// True when the first element comes before the second one in the page.
const isBefore = (first: HTMLElement, second: HTMLElement) =>
    (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

function viewConfig(viewType: Record<string, unknown>): IView {
    return {
        _hid: "View.65f000000000000000000010",
        type: "view",
        bundle: "shop",
        name: "orders",
        label: "Orders",
        actions: [{ _hid: "Menu.1" }, { _hid: "Menu.2" }],
        viewType,
    } as unknown as IView;
}

afterEach(cleanup);

describe("View", () => {

    it.each([
        ["table", { table: { columns: [] } }],
        ["kanban", { kanban: { columns: {} } }],
        ["cardList", { cardList: { columnsCount: 4 } }],
        ["listDetail", { listDetail: {} }],
        ["planner", { planner: {} }],
        ["calendar", { calendar: {} }],
    ])("renders the %s component for a %s view", (name, viewType) => {
        render(<View view={viewConfig(viewType)} />);
        expect(screen.getByTestId("view-component").textContent).toContain(`${name}|orders`);
    });

    it("ignores the _hid of the view type block", () => {
        render(<View view={viewConfig({ _hid: "abc", kanban: { columns: {} } })} />);
        expect(screen.getByTestId("view-component").textContent).toContain("kanban|orders");
    });

    it.each(["table", "kanban", "cardList", "listDetail", "planner", "calendar"])("shows the actions of the view above a %s view", (key) => {
        render(<View view={viewConfig({ [key]: {} })} />);
        expect(screen.getByTestId("view-actions").textContent).toBe("2 actions");
        expect(isBefore(screen.getByTestId("view-actions"), screen.getByTestId("view-component"))).toBe(true);
        expect(screen.queryByTestId("wait-hint")).toBeNull();
    });

    it.each(["table", "kanban", "cardList", "listDetail", "planner", "calendar"])("shows the wait hint between the actions and a %s view", (key) => {
        renderWaiting(viewConfig({ [key]: {} }));
        expect(isBefore(screen.getByTestId("view-actions"), screen.getByTestId("wait-hint"))).toBe(true);
        expect(isBefore(screen.getByTestId("wait-hint"), screen.getByTestId("view-component"))).toBe(true);
    });

    it("shows no wait hint for a view without a view type", () => {
        renderWaiting(viewConfig({}));
        expect(screen.queryByTestId("wait-hint")).toBeNull();
    });

    it.each(["table", "kanban", "cardList", "listDetail", "planner", "calendar"])("hides the actions of a %s view when they are disabled", (key) => {
        render(<View view={viewConfig({ [key]: {} })} disableActions={true} />);
        expect(screen.queryByTestId("view-actions")).toBeNull();
        expect(screen.getByTestId("view-component")).toBeTruthy();
    });

    it("hands the slot components to the card list and the column components to the table", () => {
        render(<View view={viewConfig({ cardList: {} })} slotComponents={{}} />);
        expect(screen.getByTestId("view-component").textContent).toContain("slots:true");
        cleanup();
        render(<View view={viewConfig({ table: {} })} columnComponents={[]} />);
        expect(screen.getByTestId("view-component").textContent).toContain("columns:true");
    });

    it("prints the configuration of a view without a view type", () => {
        const { container } = render(<View view={viewConfig({})} />);
        expect(screen.queryByTestId("view-component")).toBeNull();
        expect(screen.queryByTestId("view-actions")).toBeNull();
        expect(container.textContent).toContain('"name":"orders"');
    });

    it("prints the configuration of a view with a view type it does not know", () => {
        const { container } = render(<View view={viewConfig({ gantt: {} })} />);
        expect(screen.queryByTestId("view-component")).toBeNull();
        expect(container.textContent).toContain('"gantt":{}');
    });
});
