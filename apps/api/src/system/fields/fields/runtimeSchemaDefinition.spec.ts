import { jest } from '@jest/globals';
import type { ISchema as ISchemaBase } from "herp-types";

const getConfigurationsByType = jest.fn<() => Promise<Array<unknown>>>().mockResolvedValue([]);
jest.unstable_mockModule('../../configurations/ConfigurationService.js', () => ({
    default: { getInstance: () => ({ getConfigurationsByType }) },
}));

const { default: ListService } = await import("../../lists/ListService.js");
const { toRuntimeSchemaDefinition } = await import("./runtimeSchemaDefinition.js");

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

interface IHydratedMeasure {
    fieldType: string;
    name: string;
    label: string;
    optional?: boolean;
    defaultValue?: unknown;
    options?: Record<string, unknown>;
    fields?: { unit?: { items?: Record<string, unknown>; itemsMeta?: Record<string, { symbol?: unknown }> } };
    defaultInputWidget?: unknown;
}

beforeAll(async () => {
    await ListService.getInstance().init();
});

/** A measure entry the way the schema designer stores it on a product type. */
function measureEntry(name: string, units: Array<string>, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        _hid: "Field__measure.9a3b680a732c921f38d34a27",
        type: "field",
        bundle: BUNDLE,
        fieldType: "measure",
        name,
        label: name,
        optional: false,
        options: { units, dimension: "length", normalizeTo: "mm", precision: 2 },
        ...extra,
    };
}

describe("toRuntimeSchemaDefinition", () => {

    it("composes a measure entry with its unit enumeration (single unit)", () => {
        const schema = { dicke: measureEntry("dicke", ["mm"]) } as unknown as ISchemaBase;
        const out = toRuntimeSchemaDefinition(schema, "test") as unknown as { dicke: IHydratedMeasure };

        expect(out.dicke.fieldType).toBe("measure");
        expect(out.dicke.name).toBe("dicke");
        expect(out.dicke.optional).toBe(false);
        expect(out.dicke.options).toMatchObject({ units: ["mm"], dimension: "length", normalizeTo: "mm" });
        expect(Object.keys(out.dicke.fields?.unit?.items ?? {})).toEqual(["mm"]);
        expect(out.dicke.fields?.unit?.itemsMeta?.mm?.symbol).toBeDefined();
    });

    it("restricts the unit items to the configured subset and keeps the default value", () => {
        const schema = {
            breite: measureEntry("breite", ["mm", "cm", "m"], { optional: true, defaultValue: { amount: 100, unit: "mm" } }),
        } as unknown as ISchemaBase;
        const out = toRuntimeSchemaDefinition(schema, "test") as unknown as { breite: IHydratedMeasure };

        expect(Object.keys(out.breite.fields?.unit?.items ?? {}).sort()).toEqual(["cm", "m", "mm"]);
        expect(out.breite.defaultValue).toEqual({ amount: 100, unit: "mm" });
        expect(out.breite.optional).toBe(true);
    });

    it("reattaches an embedded widget object after composing", () => {
        const widget = { widgetType: "FieldWidgetType.62bab7138aa7ae27d6c61e85", configuration: { step: 0.5 } };
        const schema = { dicke: measureEntry("dicke", ["mm"], { defaultInputWidget: widget }) } as unknown as ISchemaBase;
        const out = toRuntimeSchemaDefinition(schema, "test") as unknown as { dicke: IHydratedMeasure };

        expect(out.dicke.defaultInputWidget).toEqual(widget);
        expect(out.dicke.fields?.unit?.items).toBeDefined();
    });

    it("passes scalar entries through their field class unchanged in substance", () => {
        const schema = {
            finish: { type: "field", bundle: BUNDLE, fieldType: "string", name: "finish", label: "Finish", optional: true, description: "Surface" },
        } as unknown as ISchemaBase;
        const out = toRuntimeSchemaDefinition(schema, "test") as unknown as { finish: { fieldType: string; description: string; optional: boolean } };

        expect(out.finish.fieldType).toBe("string");
        expect(out.finish.description).toBe("Surface");
        expect(out.finish.optional).toBe(true);
    });

    it("leaves an entry its field class rejects untouched and still composes its siblings", () => {
        const broken = measureEntry("broken", ["mm"], { options: { units: ["mm"], dimension: "length", normalizeTo: "cm" } });
        const schema = { broken, dicke: measureEntry("dicke", ["mm"]) } as unknown as ISchemaBase;
        const out = toRuntimeSchemaDefinition(schema, "test") as unknown as { broken: unknown; dicke: IHydratedMeasure };

        expect(out.broken).toEqual(broken);
        expect(Object.keys(out.dicke.fields?.unit?.items ?? {})).toEqual(["mm"]);
    });

    it("returns the entries sorted by order, unordered ones last, and keeps each order", () => {
        const schema = {
            legacy: { type: "field", bundle: BUNDLE, fieldType: "string", name: "legacy", label: "Legacy", optional: true },
            breite: measureEntry("breite", ["mm"], { order: 1 }),
            finish: { type: "field", bundle: BUNDLE, fieldType: "string", name: "finish", label: "Finish", optional: true, order: 0 },
        } as unknown as ISchemaBase;
        const out = toRuntimeSchemaDefinition(schema, "test") as unknown as Record<string, { order?: number; fields?: unknown }>;

        expect(Object.keys(out)).toEqual(["finish", "breite", "legacy"]);
        expect(out.finish.order).toBe(0);
        expect(out.breite.order).toBe(1);
        expect(out.breite.fields).toBeDefined(); // still hydrated through its field class
        expect("order" in out.legacy).toBe(false);
    });

    it("passes non-object entries through", () => {
        const schema = { ghost: "Field__string.60225da27a5b7d4bff0bf776" } as unknown as ISchemaBase;
        expect(toRuntimeSchemaDefinition(schema, "test")).toEqual(schema);
    });
});
