import { jest } from "@jest/globals";
import Resolver from "../resolver/Resolver.js";
import { populateViewType } from "./viewTypePopulate.js";

/**
 * @file Specs of the extra populate step of a view type. The table populates the display widgets
 * of its columns. The other view types have no extra step.
 */

describe("populateViewType", () => {

    const widgetValues = { _hid: "FieldWidget.111111111111111111111111", name: "myWidget" };

    afterEach(() => {
        jest.restoreAllMocks();
    });

    // Resolver.resolve answers with a widget for the known hid and throws for every other hid.
    const mockResolver = () => jest.spyOn(Resolver, "resolve").mockImplementation((async (type: string, hid: string) => {
        if (type === "FieldWidget" && hid === widgetValues._hid) {
            return { cloneValues: () => ({ ...widgetValues }) };
        }
        throw new Error("not found");
    }) as unknown as typeof Resolver.resolve);

    it("populates a column widget that is still a hid", async () => {
        mockResolver();
        const viewType = { table: { columns: [{ field: "Field.1", widget: widgetValues._hid }, { field: "Field.2" }] } };

        await populateViewType(viewType);

        expect(viewType.table.columns[0].widget).toEqual(widgetValues);
        expect(viewType.table.columns[1]).toEqual({ field: "Field.2" });
    });

    it("leaves a column widget that is already populated", async () => {
        const resolve = mockResolver();
        const populated = { _hid: "FieldWidget.222222222222222222222222", name: "other" };
        const viewType = { table: { columns: [{ field: "Field.1", widget: populated }] } };

        await populateViewType(viewType);

        expect(viewType.table.columns[0].widget).toBe(populated);
        expect(resolve).not.toHaveBeenCalled();
    });

    it("drops a column widget that can not be resolved", async () => {
        mockResolver();
        const viewType = { table: { columns: [{ field: "Field.1", widget: "FieldWidget.999999999999999999999999" }] } };

        await populateViewType(viewType);

        expect(viewType.table.columns[0]).toEqual({ field: "Field.1" });
    });

    it("goes on with the next columns after a widget that can not be resolved", async () => {
        mockResolver();
        const viewType = { table: { columns: [
            { field: "Field.1", widget: "FieldWidget.999999999999999999999999" },
            { field: "Field.2", widget: widgetValues._hid },
            { field: "Field.3", widget: "FieldWidget.888888888888888888888888" },
        ] } };

        await populateViewType(viewType);

        expect(viewType.table.columns[0]).toEqual({ field: "Field.1" });
        expect(viewType.table.columns[1].widget).toEqual(widgetValues);
        expect(viewType.table.columns[2]).toEqual({ field: "Field.3" });
    });

    it("does nothing for a table without columns", async () => {
        mockResolver();
        await expect(populateViewType({ table: {} })).resolves.toBeUndefined();
    });

    // The config looks like table columns with a widget. So the table step would change it.
    it.each(["kanban", "cardList", "listDetail"])("does nothing for %s, it has no extra step", async (key) => {
        const resolve = mockResolver();
        const viewType = { [key]: { columns: [{ field: "Field.1", widget: widgetValues._hid }] } };

        await populateViewType(viewType);

        expect(viewType).toEqual({ [key]: { columns: [{ field: "Field.1", widget: widgetValues._hid }] } });
        expect(resolve).not.toHaveBeenCalled();
    });

    it("does not fail for a kanban, its columns are a field and no list", async () => {
        const resolve = mockResolver();
        const viewType = { kanban: { columns: "Field.1", weight: "Field.2", cardDisplay: "Display.1" } };

        await populateViewType(viewType);

        expect(viewType).toEqual({ kanban: { columns: "Field.1", weight: "Field.2", cardDisplay: "Display.1" } });
        expect(resolve).not.toHaveBeenCalled();
    });

    it("does nothing for a view without a view type", async () => {
        mockResolver();
        await expect(populateViewType({})).resolves.toBeUndefined();
        await expect(populateViewType(undefined)).resolves.toBeUndefined();
    });
});
