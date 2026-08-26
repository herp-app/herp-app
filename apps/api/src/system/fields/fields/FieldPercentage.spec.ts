import FieldPercentage from "./FieldPercentage.js";
import { ValidationMode } from "../../schemas/ISchema.js";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const create = { validationMode: ValidationMode.create };

function makeField(options?: Record<string, unknown>, optional = true) {
    return new FieldPercentage({
        _hid: "Field__percentage.6a8dfe2b95f86ef2632e99cb",
        type: "field",
        bundle: BUNDLE,
        name: "taxRate",
        label: "Tax Rate",
        fieldType: "percentage",
        optional,
        ...(options ? { options } : {}),
    });
}

describe("FieldPercentage", () => {
    it("stores the fraction as-is", () => {
        expect(makeField().validate(create, 0.19)).toBe(0.19);
    });

    it("enforces fraction-form bounds", () => {
        const field = makeField({ min: 0, max: 1 });
        expect(() => field.validate(create, 19)).toThrow();
        expect(field.validate(create, 1)).toBe(1);
    });

    it("rounds to the configured precision", () => {
        expect(makeField({ precision: 4 }).validate(create, 0.12345)).toBe(0.1235);
    });

    it("enforces required and passes resets through", () => {
        expect(() => makeField(undefined, false).validate(create, undefined)).toThrow();
        expect(makeField().validate({ validationMode: ValidationMode.update }, null, 0.5)).toBeUndefined();
    });
});
