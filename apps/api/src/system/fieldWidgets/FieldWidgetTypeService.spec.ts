import _ from 'lodash';
import TestSetup from '../../../test/TestSetup.js';
import FieldService from '../fields/FieldService.js';
import type { IFieldWidgetType } from './FieldWidgetType.js';
import FieldWidgetType from './FieldWidgetType.js';
import FieldWidgetTypeService from "./FieldWidgetTypeService.js";
import { withSharedOptions } from "./widgetTypes/sharedOptions.js";
import FieldWidgetTypeSchema from "./FieldWidgetTypeSchema.js";
import ValidationError from '../schemas/ValidationError.js';
import Widgets from "./widgetTypes/index.js";
import ConfigTypeRegistry from "../configTypes/ConfigTypeRegistry.js";

/**
 * @file The widget type registry: its code types and the configured types apps ship, loaded side by
 * side, their shared instance options (incl. label placement, on the effective schema only; the
 * frame is a card or a fieldset, `none` is gone), the
 * refusal of a document reusing a code hid, pending types and reload — and that the built-in config
 * type reaches all of it: a hid of either half resolves through ConfigTypeRegistry, pending types
 * with it for as long as they are pending, and its runtime's reload rebuilds the configured half only.
 */

const APP_HID = "App.aa0000000000000000000001";
const PRICE_TYPE_HID = "FieldWidgetType.aa0000000000000000000010";
const MULTILINE_TYPE_HID = "FieldWidgetType.61b9e2a62bc24cb4aa9440e7"; // a built-in (code) widget type
const BACKWARDS_LIST_TYPE_HID = "FieldWidgetType.62bab7138aa7ae27d6c61e85"; // the built-in backwards-reference list

/** An app-provided widget type as an app ships it in its config folder. */
function appWidgetType(overrides: Partial<IFieldWidgetType> = {}): IFieldWidgetType {
    return {
        _hid: PRICE_TYPE_HID,
        type: "fieldWidgetType",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "priceInput",
        label: "Price",
        widgetType: "input",
        forFieldsOf: "Field__document",
        source: { app: APP_HID, entry: "widgets/price.js", export: "priceInput" },
        ...overrides,
    };
}

describe("FieldWidgetType App Tests", () => {

    // Code types plus the one configured type the setup delivers.
    const numberOfTypes = Widgets.length + 1;

    const test = new TestSetup();

    beforeAll(async () => {
        test.disableSystemConfigurations();
        test.addConfiguration(appWidgetType());
        // A configured type that reuses a built-in hid must be ignored, never shadow the code type.
        test.addConfiguration(appWidgetType({ _hid: MULTILINE_TYPE_HID, name: "impostor" }));

        await test.beforeAll();
        await FieldService.getInstance().init();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it('smoke test', () => {
        expect(FieldWidgetTypeService.getInstance()).toBeInstanceOf(FieldWidgetTypeService);
    });

    it("should load all fieldWidgets", async () => {
        const fieldWidgetService = FieldWidgetTypeService.getInstance();
        await fieldWidgetService.init();

        expect(fieldWidgetService.getFieldWidgetTypes().length).toBe(numberOfTypes);
        expect(fieldWidgetService.getFieldWidgetTypes().data[0]).toBeInstanceOf(FieldWidgetType);
    });

    it("should return a specific fieldWidget", async () => {
        const fieldWidgetService = FieldWidgetTypeService.getInstance();
        await fieldWidgetService.init();
        const fieldWidget = fieldWidgetService.getFieldWidgetTypeById("FieldWidgetType.61b9e2a62bc24cb4aa9440e7");
        expect(fieldWidget.name).toBe("multiLine");
    });

    it("should return undefined of a not existing specific fieldWidget", async () => {
        const fieldWidgetService = FieldWidgetTypeService.getInstance();
        await fieldWidgetService.init();
        const fieldWidget = fieldWidgetService.getFieldWidgetTypeById("FieldWidgetType.5e464570b8bb5fe826741c97");
        expect(fieldWidget).toBeUndefined();
    });

    it("should return a paged list", async () => {
        const fieldWidgetService = FieldWidgetTypeService.getInstance();
        await fieldWidgetService.init();
        const result = fieldWidgetService.getFieldWidgetTypes({skip: 1, limit: 1});

        expect(result.length).toBe(numberOfTypes);
        expect(result.data).toHaveLength(1);
        expect(result.data[0]).toBeInstanceOf(FieldWidgetType);
    });


    describe("shared instance options of app-provided types", () => {
        it("merges hideLabel, frame and labelPlacement into an input type's schema and displayLabel and labelPlacement into a display type's, keeping the type's own options", () => {
            const input = withSharedOptions("input", { providerApp: { type: "field", bundle: "b", fieldType: "string", name: "providerApp", label: "Provider" } });
            expect(Object.keys(input)).toEqual(["hideLabel", "frame", "labelPlacement", "providerApp"]);
            expect((input.frame as { items?: Record<string, string> }).items).toEqual({ card: "Card", fieldset: "Fieldset" });
            expect((input.labelPlacement as { items?: Record<string, string> }).items).toEqual({ top: "Top", left: "Left" });
            expect(Object.keys(withSharedOptions("display", undefined))).toEqual(["displayLabel", "labelPlacement"]);
            // A type that names an option itself keeps its definition.
            const own = withSharedOptions("input", { frame: { type: "field", bundle: "b", fieldType: "string", name: "frame", label: "Mine" } });
            expect((own.frame as { label?: string }).label).toBe("Mine");
        });

        it("keeps the stored document as shipped: the options live on the effective schema only", async () => {
            const service = FieldWidgetTypeService.getInstance();
            await service.init();
            const configured = service.getFieldWidgetTypes().data.find((type) => type.isConfigured);
            expect(configured).toBeDefined();
            expect(Object.keys(configured?.configurationSchema ?? {})).not.toContain("frame");
            expect(Object.keys(configured?.effectiveConfigurationSchema ?? {})).toContain("frame");
            // A code type with a schema gains only the labelPlacement option; a schemaless one
            // stays schemaless, so its raw configuration is never validated and stripped.
            const builtIns = service.getFieldWidgetTypes().data.filter((type) => !type.isConfigured);
            const withSchema = builtIns.find((type) => type.configurationSchema !== undefined);
            expect(withSchema?.effectiveConfigurationSchema).toEqual({ labelPlacement: expect.anything(), ...withSchema?.configurationSchema });
            const schemaless = builtIns.find((type) => type.configurationSchema === undefined);
            expect(schemaless?.effectiveConfigurationSchema).toBeUndefined();
        });

        it("has no `none` frame: a type refuses it, and the backwards-reference list has no frame option", async () => {
            const schema = new FieldWidgetTypeSchema();
            expect(() => schema.build(appWidgetType({ frame: "none" } as unknown as Partial<IFieldWidgetType>))).toThrow(ValidationError);
            expect(schema.build(appWidgetType({ frame: "fieldset" })).values.frame).toBe("fieldset");

            const service = FieldWidgetTypeService.getInstance();
            await service.init();
            const backwardsList = service.getFieldWidgetTypeById(BACKWARDS_LIST_TYPE_HID);
            expect(backwardsList.name).toBe("referenceBackwardsInputDefault");
            expect(Object.keys(backwardsList.configurationSchema ?? {})).not.toContain("frame");
        });
    });

    describe("configured (app-provided) widget types", () => {

        it("loads a configured type from the configurations with its source", async () => {
            const service = FieldWidgetTypeService.getInstance();
            await service.init();

            const type = service.getFieldWidgetTypeById(PRICE_TYPE_HID);
            expect(type).toBeInstanceOf(FieldWidgetType);
            expect(type.isConfigured).toBe(true);
            expect(type.source).toEqual({ app: APP_HID, entry: "widgets/price.js", export: "priceInput" });
            expect(type.forFieldsOf).toBe("Field__document");
        });

        it("keeps the code types without a source", async () => {
            const service = FieldWidgetTypeService.getInstance();
            const type = service.getFieldWidgetTypeById(MULTILINE_TYPE_HID);
            expect(type.isConfigured).toBe(false);
            expect(type.source).toBeUndefined();
        });

        it("ignores a configured type that reuses a built-in hid", async () => {
            const service = FieldWidgetTypeService.getInstance();
            await service.init();

            expect(service.getFieldWidgetTypeById(MULTILINE_TYPE_HID).name).toBe("multiLine");
            expect(service.getFieldWidgetTypes().data.filter((t) => t._hid.toString() === MULTILINE_TYPE_HID)).toHaveLength(1);
        });

        it("filters configured types like code types", async () => {
            const service = FieldWidgetTypeService.getInstance();
            const result = service.getFieldWidgetTypes({ filter: { widgetType: "input", forFieldsOf: "Field__document" } });
            expect(result.data.some((t) => t._hid.toString() === PRICE_TYPE_HID)).toBe(true);
        });

        it("rebuilds the configured half on reload and leaves the code types alone", async () => {
            const service = FieldWidgetTypeService.getInstance();
            await service.reload();
            await service.reload();

            expect(service.getFieldWidgetTypes().length).toBe(numberOfTypes);
            expect(service.getFieldWidgetTypeById(PRICE_TYPE_HID)).toBeDefined();
            expect(service.getFieldWidgetTypeById(MULTILINE_TYPE_HID).name).toBe("multiLine");
        });

        it("registers pending types only for the duration of the callback", async () => {
            const service = FieldWidgetTypeService.getInstance();
            const pendingHid = "FieldWidgetType.aa0000000000000000000011";
            const pending = appWidgetType({ _hid: pendingHid, name: "priceDisplay", widgetType: "display" });

            const seenInside = await service.withPendingTypes([pending], async () => service.getFieldWidgetTypeById(pendingHid) !== undefined);

            expect(seenInside).toBe(true);
            expect(service.getFieldWidgetTypeById(pendingHid)).toBeUndefined();
        });

        it("keeps an already registered type after the callback, and the delivered version is seen inside", async () => {
            const service = FieldWidgetTypeService.getInstance();
            await service.reload();
            const delivered = appWidgetType({ label: "Price (new version)" });

            const labelInside = await service.withPendingTypes([delivered], async () => service.getFieldWidgetTypeById(PRICE_TYPE_HID)?.label);

            expect(labelInside).toBe("Price (new version)");
            expect(service.getFieldWidgetTypeById(PRICE_TYPE_HID)?.label).toBe("Price");
            expect(service.getFieldWidgetTypes().length).toBe(numberOfTypes);
        });

        it("keeps an already registered type when the callback throws", async () => {
            const service = FieldWidgetTypeService.getInstance();
            await service.reload();

            await expect(service.withPendingTypes([appWidgetType({ label: "Price (new version)" })], async () => { throw new Error("invalid delivery"); })).rejects.toThrow("invalid delivery");
            expect(service.getFieldWidgetTypeById(PRICE_TYPE_HID)?.label).toBe("Price");
        });

        it("removes pending types even when the callback throws", async () => {
            const service = FieldWidgetTypeService.getInstance();
            const pendingHid = "FieldWidgetType.aa0000000000000000000012";
            const pending = appWidgetType({ _hid: pendingHid, name: "priceCell" });

            await expect(service.withPendingTypes([pending], async () => { throw new Error("boom"); })).rejects.toThrow("boom");
            expect(service.getFieldWidgetTypeById(pendingHid)).toBeUndefined();
        });

        it("refuses an entry that could escape the app's UI root", () => {
            const schema = new FieldWidgetTypeSchema();
            for (const entry of ["../widgets/price.js", "/widgets/price.js", "https://evil.example/x.js", "widgets\\price.js"]) {
                expect(() => schema.build(appWidgetType({ source: { app: APP_HID, entry } }))).toThrow(ValidationError);
            }
            expect(schema.build(appWidgetType({ source: { app: APP_HID, entry: "widgets/nested/price.js" } })).source.entry).toBe("widgets/nested/price.js");
        });
    });

    describe("through the config type registry", () => {
        const registry = ConfigTypeRegistry.getInstance();

        it("resolves a code type and a configured type, the code type over a document reusing its hid, and misses any other hid", async () => {
            const service = FieldWidgetTypeService.getInstance();

            const code = await registry.resolve(MULTILINE_TYPE_HID);
            expect(code).toBe(service.getFieldWidgetTypeById(MULTILINE_TYPE_HID));
            expect(code).toMatchObject({ name: "multiLine", isConfigured: false });

            const configured = await registry.resolve(PRICE_TYPE_HID);
            expect(configured).toBe(service.getFieldWidgetTypeById(PRICE_TYPE_HID));
            expect(configured).toMatchObject({ name: "priceInput", isConfigured: true });

            expect(await registry.resolve("FieldWidgetType.5e464570b8bb5fe826741c97")).toBeUndefined();
        });

        it("resolves a pending type only for the duration of the callback", async () => {
            const service = FieldWidgetTypeService.getInstance();
            const pendingHid = "FieldWidgetType.aa0000000000000000000013";
            const pending = appWidgetType({ _hid: pendingHid, name: "priceBadge", widgetType: "display" });

            const seenInside = await service.withPendingTypes([pending], () => registry.resolve(pendingHid));

            expect(seenInside).toMatchObject({ name: "priceBadge" });
            expect(await registry.resolve(pendingHid)).toBeUndefined();
        });

        it("rebuilds the configured half through its runtime's reload and leaves the code types alone", async () => {
            const service = FieldWidgetTypeService.getInstance();
            const code = service.getFieldWidgetTypeById(MULTILINE_TYPE_HID);
            const configured = service.getFieldWidgetTypeById(PRICE_TYPE_HID);

            await (await registry.runtimeOf("fieldWidgetType")).reload?.();

            expect(service.getFieldWidgetTypes().length).toBe(numberOfTypes);
            expect(await registry.resolve(MULTILINE_TYPE_HID)).toBe(code);
            const rebuilt = await registry.resolve(PRICE_TYPE_HID);
            expect(rebuilt).toBeInstanceOf(FieldWidgetType);
            expect(rebuilt).not.toBe(configured);
        });
    });

});