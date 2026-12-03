import type { IValues } from "../../../fields/BaseCollection.js";
import Schema from "../../../schemas/Schema.js";
import TestSetup from "../../../../../test/TestSetup.js";
import FieldService from "../../../fields/FieldService.js";
import FieldWidgetTypeSchema from "../../FieldWidgetTypeSchema.js";
import widgetList from "../index.js";
import DisplayDateRangeDefault from "./DisplayDateRangeDefault.js";

/**
 * @file Specs of the default display widget type of a dateRange field. It is registered in the
 * widget list for Field__dateRange. Its options are the label, the variant and an optional format.
 * A dateRange value has no recurrence yet, so there is no showRecurrence option. The registry check
 * needs the field type dateRange.
 */

/**
 * Builds a widget configuration against a copy of the widget type's configuration schema. A load
 * gives a field without hid a new one, so the copy keeps the hid check below honest.
 */
function build(configuration: IValues): IValues {
    const schema = DisplayDateRangeDefault.configurationSchema;
    if (!schema) {
        throw new Error("the date range display has no configuration schema");
    }
    return new Schema("FieldWidgetConfiguration", { generateHid: false }).load(structuredClone(schema)).build(configuration).values;
}

describe("DisplayDateRangeDefault", () => {
    it("is a display for dateRange fields with its own hid", () => {
        expect(DisplayDateRangeDefault).toMatchObject({
            _hid: "FieldWidgetType.6b05efe89944e82d4a1ed08f",
            type: "fieldWidgetType",
            widgetType: "display",
            forFieldsOf: "Field__dateRange",
            name: "default",
        });
    });

    it("is in the widget list once", () => {
        const found = widgetList.filter((type) => type._hid === DisplayDateRangeDefault._hid);
        expect(found).toHaveLength(1);
    });

    it("is the only display for dateRange fields in the list", () => {
        const displays = widgetList.filter((type) => type.forFieldsOf === "Field__dateRange" && type.widgetType === "display");
        expect(displays.map((type) => type._hid)).toEqual([DisplayDateRangeDefault._hid]);
    });

    it("takes a format", () => {
        expect(build({ format: "dd.MM.yyyy HH:mm" })).toMatchObject({ format: "dd.MM.yyyy HH:mm" });
    });

    it("takes an empty configuration, the locale range format", () => {
        expect(build({}).format).toBeUndefined();
    });

    it("has the label, the variant and the format, but no recurrence option", () => {
        const schema = DisplayDateRangeDefault.configurationSchema ?? {};
        expect(Object.keys(schema)).toEqual(["displayLabel", "variant", "format"]);
        expect(schema.format).toMatchObject({ fieldType: "string", name: "format", optional: true });
        expect(String(schema.format?._hid)).toBe("Field__string.6b05efe8b52f09a269837786");
    });

    it("refuses a format that is not text", () => {
        expect(() => build({ format: 5 })).toThrow();
    });
});

describe("DisplayDateRangeDefault registration", () => {
    const test = new TestSetup();

    beforeAll(async () => {
        test.disableSystemConfigurations();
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

    // Red until the field type dateRange is registered, else forFieldsOf "Field__dateRange" is refused.
    it("can be registered, the widget type schema builds it", () => {
        expect(() => new FieldWidgetTypeSchema().build(DisplayDateRangeDefault)).not.toThrow();
    });
});
