import { jest } from '@jest/globals';

const getConfigurationsByType = jest.fn<() => Promise<Array<unknown>>>().mockResolvedValue([]);
jest.unstable_mockModule('../../configurations/ConfigurationService.js', () => ({
    default: { getInstance: () => ({ getConfigurationsByType }) },
}));

const { default: ListService } = await import("../../lists/ListService.js");
const { default: FieldMeasure } = await import("./FieldMeasure.js");
const { ValidationMode } = await import("../../schemas/ISchema.js");

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

beforeAll(async () => {
    await ListService.getInstance().init();
});

function makeField(options: Record<string, unknown>, optional = true) {
    return new FieldMeasure({
        _hid: "Field__measure.6a8d70b988ae3a513fa03f70",
        type: "field",
        bundle: BUNDLE,
        name: "price",
        label: "Price",
        fieldType: "measure",
        optional,
        options: options as never,
    });
}

const create = { validationMode: ValidationMode.create };

describe("FieldMeasure", () => {

    it("validates amount + unit and derives baseAmount from the unit factor", () => {
        const field = makeField({ dimension: "duration" });
        expect(field.validate(create, { amount: 15, unit: "min" })).toEqual({ amount: 15, unit: "min", baseAmount: 900 });
    });

    it("rejects an amount without a unit and a unit outside the dimension", () => {
        const field = makeField({ dimension: "area" });
        expect(() => field.validate(create, { amount: 5 })).toThrow(/amount and a unit/);
        expect(() => field.validate(create, { amount: 5, unit: "kg" })).toThrow();
        expect(field.validate(create, { amount: 5, unit: "cm2" })).toEqual({ amount: 5, unit: "cm2", baseAmount: 5 * 0.0001 });
    });

    it("restricts units to the configured subset", () => {
        const field = makeField({ dimension: "currency", units: ["EUR"] });
        expect(() => field.validate(create, { amount: 1, unit: "USD" })).toThrow();
        expect(field.validate(create, { amount: 1, unit: "EUR" })).toMatchObject({ unit: "EUR" });
    });

    it("rounds currency amounts to the currency's minor units and ignores incoming baseAmount", () => {
        const field = makeField({ dimension: "currency" });
        expect(field.validate(create, { amount: 12.999, unit: "EUR", baseAmount: 999 }))
            .toEqual({ amount: 13, unit: "EUR", baseAmount: 13 });
        expect(field.validate(create, { amount: 12.4, unit: "JPY" }))
            .toEqual({ amount: 12, unit: "JPY", baseAmount: 12 });
    });

    it("honours an explicit precision", () => {
        const field = makeField({ dimension: "currency", precision: 4 });
        expect(field.validate(create, { amount: 0.00351, unit: "EUR" }))
            .toEqual({ amount: 0.0035, unit: "EUR", baseAmount: 0.0035 });
    });

    it("treats an empty value as unset and enforces required", () => {
        expect(makeField({ dimension: "count" }).validate(create, undefined)).toBeUndefined();
        expect(makeField({ dimension: "count" }).validate(create, {})).toBeUndefined();
        expect(() => makeField({ dimension: "count" }, false).validate(create, undefined)).toThrow(/required/);
    });

    it("normalizes to the storage unit before rounding", () => {
        const field = makeField({ dimension: "length", units: ["mm", "cm", "m", "in"], normalizeTo: "mm" });
        expect(field.validate(create, { amount: 5, unit: "in" })).toEqual({ amount: 127, unit: "mm", baseAmount: 127 * 0.001 });
        expect(field.validate(create, { amount: 1.2, unit: "m" })).toEqual({ amount: 1200, unit: "mm", baseAmount: 1200 * 0.001 });
        expect(field.validate(create, { amount: 80, unit: "mm" })).toEqual({ amount: 80, unit: "mm", baseAmount: 0.08 });
    });

    it("rejects a broken normalizeTo configuration at construction", () => {
        expect(() => makeField({ dimension: "length", normalizeTo: "kg" })).toThrow(/not a convertible unit/);
        expect(() => makeField({ dimension: "length", units: ["cm"], normalizeTo: "mm" })).toThrow(/part of the field's units/);
    });

    it("exposes the components in its definition, including unit itemsMeta", () => {
        const field = makeField({ dimension: "mass" });
        const definition = field.getDefinition() as unknown as { fields: { unit: { items: Record<string, string>, itemsMeta?: Record<string, { symbol?: string }> } } };
        expect(Object.keys(definition.fields.unit.items).sort()).toEqual(["g", "kg", "t"]);
        expect(definition.fields.unit.itemsMeta?.kg?.symbol).toBe("kg");
    });
});
