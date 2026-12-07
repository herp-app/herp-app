import type { IValues } from "../../../fields/BaseCollection.js";
import Schema from "../../../schemas/Schema.js";
import InputDateDefault from "./InputDateDefault.js";

/**
 * @file Specs of the configuration of the default date input. A widget can turn on the time
 * (withTime) and set the minutes between two times (minuteStep, 1 to 60). Both are optional, so a
 * widget without configuration stays a day-only input.
 */

/**
 * Builds a widget configuration against a copy of the widget type's configuration schema. A load
 * gives a field without hid a new one, so the copy keeps the hid check below honest.
 */
function build(configuration: IValues): IValues {
    const schema = InputDateDefault.configurationSchema;
    if (!schema) {
        throw new Error("the date input has no configuration schema");
    }
    return new Schema("FieldWidgetConfiguration", { generateHid: false }).load(structuredClone(schema)).build(configuration).values;
}

describe("InputDateDefault configuration", () => {
    it("takes the time and a minute step", () => {
        expect(build({ withTime: true, minuteStep: 15 })).toMatchObject({ withTime: true, minuteStep: 15 });
    });

    it("takes an empty configuration, the day-only input", () => {
        const values = build({});
        expect(values.withTime).toBeFalsy();
        expect(values.minuteStep).toBeUndefined();
    });

    it("names both options as fields with their own hids", () => {
        const schema = InputDateDefault.configurationSchema ?? {};
        expect(schema.withTime).toMatchObject({ fieldType: "boolean", name: "withTime", optional: true });
        expect(schema.minuteStep).toMatchObject({ fieldType: "number", name: "minuteStep", optional: true });
        expect(String(schema.withTime?._hid)).toMatch(/^Field__boolean\.[0-9a-f]{24}$/);
        expect(String(schema.minuteStep?._hid)).toMatch(/^Field__number\.[0-9a-f]{24}$/);
    });

    it.each([0, -5, 61, "every"])("refuses the minute step %p", (minuteStep) => {
        expect(() => build({ withTime: true, minuteStep })).toThrow();
    });

    it("refuses a time switch that is not a boolean", () => {
        expect(() => build({ withTime: "yes" })).toThrow();
    });
});
