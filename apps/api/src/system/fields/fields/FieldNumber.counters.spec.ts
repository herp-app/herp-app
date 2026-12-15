import { jest } from "@jest/globals";
import type { PreparedFieldValues } from "../../schemas/ISchema.js";
import type { ICounterDraw } from "../../counters/CounterService.js";
import type { IFieldNumber } from "./FieldNumber.js";

/**
 * @file Tests of a number field whose default draws from a counter (`{{index(name)}}`, the kanban
 * weights): the number is drawn in a write's preparation pass only, never by a read. A counter
 * default has no scope: the configuration refuses one.
 */

const next = jest.fn<(name: string) => Promise<ICounterDraw>>();

jest.unstable_mockModule("../../counters/CounterService.js", () => ({
    default: { getInstance: () => ({ next }) },
}));

const { default: FieldNumber } = await import("./FieldNumber.js");
const { ValidationMode } = await import("../../schemas/ISchema.js");

describe("FieldNumber counter defaults", () => {
    const configuration: IFieldNumber = {
        type: "field",
        name: "statusWeight",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "number",
        label: "Weight",
        optional: false,
        defaultValue: "{{index(inquiryStatusWeight)}}",
    };

    beforeEach(() => {
        next.mockReset();
        next.mockImplementation(async (name: string) => ({ name, value: 41, periodKey: null }));
    });

    const makeField = () => {
        const field = new FieldNumber(configuration);
        field.setPath(["statusWeight"]);
        return field;
    };

    it("draws the weight in a write's preparation pass and uses it", async () => {
        const field = makeField();
        const result = await field.prepare({ values: {}, path: field.path, allocateCounters: true });
        const prepared: PreparedFieldValues = new Map([["statusWeight", result]]);

        expect(field.validate({ validationMode: ValidationMode.create, prepared })).toBe(41);
        expect(next).toHaveBeenCalledTimes(1);
    });

    it("leaves a record without a weight empty on a read instead of drawing one", async () => {
        const field = makeField();

        expect(field.validate({ validationMode: ValidationMode.saveRead })).toBeUndefined();
        expect(await field.prepare({ values: {}, path: field.path })).toBeUndefined();
        expect(next).not.toHaveBeenCalled();
    });

    it("draws nothing when the record already has a weight", async () => {
        const field = makeField();

        expect(await field.prepare({ values: { statusWeight: 7 }, path: field.path, allocateCounters: true })).toBeUndefined();
        expect(await field.prepare({ values: {}, valuesBefore: { statusWeight: 7 }, path: field.path, allocateCounters: true })).toBeUndefined();
        expect(next).not.toHaveBeenCalled();
    });

    it("refuses a counter default with a scope, or with a colon in the counter name", () => {
        for (const defaultValue of ["{{index(inquiryStatusWeight;1;scope:record:/status)}}", "{{index(inquiry:StatusWeight)}}"]) {
            expect(() => new FieldNumber({ ...configuration, defaultValue })).toThrow();
        }
        expect(() => new FieldNumber({ ...configuration, defaultValue: "{{index(inquiryStatusWeight)}}" })).not.toThrow();
    });

    it("keeps resolving a default without counters as before", () => {
        const field = new FieldNumber({ ...configuration, defaultValue: "5" });

        expect(field.validate({ validationMode: ValidationMode.create })).toBe(5);
    });
});
