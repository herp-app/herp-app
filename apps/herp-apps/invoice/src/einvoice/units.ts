/**
 * @file Maps herp unit keys (the core list `units` and the usual admin extensions) to UN/ECE
 * Recommendation 20 / 21 unit codes, as EN 16931 needs them for BT-130 and BT-150. Every code here is in
 * the EN 16931 code list (checked against BR-CL-23 of the CEN schematron 1.3.16). An unknown key throws
 * an UnknownUnitError: the caller must see it, a silent default would put a wrong unit on an invoice.
 *
 * "piece" maps to H87 ("piece", Rec 20): the code that names exactly what herp's unit means and the one
 * the ZUGFeRD/Factur-X sample invoices use for Stück. C62 ("one") is a dimensionless count; it stays
 * available as the key "unit" for things counted without being pieces. Both codes pass every validator.
 */

/** herp unit key to UN/ECE Rec 20/21 code. */
export const UNECE_UNIT_CODES: Readonly<Record<string, string>> = Object.freeze({
    // count
    piece: "H87",
    unit: "C62",
    set: "SET",
    pair: "PR",
    lumpSum: "LS",
    // length
    mm: "MMT",
    cm: "CMT",
    m: "MTR",
    km: "KMT",
    in: "INH",
    // area
    mm2: "MMK",
    cm2: "CMK",
    m2: "MTK",
    // volume
    ml: "MLT",
    l: "LTR",
    m3: "MTQ",
    // mass
    g: "GRM",
    kg: "KGM",
    t: "TNE",
    // duration
    s: "SEC",
    min: "MIN",
    h: "HUR",
    d: "DAY",
    day: "DAY",
    week: "WEE",
    month: "MON",
    year: "ANN",
    // energy
    kWh: "KWH",
    // packaging (Rec 21 package types, X-prefixed)
    sheet: "XST",
    pack: "XPK",
    package: "XPK",
    roll: "XRO",
    box: "XBX",
    carton: "XCT",
    bag: "XBG",
    pallet: "XPX",
});

/** Thrown for a herp unit key without a UN/ECE code. */
export class UnknownUnitError extends Error {
    readonly unitKey: string;

    constructor(unitKey: string) {
        super(`The unit "${unitKey}" has no UN/ECE Rec 20/21 code for the e-invoice. Add it to UNECE_UNIT_CODES or freeze a unit code on the position.`);
        this.name = "UnknownUnitError";
        this.unitKey = unitKey;
    }
}

/** Whether the herp unit key has a UN/ECE code. */
export function isKnownUnit(unitKey: string): boolean {
    return Object.prototype.hasOwnProperty.call(UNECE_UNIT_CODES, unitKey);
}

/** The UN/ECE Rec 20/21 code of a herp unit key. Throws an UnknownUnitError for an unknown key. */
export function uneceUnitCode(unitKey: string): string {
    if (!isKnownUnit(unitKey)) {
        throw new UnknownUnitError(unitKey);
    }
    return UNECE_UNIT_CODES[unitKey];
}
