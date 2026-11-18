import { jest } from '@jest/globals';
import type { IList } from "herp-types";

/**
 * @file Specs of ListService (seeded and configured lists, additive merges, item validation) and of
 * the enumeration items a list feeds: every list item, without its key, becomes the field's item
 * document; a deactivated item stays readable and is refused on authoring.
 */

const getConfigurationsByType = jest.fn<(type: string) => Promise<Array<unknown>>>();

jest.unstable_mockModule('../configurations/ConfigurationService.js', () => ({
    default: { getInstance: () => ({ getConfigurationsByType }) },
}));

const { default: ListService } = await import("./ListService.js");
const { default: FieldEnumeration } = await import("../fields/fields/FieldEnumeration.js");
const { ValidationMode } = await import("../schemas/ISchema.js");

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

function statusList(overrides?: Partial<IList>): IList {
    return {
        type: "list",
        bundle: BUNDLE,
        name: "orderStatus",
        label: "Order Status",
        itemFields: {
            color: { fieldType: "string", optional: true },
        },
        items: [
            { key: "open", label: "Open", color: "#4caf50" },
            { key: "done", label: "Done" },
        ],
        ...(overrides ?? {}),
    };
}

async function initWith(configs: Array<IList>) {
    getConfigurationsByType.mockResolvedValue(configs);
    const service = ListService.getInstance();
    await service.init();
    return service;
}

describe("ListService", () => {

    it("loads the core seeds", async () => {
        const service = await initWith([]);

        const m2 = service.getList("units")?.getItem("m2");
        expect(m2).toMatchObject({ label: "Square meter", symbol: "m²", dimension: "area", factor: 1 });

        expect(service.getList("currencies")?.getItem("EUR")).toMatchObject({ minorUnits: 2 });
        expect(service.getList("currencies")?.getItem("JPY")).toMatchObject({ minorUnits: 0 });
        expect(service.getList("countries")?.getItem("DE")).toMatchObject({ label: "Germany", symbol: "🇩🇪" });
        expect(service.getList("languages")?.getItem("de")).toMatchObject({ label: "German", symbol: "Deutsch" });
        expect(service.getList("timezones")?.getItem("Europe/Berlin")).toBeDefined();
    });

    it("registers an admin list and validates its items against base + itemFields", async () => {
        const service = await initWith([statusList()]);
        expect(service.getList("orderStatus")?.getItem("open")).toMatchObject({ color: "#4caf50" });
    });

    it("rejects a list whose item carries an undeclared field", async () => {
        const service = await initWith([statusList({
            items: [{ key: "open", label: "Open", priority: 1 }],
        })]);
        expect(service.getList("orderStatus")).toBeUndefined();
    });

    it("merges an extension additively into a seeded list", async () => {
        const service = await initWith([{
            type: "list", bundle: BUNDLE, name: "units", label: "Units",
            items: [{ key: "sheet", label: "Sheet", dimension: "count" }],
        } as IList]);

        expect(service.getList("units")?.getItem("sheet")).toMatchObject({ dimension: "count" });
        expect(service.getList("units")?.getItem("m2")).toBeDefined();
    });

    it("allows deactivating a seeded item but rejects redefining it", async () => {
        const deactivate = await initWith([{
            type: "list", bundle: BUNDLE, name: "units", label: "Units",
            items: [{ key: "km", active: false } as IList["items"][number]],
        } as IList]);
        expect(deactivate.getList("units")?.getItem("km")?.active).toBe(false);

        const redefine = await initWith([{
            type: "list", bundle: BUNDLE, name: "units", label: "Units",
            items: [{ key: "km", label: "Kilometre", dimension: "length", factor: 1000 }],
        } as IList]);
        // whole config rejected → seed untouched
        expect(redefine.getList("units")?.getItem("km")?.label).toBe("Kilometer");
        expect(redefine.getList("units")?.getItem("km")?.active).not.toBe(false);
    });

    it("rejects a config that tries to change seeded itemFields", async () => {
        const service = await initWith([{
            type: "list", bundle: BUNDLE, name: "units", label: "Units",
            itemFields: { dimension: { fieldType: "string" } },
            items: [{ key: "sheet", label: "Sheet", dimension: "count" }],
        } as unknown as IList]);
        expect(service.getList("units")?.getItem("sheet")).toBeUndefined();
    });

    it("filters items by a subset match", async () => {
        const service = await initWith([]);
        const areas = service.getItems("units", { dimension: "area" });
        expect(areas.map((item) => item.key).sort()).toEqual(["cm2", "m2", "mm2"]);
    });
});

describe("FieldEnumeration itemsSource", () => {

    function makeField(options: Record<string, unknown>) {
        return new FieldEnumeration({
            _hid: "Field__enumeration.6a88d8c19bc876ae4968eaad",
            type: "field",
            bundle: BUNDLE,
            name: "unit",
            label: "Unit",
            fieldType: "enumeration",
            items: undefined as unknown as { [key: string]: string },
            optional: true,
            options,
        });
    }

    it("resolves items and itemsMeta from a list, narrowed by itemsFilter", async () => {
        await initWith([]);
        const field = makeField({ itemsSource: "units", itemsFilter: { dimension: "area" } });

        // Each item is the list item without its key: label plus the list's item fields.
        expect(Object.keys(field.items)).toEqual(["mm2", "cm2", "m2"]);
        expect(field.items.m2).toMatchObject({ label: "Square meter", symbol: "m²", dimension: "area", factor: 1 });
        expect(field.getDefinition().itemsMeta?.m2).toMatchObject({ symbol: "m²", dimension: "area", factor: 1 });
        expect(field.validate({ validationMode: ValidationMode.create }, "m2")).toBe("m2");
        expect(() => field.validate({ validationMode: ValidationMode.create }, "kg")).toThrow();
    });

    it("keeps deactivated items readable but rejects them on authoring", async () => {
        await initWith([{
            type: "list", bundle: BUNDLE, name: "units", label: "Units",
            items: [{ key: "km", active: false } as IList["items"][number]],
        } as IList]);
        const field = makeField({ itemsSource: "units", itemsFilter: { dimension: "length" } });

        expect(field.validate({ validationMode: ValidationMode.saveLoad }, "km")).toBe("km");
        expect(field.validate({ validationMode: ValidationMode.update }, "km", "km")).toBe("km");
        expect(() => field.validate({ validationMode: ValidationMode.create }, "km")).toThrow(/no longer offered/);
    });
});
