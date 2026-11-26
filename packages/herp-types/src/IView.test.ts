import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PLANNER_DEFAULT_FIRST_DAY_OF_WEEK, PLANNER_DEFAULT_WEEKS, PLANNER_MAX_WEEKS, VIEW_TYPE_KEYS, viewTypeKeyOf } from "./IView.js";
import type { IView, IViewPlanner, IViewPlannerLimit, IViewType, IViewTypeConfigs, ViewTypeKey } from "./IView.js";

/**
 * @file Tests for the list of view types and for finding the view type of a view.
 * It also checks the planner: its key, its window defaults and the two kinds of a capacity limit.
 */

// Type checks. They fail at compile time when the type map and the key list do not match.
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const keysMatchMap: Equal<ViewTypeKey, keyof IViewTypeConfigs> = true;
const tableViewHasTable: Equal<IViewType<"table">["viewType"], { table: IViewTypeConfigs["table"] }> = true;
const plannerInMap: Equal<IViewTypeConfigs["planner"], IViewPlanner> = true;

// A limit is a fixed value or comes from another entity, never both.
const fixedLimit: IViewPlannerLimit = { value: 420 };
const entityLimit: IViewPlannerLimit = { fromEntity: { entity: {} as IView["entity"], dateField: {} as IViewPlanner["dateField"], valueField: {} as IViewPlanner["rankField"], filter: "{}" } };
// @ts-expect-error A limit with both kinds is not allowed.
const mixedLimit: IViewPlannerLimit = { value: 420, fromEntity: entityLimit.fromEntity };

describe("VIEW_TYPE_KEYS", () => {
    it("lists every view type once", () => {
        assert.deepEqual([...VIEW_TYPE_KEYS], ["table", "kanban", "cardList", "listDetail", "planner"]);
        assert.equal(keysMatchMap, true);
        assert.equal(tableViewHasTable, true);
        assert.equal(plannerInMap, true);
    });
});

describe("planner", () => {
    it("shows 4 weeks from Monday by default and at most 52 weeks", () => {
        assert.equal(PLANNER_DEFAULT_WEEKS, 4);
        assert.equal(PLANNER_MAX_WEEKS, 52);
        assert.equal(PLANNER_DEFAULT_FIRST_DAY_OF_WEEK, 1);
    });

    it("takes a fixed limit or a limit from another entity", () => {
        assert.ok("value" in fixedLimit);
        assert.ok("fromEntity" in entityLimit);
        assert.ok(mixedLimit);
    });
});

describe("viewTypeKeyOf", () => {
    const viewWith = (viewType: Record<string, unknown>) => ({ viewType } as unknown as IView);

    it("returns the view type that is set", () => {
        assert.equal(viewTypeKeyOf(viewWith({ table: { columns: [] } })), "table");
        assert.equal(viewTypeKeyOf(viewWith({ kanban: { columns: "Field.1" } })), "kanban");
        assert.equal(viewTypeKeyOf(viewWith({ cardList: { columnsCount: 4 } })), "cardList");
        assert.equal(viewTypeKeyOf(viewWith({ listDetail: {} })), "listDetail");
        assert.equal(viewTypeKeyOf(viewWith({ planner: { dateField: "Field__dateOnly.1" } })), "planner");
    });

    it("ignores the _hid of the block", () => {
        assert.equal(viewTypeKeyOf(viewWith({ _hid: "abc", kanban: { columns: "Field.1" } })), "kanban");
    });

    it("skips a view type without a value", () => {
        assert.equal(viewTypeKeyOf(viewWith({ table: undefined, cardList: { columnsCount: 2 } })), "cardList");
    });

    it("takes the first one when more than one view type is set", () => {
        assert.equal(viewTypeKeyOf(viewWith({ listDetail: {}, table: { columns: [] } })), "listDetail");
        assert.equal(viewTypeKeyOf(viewWith({ table: { columns: [] }, listDetail: {} })), "table");
    });

    it("returns undefined when no view type is chosen yet", () => {
        assert.equal(viewTypeKeyOf(viewWith({})), undefined);
        assert.equal(viewTypeKeyOf({} as unknown as IView), undefined);
        assert.equal(viewTypeKeyOf(undefined), undefined);
    });

    it("returns undefined for a view type it does not know", () => {
        assert.equal(viewTypeKeyOf(viewWith({ gantt: {} })), undefined);
    });
});
