import FieldPhone from "./FieldPhone.js";
import { ValidationMode } from "../../schemas/ISchema.js";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const create = { validationMode: ValidationMode.create };

function makeField(options?: Record<string, unknown>, optional = true) {
    return new FieldPhone({
        _hid: "Field__phone.6a8dfff4932cf39a6be115f2",
        type: "field", bundle: BUNDLE, name: "phone", label: "Phone",
        fieldType: "phone", optional,
        ...(options ? { options } : {}),
    });
}

describe("FieldPhone", () => {
    it("normalizes every variant of a number to the same E.164 value", () => {
        const field = makeField({ defaultRegion: "DE" });
        expect(field.validate(create, "0170 1234567")).toBe("+491701234567");
        expect(field.validate(create, "+49 170 1234567")).toBe("+491701234567");
        expect(field.validate(create, "0170-123-4567")).toBe("+491701234567");
    });

    it("requires international form without a default region", () => {
        const field = makeField();
        expect(field.validate(create, "+491701234567")).toBe("+491701234567");
        expect(() => field.validate(create, "0170 1234567")).toThrow(/international/);
    });

    it("rejects garbage on authoring but passes stored values through on read", () => {
        const field = makeField({ defaultRegion: "DE" });
        expect(() => field.validate(create, "not a number")).toThrow();
        expect(field.validate({ validationMode: ValidationMode.saveLoad }, "0170/legacy")).toBe("0170/legacy");
    });
});
