import type { IView } from "herp-types";
import { VIEW_TYPE_KEYS } from "herp-types";
import { describe, expect, it } from "vitest";
import { VIEW_TYPE_BEHAVIORS, viewBlockSettingsOf, viewTypeBehaviorOf } from "./viewTypeBehaviors";

/**
 * @file Tests the runtime registry of the view types: the query and settings a view type starts
 * with, the references it lets the list populate, if it loads again on an update, and where the
 * block settings of a view are read from.
 */

const entity = {
    fields: {
        position: { name: "orderPosition", fieldType: "number" },
        customer: { name: "orderCustomer", fieldType: "reference" },
        title: { name: "orderTitle", fieldType: "string" },
    },
};

const viewWith = (viewType: Record<string, unknown>) => ({ entity, viewType } as unknown as IView);

describe("VIEW_TYPE_BEHAVIORS", () => {

    it("has an entry for every view type", () => {
        expect(Object.keys(VIEW_TYPE_BEHAVIORS).sort()).toEqual([...VIEW_TYPE_KEYS].sort());
    });

    it("only the list + detail view loads again on every update", () => {
        const reloading = VIEW_TYPE_KEYS.filter((key) => VIEW_TYPE_BEHAVIORS[key].refetchOnUpdate === true);
        expect(reloading).toEqual(["listDetail"]);
    });
});

describe("viewTypeBehaviorOf", () => {

    it("gives the entry of the view type that is set", () => {
        expect(viewTypeBehaviorOf(viewWith({ kanban: {} }))).toBe(VIEW_TYPE_BEHAVIORS.kanban);
        expect(viewTypeBehaviorOf(viewWith({ _hid: "x", listDetail: {} }))).toBe(VIEW_TYPE_BEHAVIORS.listDetail);
    });

    it("gives an empty entry for a view without a view type", () => {
        expect(viewTypeBehaviorOf(viewWith({}))).toEqual({});
        expect(viewTypeBehaviorOf({} as IView)).toEqual({});
    });

    it("a kanban starts sorted by its weight field, under the key the entity has for it", () => {
        const kanban = viewWith({ kanban: { weight: entity.fields.position } });
        expect(viewTypeBehaviorOf(kanban).defaultQuery?.(kanban)).toEqual({ sort: { position: -1 } });
    });

    it("a kanban without a weight field starts without a sort", () => {
        const kanban = viewWith({ kanban: {} });
        expect(viewTypeBehaviorOf(kanban).defaultQuery?.(kanban)).toEqual({});
    });

    it("gives the settings a view type starts with", () => {
        expect(viewTypeBehaviorOf(viewWith({ kanban: {} })).defaultSettings).toEqual({ type: "kanbanSettings", scrollColumnsSeparately: true });
        expect(viewTypeBehaviorOf(viewWith({ table: {} })).defaultSettings).toEqual({ type: "tableSettings" });
        expect(viewTypeBehaviorOf(viewWith({ cardList: {} })).defaultSettings).toBeUndefined();
        expect(viewTypeBehaviorOf(viewWith({ listDetail: {} })).defaultSettings).toBeUndefined();
    });

    it("a table lets the list populate its reference columns", () => {
        const table = viewWith({ table: { columns: [{ field: entity.fields.title }, { field: entity.fields.customer }] } });
        expect(viewTypeBehaviorOf(table).populate?.(table)).toEqual(["customer"]);
    });

    it("a table uses the name of the field when the entity does not know it", () => {
        const table = viewWith({ table: { columns: [{ field: { name: "unknownRef", fieldType: "reference" } }] } });
        expect(viewTypeBehaviorOf(table).populate?.(table)).toEqual(["unknownRef"]);
    });

    it("a table without a reference column asks for no populate", () => {
        const table = viewWith({ table: { columns: [{ field: entity.fields.title }] } });
        expect(viewTypeBehaviorOf(table).populate?.(table)).toBeUndefined();
        const empty = viewWith({ table: {} });
        expect(viewTypeBehaviorOf(empty).populate?.(empty)).toBeUndefined();
    });
});

describe("viewBlockSettingsOf", () => {

    it.each([...VIEW_TYPE_KEYS])("reads the block settings of a %s view", (key) => {
        const settings = { disableSorting: true, disablePagination: true };
        expect(viewBlockSettingsOf(viewWith({ [key]: { settings } }))).toBe(settings);
    });

    it("gives empty settings when the view type has none or no view type is set", () => {
        expect(viewBlockSettingsOf(viewWith({ cardList: {} }))).toEqual({});
        expect(viewBlockSettingsOf(viewWith({}))).toEqual({});
    });
});
