import { jest } from '@jest/globals';

/**
 * @file Tests of the dateOnly field type: plain calendar days, and moments (a Date or ISO text with
 * Z or an offset) that are cut to their day in the zone of the record's tenant. The preparation
 * pass finds that zone through a mocked TenantService. A build without that pass cuts in UTC, never
 * in the zone of the process. ISO text without an offset already is a local time, its day is kept.
 */

const TENANT_BERLIN = "Content__system__tenants.6b0602809423629940d313c7";
const TENANT_DEFAULT = "Content__system__tenants.6b060280b177f93ffd8386bd";

let tenantZones: Record<string, string | undefined> = {};
const getTimeZone = jest.fn(async (hid?: string): Promise<string | undefined> => tenantZones[hid ?? TENANT_DEFAULT]);

jest.unstable_mockModule('../../tenants/TenantService.js', () => ({
    default: { getInstance: () => ({ getTimeZone }) },
}));

const { default: FieldDateOnly, isDateOnly } = await import("./FieldDateOnly.js");
const { ValidationMode } = await import("../../schemas/ISchema.js");

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const create = { validationMode: ValidationMode.create };

function makeField(optional = true) {
    const field = new FieldDateOnly({
        _hid: "Field__dateOnly.6a8dff148e504814cdaf8cd4",
        type: "field", bundle: BUNDLE, name: "deliveryDate", label: "Delivery Date",
        fieldType: "dateOnly", optional,
    });
    field.setPath(["deliveryDate"]);
    return field;
}

/** What the preparation pass hands to validate for the field at ["deliveryDate"]. */
function inZone(timeZone: string) {
    return { ...create, prepared: new Map<string, unknown>([["deliveryDate", { timeZone }]]) };
}

/** 23:30 UTC on 2026-11-23 is already 2026-11-24 in Berlin and Auckland, still 2026-11-23 in Los Angeles. */
const LATE_EVENING_UTC = "2026-11-23T23:30:00Z";

beforeEach(() => {
    tenantZones = { [TENANT_BERLIN]: "Europe/Berlin", [TENANT_DEFAULT]: "Pacific/Auckland" };
    getTimeZone.mockClear();
});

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

    it("cuts a Date to its day in the prepared zone", () => {
        const moment = new Date(LATE_EVENING_UTC);
        expect(makeField().validate(inZone("Europe/Berlin"), moment)).toBe("2026-11-24");
        expect(makeField().validate(inZone("America/Los_Angeles"), moment)).toBe("2026-11-23");
        expect(makeField().validate(inZone("Pacific/Auckland"), moment)).toBe("2026-11-24");
    });

    it("cuts ISO text with Z or an offset to its day in the prepared zone", () => {
        // `{{date(now-5y)}}` in a workflow resolves to a moment, the field means that day.
        expect(makeField().validate(inZone("Europe/Berlin"), LATE_EVENING_UTC)).toBe("2026-11-24");
        expect(makeField().validate(inZone("Europe/Berlin"), "2026-11-23T23:30:00.000Z")).toBe("2026-11-24");
        expect(makeField().validate(inZone("America/Los_Angeles"), "2026-11-24T01:30:00+01:00")).toBe("2026-11-23");
        expect(() => makeField().validate(inZone("Europe/Berlin"), "2026-13-40T99:99:00Z")).toThrow(/not a valid date/);
    });

    it("cuts a moment in UTC when no zone was prepared, never in the zone of the process", () => {
        expect(makeField().validate(create, new Date(LATE_EVENING_UTC))).toBe("2026-11-23");
        expect(makeField().validate(create, LATE_EVENING_UTC)).toBe("2026-11-23");
        expect(makeField().validate(create, new Date(Date.UTC(2026, 7, 21, 0, 0, 0)))).toBe("2026-08-21");
    });

    it("keeps the day of ISO text without an offset, it already is a local time", () => {
        expect(makeField().validate(inZone("Pacific/Auckland"), "2026-09-08T23:19:58")).toBe("2026-09-08");
        expect(makeField().validate(create, "2026-09-08T00:30")).toBe("2026-09-08");
        expect(() => makeField().validate(create, "2026-13-40T09:00")).toThrow(/not a valid date/);
    });

    it("refuses ISO text without an offset when its time is impossible or garbage follows", () => {
        expect(makeField().validate(create, "2026-09-08T23:19:58.896")).toBe("2026-09-08");
        expect(() => makeField().validate(create, "2026-11-24T25:99")).toThrow(/not a valid date/);
        expect(() => makeField().validate(create, "2026-11-24T10:60")).toThrow(/not a valid date/);
        expect(() => makeField().validate(create, "2026-11-24T10:00:61")).toThrow(/not a valid date/);
        expect(() => makeField().validate(create, "2026-11-24T10:00junk")).toThrow(/not a valid date/);
    });

    it("enforces required, keeps stored values on read", () => {
        expect(() => makeField(false).validate(create, undefined)).toThrow(/required/);
        expect(makeField().validate({ validationMode: ValidationMode.saveLoad }, "2026-08-21")).toBe("2026-08-21");
    });

    describe("prepare", () => {
        it("finds the zone of the record's tenant for a moment", async () => {
            const values = { tenant: TENANT_BERLIN, deliveryDate: new Date(LATE_EVENING_UTC) };
            expect(await makeField().prepare({ values, path: ["deliveryDate"], rootValues: values })).toEqual({ timeZone: "Europe/Berlin" });
            const text = { deliveryDate: LATE_EVENING_UTC };
            expect(await makeField().prepare({ values: text, path: ["deliveryDate"], rootValues: text })).toEqual({ timeZone: "Pacific/Auckland" });
        });

        it("looks nothing up for a day or a local time", async () => {
            for (const deliveryDate of [undefined, "2026-11-24", "2026-11-24T09:00"]) {
                const values = { tenant: TENANT_BERLIN, deliveryDate };
                expect(await makeField().prepare({ values, path: ["deliveryDate"], rootValues: values })).toBeUndefined();
            }
            expect(getTimeZone).not.toHaveBeenCalled();
        });
    });
});
