import { heuristicLabel, referenceLabel } from "./referenceLabel.js";

describe("referenceLabel", () => {
    it("prefers the label the API resolved", () => {
        expect(referenceLabel({ _hid: "Content__a__b.000000000000000000000001", _label: " K-42 · Alu ", name: "ignored" })).toBe("K-42 · Alu");
    });

    it("falls back to the heuristic, then to the hid", () => {
        expect(referenceLabel({ _hid: "Content__a__b.000000000000000000000001", number: "A-1" })).toBe("A-1");
        expect(referenceLabel({ _hid: "Content__a__b.000000000000000000000001", _label: "" })).toBe("Content__a__b.000000000000000000000001");
    });

    it("skips system fields and hid-shaped strings in the heuristic", () => {
        expect(heuristicLabel({ _hid: "x.000000000000000000000001", createdBy: "u", parent: "Content__a__b.000000000000000000000001", note: "hello" })).toBe("hello");
    });
});
