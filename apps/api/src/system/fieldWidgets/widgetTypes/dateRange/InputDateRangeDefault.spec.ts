import type { IValues } from "../../../fields/BaseCollection.js";
import Schema from "../../../schemas/Schema.js";
import TestSetup from "../../../../../test/TestSetup.js";
import FieldService from "../../../fields/FieldService.js";
import FieldWidgetTypeSchema from "../../FieldWidgetTypeSchema.js";
import widgetList from "../index.js";
import InputDateRangeDefault from "./InputDateRangeDefault.js";

/**
 * @file Specs of the default input widget type of a dateRange field. It is registered in the widget
 * list for Field__dateRange. Its options are the minute step (1 to 60) and withSeconds for time
 * tracking to the second, both optional. The registry check needs the field type dateRange (step E5).
 */

/**
 * Builds a widget configuration against a copy of the widget type's configuration schema. A load
 * gives a field without hid a new one, so the copy keeps the hid check below honest.
 */
function build(configuration: IValues): IValues {
    const schema = InputDateRangeDefault.configurationSchema;
    if (!schema) {
        throw new Error("the date range input has no configuration schema");
    }
    return new Schema("FieldWidgetConfiguration", { generateHid: false }).load(structuredClone(schema)).build(configuration).values;
}

describe("InputDateRangeDefault", () => {
    it("is an input for dateRange fields with its own hid", () => {
        expect(InputDateRangeDefault).toMatchObject({
            _hid: "FieldWidgetType.6b05efe76403450778306cc4",
            type: "fieldWidgetType",
            widgetType: "input",
            forFieldsOf: "Field__dateRange",
            name: "default",
        });
    });

    it("is in the widget list once", () => {
        const found = widgetList.filter((type) => type._hid === InputDateRangeDefault._hid);
        expect(found).toHaveLength(1);
    });

    it("is the only input for dateRange fields in the list", () => {
        const inputs = widgetList.filter((type) => type.forFieldsOf === "Field__dateRange" && type.widgetType === "input");
        expect(inputs.map((type) => type._hid)).toEqual([InputDateRangeDefault._hid]);
    });

    it("takes a minute step", () => {
        expect(build({ minuteStep: 15 })).toMatchObject({ minuteStep: 15 });
    });

    it("takes withSeconds for time tracking to the second", () => {
        expect(build({ withSeconds: true })).toMatchObject({ withSeconds: true });
    });

    it("takes an empty configuration", () => {
        const values = build({});
        expect(values.minuteStep).toBeUndefined();
        expect(values.withSeconds).toBeUndefined();
    });

    it("names the minute step as an optional number field with its own hid", () => {
        const schema = InputDateRangeDefault.configurationSchema ?? {};
        expect(Object.keys(schema)).toEqual(["minuteStep", "withSeconds"]);
        expect(schema.minuteStep).toMatchObject({ fieldType: "number", name: "minuteStep", optional: true });
        expect(String(schema.minuteStep?._hid)).toBe("Field__number.6b05efe8aa4509389aae8494");
    });

    it("names withSeconds as an optional boolean field with its own hid", () => {
        const schema = InputDateRangeDefault.configurationSchema ?? {};
        expect(schema.withSeconds).toMatchObject({ fieldType: "boolean", name: "withSeconds", optional: true });
        expect(String(schema.withSeconds?._hid)).toBe("Field__boolean.6b05f15343ea302a85df42a3");
    });

    it.each([0, -5, 61, "every"])("refuses the minute step %p", (minuteStep) => {
        expect(() => build({ minuteStep })).toThrow();
    });
});

describe("InputDateRangeDefault registration", () => {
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
        expect(() => new FieldWidgetTypeSchema().build(InputDateRangeDefault)).not.toThrow();
    });
});
