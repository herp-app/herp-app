import _ from 'lodash';
import type { ExpressionType } from 'herp-expressions';
import TestSetup from '../../../test/TestSetup.js';
import FieldService from '../fields/FieldService.js';
import type { IFieldWidgetType } from './FieldWidgetType.js';
import FieldWidgetType from './FieldWidgetType.js';
import FieldWidgetTypeService from "./FieldWidgetTypeService.js";
import { withSharedOptions } from "./widgetTypes/sharedOptions.js";
import FieldWidgetTypeSchema from "./FieldWidgetTypeSchema.js";
import ValidationError from '../schemas/ValidationError.js';
import Schema from '../schemas/Schema.js';
import Widgets from "./widgetTypes/index.js";
import ConfigTypeRegistry from "../configTypes/ConfigTypeRegistry.js";

/**
 * @file The widget type registry: its code types and the configured types apps ship, loaded side by
 * side, their shared instance options (incl. label placement, on the effective schema only; the
 * frame is a card or a fieldset, `none` is gone), the
 * refusal of a document reusing a code hid, pending types and reload — and that the built-in config
 * type reaches all of it: a hid of either half resolves through ConfigTypeRegistry, pending types
 * with it for as long as they are pending, and its runtime's reload rebuilds the configured half only.
 * Every reference widget type offers the label override (`labelTemplate`, pills stored as written) and no
 * label field: a left over `labelField` in a configuration is dropped when it is validated.
 * Also the options of the field selector types and of the workflow trigger selector.
 */

/**
 * @file Specs of the widget type registry: the code types (incl. the core bindings input and the
 * pill types its picker scope may allow), the configured (app-provided) types with their source,
 * pending types during an install, and the shared instance options merged into app types. The
 * dateRange widget types need the field type dateRange to be registered.
 */

const APP_HID = "App.aa0000000000000000000001";
const PRICE_TYPE_HID = "FieldWidgetType.aa0000000000000000000010";
const MULTILINE_TYPE_HID = "FieldWidgetType.61b9e2a62bc24cb4aa9440e7"; // a built-in (code) widget type
const BINDINGS_TYPE_HID = "FieldWidgetType.6adbdc9282f4ab741b4cd837"; // the core bindings input (keyValue)

/** Every pill type the expression picker can offer: `text` is plain text, a `depending` pill is never offered. */
const OFFERED_PILL_TYPES: Record<Exclude<ExpressionType, "text" | "depending">, true> = {
    context: true, config: true, date: true, index: true, parentIndex: true, generate: true,
    user: true, mention: true, link: true, menuLink: true, translation: true, translate: true,
};
const BACKWARDS_LIST_TYPE_HID = "FieldWidgetType.62bab7138aa7ae27d6c61e85"; // the built-in backwards-reference list
const DATE_RANGE_INPUT_HID = "FieldWidgetType.6b05efe76403450778306cc4"; // the built-in dateRange input
const DATE_RANGE_DISPLAY_HID = "FieldWidgetType.6b05efe89944e82d4a1ed08f"; // the built-in dateRange display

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

    // Needs the field type dateRange registered, else forFieldsOf "Field__dateRange" is refused.
    it("offers the dateRange input and display widget types for Field__dateRange", async () => {
        const service = FieldWidgetTypeService.getInstance();
        await service.init();
        const input = service.getFieldWidgetTypeById(DATE_RANGE_INPUT_HID);
        const display = service.getFieldWidgetTypeById(DATE_RANGE_DISPLAY_HID);
        expect(input).toMatchObject({ widgetType: "input", forFieldsOf: "Field__dateRange" });
        expect(display).toMatchObject({ widgetType: "display", forFieldsOf: "Field__dateRange" });
        expect(input.isConfigured).toBe(false);
        expect(display.isConfigured).toBe(false);
        const inputs = service.getFieldWidgetTypes({ filter: { widgetType: "input", forFieldsOf: "Field__dateRange" } });
        expect(inputs.data.map((type) => type._hid.toString())).toEqual([DATE_RANGE_INPUT_HID]);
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


    describe("the field selectors", () => {
        it("offers typed paths as an optional boolean option of the multiple selector only", async () => {
            const fieldWidgetService = FieldWidgetTypeService.getInstance();
            await fieldWidgetService.init();

            const multiple = fieldWidgetService.getFieldWidgetTypeById("FieldWidgetType.6af43532ca6cf70b30b86064");
            expect(multiple.name).toBe("stringMultipleFieldSelector");
            expect(multiple.multiple).toBe(true);
            expect(multiple.configurationSchema?.paths).toMatchObject({ type: "field", fieldType: "boolean", optional: true, name: "paths" });
            expect(multiple.configurationSchema?.entityField).toMatchObject({ fieldType: "string", optional: true });

            const single = fieldWidgetService.getFieldWidgetTypeById("FieldWidgetType.6a27e00200000000000000d1");
            expect(single.name).toBe("stringFieldSelector");
            expect(single.configurationSchema?.paths).toBeUndefined();
        });

        it("offers a list of field types as an optional option of both selectors", async () => {
            const fieldWidgetService = FieldWidgetTypeService.getInstance();
            await fieldWidgetService.init();

            for (const hid of ["FieldWidgetType.6a27e00200000000000000d1", "FieldWidgetType.6af43532ca6cf70b30b86064"]) {
                const fieldTypes = fieldWidgetService.getFieldWidgetTypeById(hid).configurationSchema?.fieldTypes;
                expect(fieldTypes).toMatchObject({ type: "field", fieldType: "multiple", optional: true, name: "fieldTypes", items: { fieldType: "string" } });
            }
        });
    });

    describe("the workflow trigger selector", () => {
        it("is an input type for a string with the workflow field and the trigger source as options", async () => {
            const fieldWidgetService = FieldWidgetTypeService.getInstance();
            await fieldWidgetService.init();

            const selector = fieldWidgetService.getFieldWidgetTypeById("FieldWidgetType.6b0854b8f25980e1e2bb0c0a");
            expect(selector).toMatchObject({ name: "stringWorkflowTriggerSelector", widgetType: "input", forFieldsOf: "Field__string" });
            expect(selector.configurationSchema?.workflowField).toMatchObject({ type: "field", fieldType: "string", optional: true, name: "workflowField" });
            expect(selector.configurationSchema?.source).toMatchObject({
                type: "field", fieldType: "enumeration", optional: true, name: "source", defaultValue: "manual",
                items: { manual: "Manual", menu: "Menu", mobile: "Mobile" },
            });
        });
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
            for (const entry of [
                "../widgets/price.js", "/widgets/price.js", "https://evil.example/x.js", "widgets\\price.js",
                // A browser decodes %2e%2e to "..", and "?" or "#" would break the version in the url.
                "%2e%2e/%2e%2e/other/ui/x.js", "widgets/price.js?x=1", "widgets/price.js#top", "./price.js", "widgets//price.js",
            ]) {
                expect(() => schema.build(appWidgetType({ source: { app: APP_HID, entry } }))).toThrow(ValidationError);
            }
            expect(schema.build(appWidgetType({ source: { app: APP_HID, entry: "widgets/nested/price.js" } })).source.entry).toBe("widgets/nested/price.js");
        });
    });

    describe("core bindings input widget type", () => {
        it("is a built-in input type for keyValue fields, offered to every keyValue field", () => {
            const service = FieldWidgetTypeService.getInstance();
            const type = service.getFieldWidgetTypeById(BINDINGS_TYPE_HID);
            expect(type).toBeInstanceOf(FieldWidgetType);
            expect(type.isConfigured).toBe(false);
            expect(type.name).toBe("keyValueBindings");
            expect(type.widgetType).toBe("input");
            expect(type.forFieldsOf).toBe("Field__keyValue");
            expect(type.systemOnly).toBeFalsy();
            const offered = service.getFieldWidgetTypes({ filter: { widgetType: "input", forFieldsOf: "Field__keyValue" } });
            expect(offered.data.map((t) => t._hid.toString())).toContain(BINDINGS_TYPE_HID);
        });

        it("declares the target structure, the bindable fields and the picker scope as its configuration", () => {
            const schema = FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(BINDINGS_TYPE_HID).configurationSchema ?? {};
            expect(Object.keys(schema)).toEqual(["hideLabel", "targetField", "bindableFields", "dataInputScope"]);
            expect(schema.targetField).toMatchObject({ fieldType: "string" });
            expect(schema.bindableFields).toMatchObject({ fieldType: "multiple", optional: true, items: { fieldType: "string" } });
            const scope = schema.dataInputScope as { fieldType?: string; fields?: Record<string, { fieldType?: string; items?: { fieldType?: string; items?: Record<string, string> } }> };
            expect(scope.fieldType).toBe("document");
            expect(Object.keys(scope.fields ?? {})).toEqual(["contextKeys", "excludeContextKeys", "pillTypes"]);
            expect(scope.fields?.contextKeys?.items?.fieldType).toBe("string");
            expect(scope.fields?.excludeContextKeys?.items?.fieldType).toBe("string");
            expect(scope.fields?.pillTypes?.items?.fieldType).toBe("enumeration");
            expect(Object.keys(scope.fields?.pillTypes?.items?.items ?? {}).sort()).toEqual(Object.keys(OFFERED_PILL_TYPES).sort());
        });

        /** An instance configuration validated the way FieldWidgetSchema validates it. */
        function buildConfiguration(configuration: Record<string, unknown>): Record<string, unknown> {
            const type = FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(BINDINGS_TYPE_HID);
            const schema = new Schema("FieldWidgetConfiguration", { generateHid: false }).setPath(["configuration"]).load(type.effectiveConfigurationSchema ?? {});
            return schema.build({ _hid: "", ...configuration }).values as Record<string, unknown>;
        }

        it("validates an instance configuration like the calculator's and the routing's", () => {
            const calculator = buildConfiguration({
                targetField: "calculationBlocks.blocks",
                dataInputScope: { _hid: "", contextKeys: ["hostContext"], pillTypes: ["context"] },
            });
            expect(calculator.targetField).toBe("calculationBlocks.blocks");
            expect(calculator.dataInputScope).toMatchObject({ contextKeys: ["hostContext"], pillTypes: ["context"] });

            const routing = buildConfiguration({ targetField: "steps", bindableFields: ["print.printFile", "manual"] });
            expect(routing.bindableFields).toEqual(["print.printFile", "manual"]);
        });

        it("accepts every pill type the picker offers", () => {
            const pillTypes = Object.keys(OFFERED_PILL_TYPES);
            expect(buildConfiguration({ targetField: "steps", dataInputScope: { _hid: "", pillTypes } }).dataInputScope).toMatchObject({ pillTypes });
        });

        it("refuses a pill type the expressions do not know", () => {
            expect(() => buildConfiguration({ targetField: "steps", dataInputScope: { _hid: "", pillTypes: ["nope"] } })).toThrow(ValidationError);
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

    describe("label override of the reference widget types", () => {
        /** Every widget type that shows the label of a referenced record. */
        const REFERENCE_LABEL_TYPES: Record<string, string> = {
            referenceInputDefault: "FieldWidgetType.627cb10a2f2a48156ea2b8ef",
            referenceInputValueSticky: "FieldWidgetType.67ce1a01b3f4e7a1c0d5f001",
            referenceInputViewForm: "FieldWidgetType.61eeaa5692274c16cd0d386c",
            referenceMultipleInputViewForm: "FieldWidgetType.63f32c2196873b87f976b832",
            referenceDefaultDisplay: "FieldWidgetType.6283793bf9d3d7a91279cbd5",
            referenceBackwardsInputDefault: "FieldWidgetType.62bab7138aa7ae27d6c61e85",
            referenceBackwardsDefaultDisplay: "FieldWidgetType.62bab957b419df63d78bedb4",
            referenceMultipleDefault: "FieldWidgetType.6283aff62eafe453b57be8a1",
            referenceMultipleModal: "FieldWidgetType.6920eef100000000000000a1",
            referenceMultipleDefaultDisplay: "FieldWidgetType.6283b01a50894e1fd60293c2",
        };

        it.each(Object.entries(REFERENCE_LABEL_TYPES))("%s offers the label override with stored pills and no label field", (_name, hid) => {
            const type = FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(hid);
            const schema = type.configurationSchema ?? {};
            expect(schema.labelField).toBeUndefined();
            expect(schema.labelTemplate).toMatchObject({
                fieldType: "string",
                name: "labelTemplate",
                label: "Label override",
                optional: true,
                expressions: { mode: "store", allowed: ["context"] },
            });
            expect(String(schema.labelTemplate?._hid ?? "")).toMatch(/^Field__string\.[0-9a-f]{24}$/);
        });

        it("gives every label override its own stable hid and keeps the one of the reference display", () => {
            const hids = Object.values(REFERENCE_LABEL_TYPES).map((hid) =>
                String(FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(hid).configurationSchema?.labelTemplate?._hid ?? ""));
            expect(new Set(hids).size).toBe(hids.length);
            expect(hids).toContain("Field__string.6283793bf9d3d7a91279cbd6");
        });

        it("keeps a label override as written and drops a left over label field and template key", () => {
            const type = FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(REFERENCE_LABEL_TYPES.referenceInputDefault);
            const schema = new Schema("FieldWidgetConfiguration", { generateHid: false }).setPath(["configuration"]).load(type.effectiveConfigurationSchema ?? {});
            const template = "{{context(referencedContent:/name;defaultValue:-)}}, {{context(referencedContent:/product.title;defaultValue:-)}}";
            const configuration = schema.build({ _hid: "", labelField: "name, city", template: "old", labelTemplate: template }).values as Record<string, unknown>;
            expect(configuration.labelTemplate).toBe(template);
            expect(configuration).not.toHaveProperty("labelField");
            expect(configuration).not.toHaveProperty("template");
        });
    });

});