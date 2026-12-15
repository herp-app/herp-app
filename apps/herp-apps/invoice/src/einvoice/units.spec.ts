import { describe, expect, it } from "@jest/globals";
import { isKnownUnit, UNECE_UNIT_CODES, uneceUnitCode, UnknownUnitError } from "./units.js";

/**
 * @file Specs for the mapping of herp unit keys to UN/ECE Rec 20/21 unit codes.
 */

describe("uneceUnitCode", () => {
    it("maps the core units of herp", () => {
        expect(uneceUnitCode("piece")).toBe("H87");
        expect(uneceUnitCode("m")).toBe("MTR");
        expect(uneceUnitCode("m2")).toBe("MTK");
        expect(uneceUnitCode("m3")).toBe("MTQ");
        expect(uneceUnitCode("kg")).toBe("KGM");
        expect(uneceUnitCode("g")).toBe("GRM");
        expect(uneceUnitCode("t")).toBe("TNE");
        expect(uneceUnitCode("l")).toBe("LTR");
        expect(uneceUnitCode("ml")).toBe("MLT");
        expect(uneceUnitCode("h")).toBe("HUR");
        expect(uneceUnitCode("min")).toBe("MIN");
        expect(uneceUnitCode("s")).toBe("SEC");
        expect(uneceUnitCode("d")).toBe("DAY");
        expect(uneceUnitCode("mm")).toBe("MMT");
        expect(uneceUnitCode("cm")).toBe("CMT");
        expect(uneceUnitCode("km")).toBe("KMT");
        expect(uneceUnitCode("in")).toBe("INH");
        expect(uneceUnitCode("mm2")).toBe("MMK");
        expect(uneceUnitCode("cm2")).toBe("CMK");
    });

    it("maps the common extension units", () => {
        expect(uneceUnitCode("day")).toBe("DAY");
        expect(uneceUnitCode("week")).toBe("WEE");
        expect(uneceUnitCode("month")).toBe("MON");
        expect(uneceUnitCode("year")).toBe("ANN");
        expect(uneceUnitCode("set")).toBe("SET");
        expect(uneceUnitCode("pair")).toBe("PR");
        expect(uneceUnitCode("sheet")).toBe("XST");
        expect(uneceUnitCode("pack")).toBe("XPK");
        expect(uneceUnitCode("package")).toBe("XPK");
        expect(uneceUnitCode("roll")).toBe("XRO");
        expect(uneceUnitCode("box")).toBe("XBX");
        expect(uneceUnitCode("pallet")).toBe("XPX");
        expect(uneceUnitCode("unit")).toBe("C62");
        expect(uneceUnitCode("lumpSum")).toBe("LS");
        expect(uneceUnitCode("kWh")).toBe("KWH");
    });

    it("throws an UnknownUnitError for an unknown key instead of falling back to a default", () => {
        expect(() => uneceUnitCode("bucket")).toThrow(UnknownUnitError);
        expect(() => uneceUnitCode("")).toThrow(UnknownUnitError);
        expect(() => uneceUnitCode("PIECE")).toThrow(UnknownUnitError);
        try {
            uneceUnitCode("bucket");
        } catch (error) {
            expect(error).toBeInstanceOf(UnknownUnitError);
            expect((error as UnknownUnitError).unitKey).toBe("bucket");
            expect((error as UnknownUnitError).message).toContain("bucket");
        }
    });

    it("does not resolve keys of the object prototype", () => {
        expect(() => uneceUnitCode("toString")).toThrow(UnknownUnitError);
        expect(isKnownUnit("constructor")).toBe(false);
    });

    it("tells whether a key is known", () => {
        expect(isKnownUnit("piece")).toBe(true);
        expect(isKnownUnit("bucket")).toBe(false);
    });

    it("only uses codes of the shape of UN/ECE Rec 20/21", () => {
        for (const code of Object.values(UNECE_UNIT_CODES)) {
            expect(code).toMatch(/^[A-Z0-9]{2,3}$/);
        }
    });
});
