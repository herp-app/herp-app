import { VIEW_TYPE_KEYS } from "herp-types";
import { VIEW_TYPES, viewTypeLists, viewTypeSchemas } from "./viewTypes.js";
import { viewConfigType } from "./view.configType.js";
import { tableSchema } from "./types/ViewTable.js";
import { kanbanSchema } from "./types/ViewKanban.js";
import { cardListSchema } from "./types/ViewCardList.js";
import { listDetailSchema } from "./types/ViewListDetail.js";
import { plannerSchema } from "./types/ViewPlanner.js";
import { calendarSchema } from "./types/ViewCalendar.js";

/**
 * @file Specs of the view type registry of the api. It holds the schema and the merge lists of
 * every view type. The view schema and the view config type are built from it. The planner merges
 * its capacities by their key.
 */

describe("view type registry", () => {

    it("has one entry for every view type of herp-types", () => {
        expect(Object.keys(VIEW_TYPES).sort()).toEqual([...VIEW_TYPE_KEYS].sort());
    });

    it("gives the schema of every view type under its key", () => {
        const schemas = viewTypeSchemas();
        expect(Object.keys(schemas)).toEqual([...VIEW_TYPE_KEYS]);
        expect(schemas.table).toBe(tableSchema);
        expect(schemas.kanban).toBe(kanbanSchema);
        expect(schemas.cardList).toBe(cardListSchema);
        expect(schemas.listDetail).toBe(listDetailSchema);
        expect(schemas.planner).toBe(plannerSchema);
        expect(schemas.calendar).toBe(calendarSchema);
    });

    it("names the schema of a view type like its key", () => {
        for (const key of VIEW_TYPE_KEYS) {
            expect(viewTypeSchemas()[key].name).toBe(key);
        }
    });

    it("refuses a list key that two view types tell apart in another way", () => {
        const schema = viewTypeSchemas().table;
        const sameWay = { a: { schema, lists: { entries: "hid" as const } }, b: { schema, lists: { entries: "hid" as const } } };
        expect(viewTypeLists(sameWay)).toEqual({ variants: true, lists: { entries: "hid" } });

        const otherWay = { a: { schema, lists: { entries: "hid" as const } }, b: { schema, lists: { entries: { hid: "field" } } } };
        expect(() => viewTypeLists(otherWay)).toThrow('View type "b" uses the list "entries" in another way');
    });

    it("collects the merge lists of all view types", () => {
        expect(viewTypeLists()).toEqual({
            variants: true,
            lists: { columns: { hid: "field" }, rowActions: "hid", itemActions: "hid", capacities: { text: "key" } },
        });
    });
});

describe("view config type", () => {

    it("merges the lists inside the view type entry by entry", () => {
        const persistence = viewConfigType.persistence;
        const rule = persistence.kind === "migration" ? persistence.keys.find((key) => key.key === "viewType") : undefined;
        expect(rule?.merge).toEqual({
            variants: true,
            lists: { columns: { hid: "field" }, rowActions: "hid", itemActions: "hid", capacities: { text: "key" } },
        });
    });
});
