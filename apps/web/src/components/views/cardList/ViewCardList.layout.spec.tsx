import type { IView } from "herp-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ViewRecordBindingContext } from "../viewRecordBinding";

/**
 * @file Tests how the card list takes its height. As the page of a tab it fills the page and its
 * cards scroll inside it. Embedded in a dashboard or a display nothing gives it a height, so its
 * cards stay in the flow and the list grows with them. Before, an embedded card list was 0px high
 * and looked empty.
 */

vi.mock("../viewFilter/ViewFilter", () => ({ default: () => <div data-testid="filter" /> }));
vi.mock("../kanban/ViewKanbanSort", () => ({ default: () => null }));
vi.mock("../ViewPagination", () => ({ default: () => null }));
vi.mock("../viewSelection/ViewSelectionBar", () => ({ default: () => null }));
vi.mock("../viewSelection/ViewSelectionToggle", () => ({ default: () => null }));
vi.mock("./ViewCardListGrid", () => ({
    default: (props: { fill?: boolean }) => <div data-testid="grid">fill:{String(props.fill)}</div>,
}));

const { default: ViewCardList } = await import("./ViewCardList");

const VIEW_HID = "View.65f000000000000000000010";

const view = {
    _hid: VIEW_HID,
    type: "view",
    bundle: "backup",
    name: "storages",
    label: "Storages",
    viewType: { cardList: { display: { _hid: "Display.1", layouts: [] }, columnsCount: 3 } },
} as unknown as IView;

function binding(viewHid: string) {
    return { viewHid, contentId: undefined, setContentId: () => undefined };
}

afterEach(cleanup);

describe("the height of a card list", () => {
    it("fills the page when the view is the page of its tab", () => {
        const { container } = render(
            <ViewRecordBindingContext.Provider value={binding(VIEW_HID)}>
                <ViewCardList view={view} />
            </ViewRecordBindingContext.Provider>,
        );
        expect(screen.getByTestId("grid").textContent).toBe("fill:true");
        expect(container.firstElementChild?.getAttribute("data-layout")).toBe("fill");
    });

    it("grows with its cards when it is embedded in a dashboard or a display", () => {
        const { container } = render(<ViewCardList view={view} />);
        expect(screen.getByTestId("grid").textContent).toBe("fill:false");
        expect(container.firstElementChild?.getAttribute("data-layout")).toBe("flow");
    });

    it("grows with its cards when another view is the page of the tab", () => {
        const { container } = render(
            <ViewRecordBindingContext.Provider value={binding("View.65f000000000000000000099")}>
                <ViewCardList view={view} />
            </ViewRecordBindingContext.Provider>,
        );
        expect(screen.getByTestId("grid").textContent).toBe("fill:false");
        expect(container.firstElementChild?.getAttribute("data-layout")).toBe("flow");
    });
});
