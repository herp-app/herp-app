import type { IEntity, IListResponse, IView } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import EntityManageViewsOverview from "./EntityManageViewsOverview";

/**
 * @file Pins the view type label in the list of views on the entity page.
 * It checks the label for every view type and for a view without a view type.
 */

const { STATE } = vi.hoisted(() => ({ STATE: { views: undefined as unknown } }));

vi.mock("../../../utils/useConfiguration", () => ({
    default: () => ({ data: STATE.views, isLoading: STATE.views === undefined }),
}));

vi.mock("../../../components/translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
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

/** Makes the 24 hex characters of a hid from a name, so every view has its own hid. */
function hexOf(name: string): string {
    const hex = Array.from(name).map((char) => char.charCodeAt(0).toString(16)).join("");
    return hex.padEnd(24, "0").slice(0, 24);
}

/** Builds a view. The label says which case it is, so the test finds its row by the label. */
function viewOf(name: string, viewType: Record<string, unknown> | undefined): IView {
    return {
        _hid: `View.${hexOf(name)}`,
        type: "view",
        bundle: "Bundle.6179165c20b32aa362bfba11",
        name,
        label: `Label of ${name}`,
        viewType,
    } as unknown as IView;
}

function showViews(views: IView[]) {
    const list: IListResponse<IView> = { data: views, length: views.length };
    STATE.views = list;
    render(<EntityManageViewsOverview entity={ENTITY} />);
}

/** The text of the row of a view without its label. Only the type label stays. */
function typeLabelOf(name: string): string {
    const row = screen.getByText(`Label of ${name}`).closest("li");
    const text = row?.textContent ?? "";
    const head = `Label of ${name}`;
    expect(text.startsWith(head)).toBe(true);
    return text.slice(head.length);
}

afterEach(() => {
    cleanup();
    STATE.views = undefined;
});

describe("EntityManageViewsOverview view type label", () => {
    const CASES: Array<[string, Record<string, unknown>, string]> = [
        ["table", { table: { columns: [] } }, "Table"],
        ["kanban", { kanban: { columns: {} } }, "Kanban"],
        ["cardList", { cardList: { columnsCount: 4 } }, "Card List"],
        ["listDetail", { listDetail: {} }, "List and detail"],
        ["planner", { planner: { settings: {} } }, "Planner"],
    ];

    it.each(CASES)("shows the label of a %s view", (name, viewType, label) => {
        showViews([viewOf(`${name}View`, viewType)]);

        expect(typeLabelOf(`${name}View`)).toBe(label);
    });

    it("shows each view with its own label when all types are in one list", () => {
        showViews([
            ...CASES.map(([name, viewType]) => viewOf(`${name}View`, viewType)),
            viewOf("emptyView", {}),
        ]);

        expect(CASES.map(([name]) => typeLabelOf(`${name}View`))).toEqual(CASES.map(([, , label]) => label));
        expect(typeLabelOf("emptyView")).toBe("—");
    });

    it("shows a dash for a view with no view type chosen yet", () => {
        showViews([viewOf("emptyView", {})]);

        expect(typeLabelOf("emptyView")).toBe("—");
    });

    it("shows a dash for a view without the view type block", () => {
        showViews([viewOf("bareView", undefined)]);

        expect(typeLabelOf("bareView")).toBe("—");
    });

    it("shows a dash when the view type block has only an unknown key", () => {
        showViews([viewOf("unknownView", { _hid: "abc", gantt: {} })]);

        expect(typeLabelOf("unknownView")).toBe("—");
    });

    it("skips a view type entry that is empty", () => {
        showViews([viewOf("laterView", { table: undefined, kanban: null, cardList: { columnsCount: 2 } })]);

        expect(typeLabelOf("laterView")).toBe("Card List");
    });

    it("ignores the _hid of the view type block", () => {
        showViews([viewOf("hidView", { _hid: "abc", listDetail: {} })]);

        expect(typeLabelOf("hidView")).toBe("List and detail");
    });

    // A view should have one view type. This pins what the list shows today when it has more.
    // The label follows the fixed order table, kanban, cardList, listDetail, planner. The key order in the view does not count.
    it.each([
        ["doubleA", { kanban: { columns: {} }, table: { columns: [] } }, "Table"],
        ["doubleB", { listDetail: {}, kanban: { columns: {} } }, "Kanban"],
        ["doubleC", { listDetail: {}, cardList: {} }, "Card List"],
        ["doubleD", { planner: { settings: {} }, listDetail: {} }, "List and detail"],
    ] as Array<[string, Record<string, unknown>, string]>)("takes the first known type for a view with two types (%s)", (name, viewType, label) => {
        showViews([viewOf(name, viewType)]);

        expect(typeLabelOf(name)).toBe(label);
    });
});
