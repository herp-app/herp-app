import type { IEntity, IListResponse, IView } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import EntityManageViewsOverview from "./EntityManageViewsOverview";

/**
 * @file Tests that the view type label in the list of views on the entity page is translated.
 * The translation mock puts "de:" in front of every text it translates.
 */

const { STATE } = vi.hoisted(() => ({ STATE: { views: undefined as unknown } }));

vi.mock("../../../utils/useConfiguration", () => ({
    default: () => ({ data: STATE.views, isLoading: STATE.views === undefined }),
}));

vi.mock("../../../components/translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>de:{children}</>,
    t: (input: string) => `de:${input}`,
    useT: () => (input: string) => `de:${input}`,
}));

vi.mock("../../../components/menus/MenuAction", () => ({ default: () => null }));
vi.mock("../adminMenuItems", () => ({ getAdminMenu: (name: string) => ({ name }) }));

const ENTITY: IEntity = {
    _hid: "Entity.6179165c20b32aa362bfba21",
    type: "entity",
    bundle: "Bundle.6179165c20b32aa362bfba11",
    name: "inquiry",
    label: "Inquiry",
    fields: {},
};

function viewOf(name: string, viewType: Record<string, unknown>): IView {
    return {
        _hid: `View.${name.padEnd(24, "0")}`,
        type: "view",
        bundle: "Bundle.6179165c20b32aa362bfba11",
        name,
        label: `Label of ${name}`,
        viewType,
    } as unknown as IView;
}

function showView(view: IView) {
    const list: IListResponse<IView> = { data: [view], length: 1 };
    STATE.views = list;
    render(<EntityManageViewsOverview entity={ENTITY} />);
}

// The text of the row of a view without its label. Only the type label stays.
function typeLabelOf(name: string): string {
    const text = screen.getByText(`Label of ${name}`).closest("li")?.textContent ?? "";
    return text.slice(`Label of ${name}`.length);
}

afterEach(() => {
    cleanup();
    STATE.views = undefined;
});

describe("EntityManageViewsOverview translated view type label", () => {
    it.each([
        ["table", { table: { columns: [] } }, "de:Table"],
        ["kanban", { kanban: { columns: {} } }, "de:Kanban"],
        ["cardList", { cardList: { columnsCount: 4 } }, "de:Card List"],
        ["listDetail", { listDetail: {} }, "de:List and detail"],
    ])("translates the label of a %s view", (name, viewType, expected) => {
        showView(viewOf(name, viewType));
        expect(typeLabelOf(name)).toBe(expected);
    });

    it("shows the dash for a view without a view type as it is", () => {
        showView(viewOf("empty", {}));
        expect(typeLabelOf("empty")).toBe("—");
    });
});
