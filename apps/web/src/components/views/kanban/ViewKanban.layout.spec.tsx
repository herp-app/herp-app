import type { IEntity, IView } from "herp-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { ViewRecordBindingContext } from "../viewRecordBinding";

/**
 * @file Tests how the kanban view takes its height. As the page of a tab it fills the page, reaches
 * into the section's padding and its columns may scroll one by one. Embedded in a dashboard or a
 * display nothing gives it a height, so the board stays in the flow, grows with its cards and its
 * columns do not scroll by themselves. Before, an embedded board was 0px high and looked empty.
 */

vi.mock("../viewFilter/ViewFilter", () => ({ default: () => null }));
vi.mock("../viewSelection/ViewSelectionBar", () => ({ default: () => null }));
vi.mock("../viewSelection/ViewSelectionToggle", () => ({ default: () => null }));
vi.mock("../ViewPagination", () => ({ default: () => null }));
vi.mock("./ViewKanbanSort", () => ({ default: () => null }));
vi.mock("./ViewKanbanSettings", () => ({ ViewKanbanSettings: () => null }));
vi.mock("./ViewKanbanBoard", () => ({
    default: (props: { fill?: boolean; scrollColumnsSeparately?: boolean }) => (
        <div data-testid="board">fill:{String(props.fill)}|scroll:{String(props.scrollColumnsSeparately)}</div>
    ),
}));

const { default: ViewKanban } = await import("./ViewKanban");

const VIEW_HID = "View.6179165c20b32aa362bfbae5";
const ENTITY = { _hid: "Entity.6179165c20b32aa362bfbae1", type: "entity", name: "task", label: "Task", fields: {} } as unknown as IEntity;

const view = {
    _hid: VIEW_HID, type: "view", name: "board", label: "Board", entity: ENTITY,
    viewType: { kanban: { _hid: "", weight: { name: "rank" }, columns: { name: "status" }, itemActions: [] } },
} as unknown as IView;

function renderKanban(pageViewHid?: string) {
    const binding = pageViewHid ? { viewHid: pageViewHid, contentId: undefined, setContentId: () => undefined } : undefined;
    return render(
        <Provider store={createStore()}>
            <ViewRecordBindingContext.Provider value={binding}>
                <ViewKanban view={view} />
            </ViewRecordBindingContext.Provider>
        </Provider>,
    );
}

afterEach(cleanup);

describe("the height of a kanban board", () => {
    it("fills the page and lets its columns scroll one by one when the view is the page of its tab", () => {
        const { container } = renderKanban(VIEW_HID);
        expect(screen.getByTestId("board").textContent).toBe("fill:true|scroll:true");
        expect(container.firstElementChild?.getAttribute("data-layout")).toBe("fill");
    });

    it("grows with its cards when it is embedded in a dashboard or a display", () => {
        const { container } = renderKanban();
        expect(screen.getByTestId("board").textContent).toBe("fill:false|scroll:false");
        expect(container.firstElementChild?.getAttribute("data-layout")).toBe("flow");
    });

    it("grows with its cards when another view is the page of the tab", () => {
        const { container } = renderKanban("View.6179165c20b32aa362bfba99");
        expect(screen.getByTestId("board").textContent).toBe("fill:false|scroll:false");
        expect(container.firstElementChild?.getAttribute("data-layout")).toBe("flow");
    });
});
