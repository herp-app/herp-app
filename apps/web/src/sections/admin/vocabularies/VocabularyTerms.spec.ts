import { describe, expect, it } from "vitest";
import { termPatches } from "./VocabularyTerms";

/**
 * @file Tests of termPatches: which term writes a saved terms form of the vocabulary manager sends,
 * with the colour sent only when it changed and an emptied colour sent as null.
 */

const terms = {
    signalRed: { label: "Signal red", active: true, color: "red" },
    mossGreen: { label: "Moss green", active: true },
};

describe("termPatches", () => {
    it("sends nothing for an untouched form", () => {
        expect(termPatches(terms, {
            signalRed: { label: "Signal red", active: true, color: "red" },
            mossGreen: { label: "Moss green", active: true, color: null },
        })).toEqual([]);
    });

    it("sends a new colour and leaves the colour out when only the label changed", () => {
        expect(termPatches(terms, {
            signalRed: { label: "Crimson", active: true, color: "red" },
            mossGreen: { label: "Moss green", active: true, color: "#2e7d32" },
        })).toEqual([
            { key: "signalRed", body: { label: "Crimson", active: true } },
            { key: "mossGreen", body: { label: "Moss green", active: true, color: "#2e7d32" } },
        ]);
    });

    it("sends null for an emptied colour", () => {
        expect(termPatches(terms, {
            signalRed: { label: "Signal red", active: true, color: null },
        })).toEqual([{ key: "signalRed", body: { label: "Signal red", active: true, color: null } }]);
        expect(termPatches(terms, {
            signalRed: { label: "Signal red", active: true, color: "" },
        })).toEqual([{ key: "signalRed", body: { label: "Signal red", active: true, color: null } }]);
    });

    it("sends a retired term without touching its colour", () => {
        expect(termPatches(terms, {
            signalRed: { label: "Signal red", active: false, color: "red" },
        })).toEqual([{ key: "signalRed", body: { label: "Signal red", active: false } }]);
    });
});
