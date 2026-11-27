import type { IEntity, IView } from "herp-types";
import { VIEW_TYPE_KEYS } from "herp-types";
import { describe, expect, it, vi } from "vitest";
import { VIEW_TYPE_DESIGNER_KEYS } from "./viewTypeDesigner";
import { VIEW_TYPE_EDITORS } from "./viewTypeEditors";

/**
 * @file Tests of the editing part of the view type registry. Every view type of herp-types has an
 * entry with a start shape and with its sidebar editors. The start shape of the kanban needs
 * the save store, the test of the view designer covers it. The planner and the calendar start
 * without fields, each has one editor in the sidebar.
 */

// The editors are not rendered here. The stand-ins keep the test free of their imports.
vi.mock("./viewSidebar/TableColumnsEditor", () => ({ TableColumnsEditor: () => null }));
vi.mock("./viewSidebar/KanbanColumnItemsEditor", () => ({ KanbanColumnItemsEditor: () => null }));
vi.mock("./viewSidebar/KanbanBindingsEditor", () => ({ KanbanBindingsEditor: () => null }));
vi.mock("./viewSidebar/CardListSidebar", () => ({ CardListSidebar: () => null }));
vi.mock("./viewSidebar/ListDetailSidebar", () => ({ ListDetailSidebar: () => null }));
vi.mock("./viewSidebar/PlannerSidebar", () => ({ PlannerSidebar: () => null }));
vi.mock("./viewSidebar/CalendarSidebar", () => ({ CalendarSidebar: () => null }));

const ENTITY: IEntity = {
    _hid: "Entity.6130d1c90fe8d5d65f214e03",
    type: "entity",
    bundle: "Bundle.6130d1c90fe8d5d65f214e02",
    name: "task",
    label: "Task",
    fields: {},
};

const VIEW: IView = {
    _hid: "View.6130d1c90fe8d5d65f214e01",
    type: "view",
    bundle: "Bundle.6130d1c90fe8d5d65f214e02",
    name: "tasks",
    label: "Tasks",
    viewType: {},
    entity: ENTITY,
};

describe("VIEW_TYPE_EDITORS", () => {
    it("has an entry for every view type of herp-types, in the order of the tiles", () => {
        expect([...Object.keys(VIEW_TYPE_EDITORS)].sort()).toEqual([...VIEW_TYPE_KEYS].sort());
        expect(Object.keys(VIEW_TYPE_EDITORS)).toEqual([...VIEW_TYPE_DESIGNER_KEYS]);
    });

    it("names the sidebar editors of every view type", () => {
        const sections = VIEW_TYPE_KEYS.map((key) => [key, VIEW_TYPE_EDITORS[key].sidebar.map((section) => section.label)]);

        expect(sections).toEqual([
            ["table", ["Columns"]],
            ["kanban", ["Columns", "Card & sidebar"]],
            ["cardList", ["Card & columns"]],
            ["listDetail", ["List & detail"]],
            ["planner", ["Planner"]],
            ["calendar", ["Calendar"]],
        ]);
        for (const key of VIEW_TYPE_KEYS) {
            for (const section of VIEW_TYPE_EDITORS[key].sidebar) expect(typeof section.Editor).toBe("function");
        }
    });

    it.each([
        ["table", { table: { columns: [], settings: {} } }],
        ["cardList", { cardList: { columnsCount: 4, settings: {} } }],
        ["listDetail", { listDetail: { settings: {} } }],
        ["planner", { planner: { settings: {} } }],
        ["calendar", { calendar: { settings: {} } }],
    ] as const)("starts a %s view with its start shape and stages no change", (key, viewType) => {
        const pushChange = vi.fn();

        const seed = VIEW_TYPE_EDITORS[key].seed({ view: VIEW, pushChange });

        expect(seed).toStrictEqual({ viewType });
        expect(pushChange).not.toHaveBeenCalled();
    });
});
