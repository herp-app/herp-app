import { toTermKey } from "./VocabularyResolver.js";

describe("toTermKey", () => {

    it("mints a readable camelCase key from a label", () => {
        expect(toTermKey("Signal red", [])).toBe("signalRed");
    });

    it("folds accents and umlauts instead of dropping them", () => {
        expect(toTermKey("Grün matt", [])).toBe("grunMatt");
        expect(toTermKey("Weiß", [])).toBe("weiss");
    });

    it("suffixes rather than collides, because a key in use must never be reassigned", () => {
        expect(toTermKey("Signal red", ["signalRed"])).toBe("signalRed2");
        expect(toTermKey("Signal red", ["signalRed", "signalRed2"])).toBe("signalRed3");
    });

    it("never starts a key with a digit", () => {
        expect(toTermKey("3M vinyl", [])).toBe("mVinyl");
    });

    it("falls back to a usable key when nothing survives normalisation", () => {
        expect(toTermKey("+++", [])).toBe("term");
    });
});
