import FieldDateOnly, { isDateOnly } from "./FieldDateOnly.js";
import { ValidationMode } from "../../schemas/ISchema.js";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const create = { validationMode: ValidationMode.create };

function makeField(optional = true) {
    return new FieldDateOnly({
        _hid: "Field__dateOnly.6a8dff148e504814cdaf8cd4",
        type: "field", bundle: BUNDLE, name: "deliveryDate", label: "Delivery Date",
        fieldType: "dateOnly", optional,
    });
}

describe("FieldDateOnly", () => {
    it("accepts and returns a plain calendar date", () => {
        expect(makeField().validate(create, "2026-08-21")).toBe("2026-08-21");
    });

    it("rejects malformed and impossible dates", () => {
        expect(() => makeField().validate(create, "21.08.2026")).toThrow();
        expect(() => makeField().validate(create, "2026-02-30")).toThrow();
        expect(isDateOnly("2024-02-29")).toBe(true);
        expect(isDateOnly("2023-02-29")).toBe(false);
    });

    it("collapses a Date instance to its LOCAL calendar day", () => {
        // local midnight — must never shift a day through UTC conversion
        expect(makeField().validate(create, new Date(2026, 7, 21, 0, 0, 0))).toBe("2026-08-21");
        expect(makeField().validate(create, new Date(2026, 7, 21, 23, 59, 0))).toBe("2026-08-21");
    });

    it("collapses an ISO date-time string to its LOCAL calendar day", () => {
        // `{{date(now-5y)}}` in a filter resolves to an instant — the field means that day.
        const local = new Date(2026, 8, 8, 15, 19, 58);
        expect(makeField().validate(create, local.toISOString())).toBe("2026-09-08");
        expect(makeField().validate(create, "2026-09-08T13:19:58")).toBe("2026-09-08");
        expect(() => makeField().validate(create, "2026-13-40T99:99:00Z")).toThrow();
    });

    it("enforces required, keeps stored values on read", () => {
        expect(() => makeField(false).validate(create, undefined)).toThrow(/required/);
        expect(makeField().validate({ validationMode: ValidationMode.saveLoad }, "2026-08-21")).toBe("2026-08-21");
    });
});
