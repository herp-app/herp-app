import { jest } from '@jest/globals';
import type { IValues } from "../BaseCollection.js";
import type { IFieldDateRange } from "./FieldDateRange.js";

/**
 * @file Tests of the dateRange field type: the derived moments (start, end, seriesEnd) on create
 * and update, all-day values, the daylight saving gap, derived values a client sends, the read
 * modes that never derive again, the whole-value update, the tenant zone that the preparation pass
 * finds for a value without a zone (the record's tenant, else the default tenant, else UTC, also in
 * nested documents and lists), the problem codes of a refused value and the definition with its
 * parts. The tenant zones come from a mocked TenantService.
 */

const TENANT_BERLIN = "Content__system__tenants.6b0602809423629940d313c7";
const TENANT_WITHOUT_ZONE = "Content__system__tenants.6b0602804b031925167bfd61";
const TENANT_DEFAULT = "Content__system__tenants.6b060280b177f93ffd8386bd";

/** The zones the mocked TenantService knows. No hid means the default tenant. */
let tenantZones: Record<string, string | undefined> = {};
const getTimeZone = jest.fn(async (hid?: string): Promise<string | undefined> => tenantZones[hid ?? TENANT_DEFAULT]);

jest.unstable_mockModule('../../tenants/TenantService.js', () => ({
    default: { getInstance: () => ({ getTimeZone }) },
}));

const { default: FieldDateRange, DateRangeValidationError } = await import("./FieldDateRange.js");
const { default: Schema } = await import("../../schemas/Schema.js");
const { ValidationMode } = await import("../../schemas/ISchema.js");
const { default: ValidationError } = await import("../../schemas/ValidationError.js");

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const FIELD_HID = "Field__dateRange.6b0602805b2e8e614d244203";

const create = { validationMode: ValidationMode.create };
const update = { validationMode: ValidationMode.update };

function definition(extra: Partial<IFieldDateRange> = {}): IFieldDateRange {
    return {
        _hid: FIELD_HID,
        type: "field",
        bundle: BUNDLE,
        name: "range",
        label: "Range",
        fieldType: "dateRange",
        optional: true,
        ...extra,
    };
}

function makeField(extra: Partial<IFieldDateRange> = {}) {
    const field = new FieldDateRange(definition(extra));
    field.setPath(["range"]);
    return field;
}

/** What the preparation pass hands to validate for the field at ["range"]. */
function preparedZone(timeZone: string) {
    return new Map<string, unknown>([["range", { timeZone }]]);
}

/** The codes of the problems a validate call is refused with. */
function codesOf(run: () => unknown): string[] {
    try {
        run();
    } catch (error) {
        if (error instanceof DateRangeValidationError) {
            return error.codes;
        }
        throw error;
    }
    throw new Error("validate did not throw");
}

beforeEach(() => {
    tenantZones = {
        [TENANT_BERLIN]: "Europe/Berlin",
        [TENANT_WITHOUT_ZONE]: undefined,
        [TENANT_DEFAULT]: "Pacific/Auckland",
    };
    getTimeZone.mockClear();
});

describe("FieldDateRange", () => {

    describe("create", () => {
        it("derives start, end and seriesEnd as Dates and stores the zone in canonical spelling", () => {
            const value = makeField().validate(create, {
                startLocal: "2026-11-24T09:00",
                endLocal: "2026-11-24T10:30",
                timeZone: "europe/berlin",
            }) as IValues;

            expect(value).toEqual({
                startLocal: "2026-11-24T09:00",
                endLocal: "2026-11-24T10:30",
                timeZone: "Europe/Berlin",
                start: new Date("2026-11-24T08:00:00.000Z"),
                end: new Date("2026-11-24T09:30:00.000Z"),
                seriesEnd: new Date("2026-11-24T09:30:00.000Z"),
            });
            expect(value.start).toBeInstanceOf(Date);
            expect(value.seriesEnd).not.toBe(value.end);
        });

        it("accepts local times with seconds", () => {
            const value = makeField().validate(create, {
                startLocal: "2026-11-24T09:00:15",
                endLocal: "2026-11-24T09:00:45",
                timeZone: "UTC",
            }) as IValues;
            expect(value.start).toEqual(new Date("2026-11-24T09:00:15.000Z"));
            expect(value.end).toEqual(new Date("2026-11-24T09:00:45.000Z"));
        });

        it("stores an all-day value without a zone, at UTC midnight, and drops a zone it gets", () => {
            const value = makeField().validate(create, {
                startLocal: "2026-11-24",
                endLocal: "2026-11-26",
                allDay: true,
                timeZone: "Europe/Berlin",
            });
            expect(value).toEqual({
                startLocal: "2026-11-24",
                endLocal: "2026-11-26",
                allDay: true,
                start: new Date("2026-11-24T00:00:00.000Z"),
                end: new Date("2026-11-26T00:00:00.000Z"),
                seriesEnd: new Date("2026-11-26T00:00:00.000Z"),
            });
        });

        it("drops allDay false, it is only stored when true", () => {
            const value = makeField().validate(create, {
                startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", allDay: false, timeZone: "UTC",
            }) as IValues;
            expect(Object.keys(value)).not.toContain("allDay");
        });

        it("drops the derived values a client sends before the parts are checked", () => {
            const value = makeField().validate(create, {
                startLocal: "2026-11-24T09:00",
                endLocal: "2026-11-24T10:00",
                timeZone: "Europe/Berlin",
                start: "garbage",
                end: "2020-01-01T00:00",
                seriesEnd: 42,
            }) as IValues;
            expect(value.start).toEqual(new Date("2026-11-24T08:00:00.000Z"));
            expect(value.end).toEqual(new Date("2026-11-24T09:00:00.000Z"));
            expect(value.seriesEnd).toEqual(new Date("2026-11-24T09:00:00.000Z"));
        });

        it("lets a range in the daylight saving gap pass and ends it at its start", () => {
            // 02:30 on 2026-03-29 does not exist in Berlin, it moves forward to 03:30 (01:30Z),
            // while 03:00 is 01:00Z. The local times are in order, so the range is valid.
            const value = makeField().validate(create, {
                startLocal: "2026-03-29T02:30",
                endLocal: "2026-03-29T03:00",
                timeZone: "Europe/Berlin",
            }) as IValues;
            expect(value.start).toEqual(new Date("2026-03-29T01:30:00.000Z"));
            expect(value.end).toEqual(new Date("2026-03-29T01:30:00.000Z"));
        });

        it("takes the first moment of a local time that exists twice", () => {
            const value = makeField().validate(create, {
                startLocal: "2026-10-25T02:30",
                endLocal: "2026-10-25T04:00",
                timeZone: "Europe/Berlin",
            }) as IValues;
            expect(value.start).toEqual(new Date("2026-10-25T00:30:00.000Z"));
        });

        it("counts a value without start and end as no value", () => {
            expect(makeField().validate(create, {})).toBeUndefined();
            // the widget may send its default zone before a time is set
            expect(makeField().validate(create, { timeZone: "Europe/Berlin" })).toBeUndefined();
            expect(() => makeField({ optional: false }).validate(create, {})).toThrow(/required/);
            expect(() => makeField({ optional: false }).validate(create, undefined)).toThrow(/required/);
        });

        it("refuses what is not an object", () => {
            expect(() => makeField().validate(create, "2026-11-24")).toThrow(/object/);
        });
    });

    describe("problems", () => {
        it("refuses an end that is not after the start, on the local times", () => {
            expect(codesOf(() => makeField().validate(create, {
                startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T10:00", timeZone: "UTC",
            }))).toEqual(["endNotAfterStart"]);
            expect(codesOf(() => makeField().validate(create, {
                startLocal: "2026-11-25", endLocal: "2026-11-25", allDay: true,
            }))).toEqual(["endNotAfterStart"]);
        });

        it("refuses an invalid zone and the wrong form of local times", () => {
            expect(codesOf(() => makeField().validate(create, {
                startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", timeZone: "Mars/Olympus",
            }))).toEqual(["zoneInvalid"]);
            expect(codesOf(() => makeField().validate(create, {
                startLocal: "2026-11-24", endLocal: "2026-11-24T10:00", timeZone: "UTC",
            }))).toEqual(["startInvalid"]);
            expect(codesOf(() => makeField().validate(create, {
                startLocal: "2026-11-24T09:00", endLocal: "2026-11-25", allDay: true,
            }))).toEqual(["startInvalid"]);
            expect(codesOf(() => makeField().validate(create, {
                endLocal: "2026-11-24T10:00", timeZone: "UTC",
            }))).toEqual(["startMissing"]);
        });

        it("refuses a timed value without a zone when no zone was prepared", () => {
            expect(codesOf(() => makeField().validate(create, {
                startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00",
            }))).toEqual(["zoneMissing"]);
        });

        it("is a ValidationError on the field path with the English text of the first problem", () => {
            let caught: unknown;
            try {
                makeField().validate(create, { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T09:00", timeZone: "Mars/X" });
            } catch (error) {
                caught = error;
            }
            expect(caught).toBeInstanceOf(ValidationError);
            const error = caught as InstanceType<typeof DateRangeValidationError>;
            expect(error.path).toEqual(["range"]);
            expect(error.codes).toEqual(["endNotAfterStart", "zoneInvalid"]);
            expect(error.errorText).toBe("The end must be after the start");
        });
    });

    describe("prepared zone", () => {
        it("uses the prepared zone when the value has none", () => {
            const value = makeField().validate(
                { ...create, prepared: preparedZone("Europe/Berlin") },
                { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00" },
            ) as IValues;
            expect(value.timeZone).toBe("Europe/Berlin");
            expect(value.start).toEqual(new Date("2026-11-24T08:00:00.000Z"));
        });

        it("keeps the zone of the value over the prepared one", () => {
            const value = makeField().validate(
                { ...create, prepared: preparedZone("Europe/Berlin") },
                { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", timeZone: "America/Los_Angeles" },
            ) as IValues;
            expect(value.timeZone).toBe("America/Los_Angeles");
            expect(value.start).toEqual(new Date("2026-11-24T17:00:00.000Z"));
        });
    });

    describe("update", () => {
        const storedAllDay = {
            startLocal: "2026-11-24",
            endLocal: "2026-11-25",
            allDay: true,
            start: new Date("2026-11-24T00:00:00.000Z"),
            end: new Date("2026-11-25T00:00:00.000Z"),
            seriesEnd: new Date("2026-11-25T00:00:00.000Z"),
        };
        const storedTimed = {
            startLocal: "2026-11-24T09:00",
            endLocal: "2026-11-24T10:00",
            timeZone: "Europe/Berlin",
            start: new Date("2026-11-24T08:00:00.000Z"),
            end: new Date("2026-11-24T09:00:00.000Z"),
            seriesEnd: new Date("2026-11-24T09:00:00.000Z"),
        };

        it("replaces the whole value: a stored all-day value with a sent timed value ends timed", () => {
            const value = makeField().validate(update, {
                startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", timeZone: "UTC",
            }, storedAllDay) as IValues;
            expect(value).toEqual({
                startLocal: "2026-11-24T09:00",
                endLocal: "2026-11-24T10:00",
                timeZone: "UTC",
                start: new Date("2026-11-24T09:00:00.000Z"),
                end: new Date("2026-11-24T10:00:00.000Z"),
                seriesEnd: new Date("2026-11-24T10:00:00.000Z"),
            });
        });

        it("does not take the stored zone or parts for what the update leaves out", () => {
            const value = makeField().validate(
                { ...update, prepared: preparedZone("Pacific/Auckland") },
                { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00" },
                storedTimed,
            ) as IValues;
            expect(value.timeZone).toBe("Pacific/Auckland");
            // only an end is sent: the stored start is not merged in
            expect(codesOf(() => makeField().validate(
                { ...update, prepared: preparedZone("Europe/Berlin") },
                { endLocal: "2026-11-24T11:00" },
                storedTimed,
            ))).toEqual(["startMissing"]);
        });

        it("switches a timed value to all-day and drops its zone", () => {
            const value = makeField().validate(update, {
                startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true, timeZone: "Europe/Berlin",
            }, storedTimed) as IValues;
            expect(value.timeZone).toBeUndefined();
            expect(value.allDay).toBe(true);
        });

        it("keeps the stored value when the update does not send one, and empties it on null", () => {
            expect(makeField().validate(update, undefined, storedTimed)).toBe(storedTimed);
            expect(makeField().validate(update, null, storedTimed)).toBeUndefined();
        });

        it("keeps a protected stored value", () => {
            const field = makeField({ protected: true });
            expect(field.validate(update, { startLocal: "2026-12-01T09:00", endLocal: "2026-12-01T10:00", timeZone: "UTC" }, storedTimed))
                .toBe(storedTimed);
        });

        it("keeps a forbidden stored value", () => {
            const field = makeField({ forbidden: true });
            expect(field.validate(update, { startLocal: "2026-12-01T09:00", endLocal: "2026-12-01T10:00", timeZone: "UTC" }, storedTimed))
                .toBe(storedTimed);
        });

        it("derives again from the local times, the sent moments do not count", () => {
            const value = makeField().validate(update, { ...storedTimed, start: new Date("2000-01-01T00:00:00.000Z") }, storedTimed) as IValues;
            expect(value.start).toEqual(new Date("2026-11-24T08:00:00.000Z"));
        });
    });

    describe("read modes", () => {
        // A stored value whose moments do not fit its local times (zone rules changed since).
        const stored = {
            startLocal: "2026-11-24T09:00",
            endLocal: "2026-11-24T10:00",
            timeZone: "Europe/Berlin",
            start: new Date("2026-11-24T07:00:00.000Z"),
            end: new Date("2026-11-24T08:00:00.000Z"),
            seriesEnd: new Date("2026-11-24T08:00:00.000Z"),
        };

        it.each([ValidationMode.read, ValidationMode.saveLoad, ValidationMode.saveRead])("%s gives the stored value back without deriving", (validationMode) => {
            expect(makeField().validate({ validationMode }, stored)).toEqual(stored);
        });

        it.each([ValidationMode.read, ValidationMode.saveLoad, ValidationMode.saveRead])("%s keeps a stored value that would be refused on a write", (validationMode) => {
            const old = { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00" };
            expect(makeField().validate({ validationMode }, old)).toEqual(old);
        });
    });

    describe("definition", () => {
        it("refuses unique and a default value", () => {
            expect(() => new FieldDateRange(definition({ unique: true }))).toThrow(/unique/);
            expect(() => new FieldDateRange({ ...definition(), defaultValue: "2026-11-24" } as IFieldDateRange)).toThrow(/defaultValue/);
        });

        it("exposes every part as an optional field, without disabled or forbidden", () => {
            const fields = makeField().getDefinition().fields ?? {};
            // the parts have no hid of their own, the optional _hid entry comes from the sub-schema
            const parts = Object.entries(fields).filter(([name]) => name !== "_hid");
            expect(Object.fromEntries(parts.map(([name, part]) => [name, part.fieldType]))).toEqual({
                startLocal: "string",
                endLocal: "string",
                timeZone: "string",
                allDay: "boolean",
                start: "date",
                end: "date",
                seriesEnd: "date",
            });
            for (const part of Object.values(fields)) {
                expect(part.optional).toBe(true);
                expect(part.forbidden).toBeFalsy();
                expect(part.options?.disabled).toBeFalsy();
            }
        });

        it("hands its index to start and seriesEnd only", () => {
            const indexed = makeField({ index: true }).getDefinition().fields ?? {};
            const withIndex = Object.entries(indexed).filter(([, part]) => part.index === true).map(([name]) => name);
            expect(withIndex).toEqual(["start", "seriesEnd"]);

            const plain = makeField().getDefinition().fields ?? {};
            expect(Object.values(plain).some((part) => part.index === true)).toBe(false);
        });
    });

    describe("prepare", () => {
        const timed = { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00" };

        it("finds the zone of the record's tenant", async () => {
            const field = makeField();
            const values = { tenant: TENANT_BERLIN, range: timed };
            expect(await field.prepare({ values, path: ["range"], rootValues: values })).toEqual({ timeZone: "Europe/Berlin" });
        });

        it("reads the tenant of a populated record and of the stored record on an update", async () => {
            const field = makeField();
            expect(await field.prepare({ values: { range: timed }, path: ["range"], rootValues: { tenant: { _hid: TENANT_BERLIN } } }))
                .toEqual({ timeZone: "Europe/Berlin" });
            expect(await field.prepare({
                values: { range: timed },
                path: ["range"],
                rootValues: { range: timed },
                rootValuesBefore: { tenant: TENANT_BERLIN },
            })).toEqual({ timeZone: "Europe/Berlin" });
        });

        it("takes the default tenant's zone when the record has no tenant or its tenant has no zone", async () => {
            const field = makeField();
            expect(await field.prepare({ values: { range: timed }, path: ["range"], rootValues: { range: timed } }))
                .toEqual({ timeZone: "Pacific/Auckland" });
            expect(await field.prepare({ values: { range: timed }, path: ["range"], rootValues: { tenant: TENANT_WITHOUT_ZONE } }))
                .toEqual({ timeZone: "Pacific/Auckland" });
        });

        it("takes UTC when neither the tenant nor the default tenant has a zone", async () => {
            tenantZones = {};
            expect(await makeField().prepare({ values: { range: timed }, path: ["range"], rootValues: { tenant: TENANT_BERLIN } }))
                .toEqual({ timeZone: "UTC" });
        });

        it("looks nothing up for a value that needs no zone", async () => {
            const field = makeField();
            const cases: Array<unknown> = [
                undefined,
                null,
                { ...timed, timeZone: "UTC" },
                { startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true },
            ];
            for (const range of cases) {
                expect(await field.prepare({ values: { range }, path: ["range"], rootValues: { tenant: TENANT_BERLIN } })).toBeUndefined();
            }
            expect(getTimeZone).not.toHaveBeenCalled();
        });
    });

    describe("in a record", () => {
        const BUNDLE_FIELD = { type: "field" as const, bundle: BUNDLE, optional: true };
        const schema = () => new Schema("Content__test__events").load({
            tenant: { ...BUNDLE_FIELD, name: "tenant", label: "Tenant", fieldType: "string" },
            range: definition(),
            details: {
                ...BUNDLE_FIELD, name: "details", label: "Details", fieldType: "document",
                fields: { range: definition() },
            },
            slots: {
                ...BUNDLE_FIELD, name: "slots", label: "Slots", fieldType: "multiple",
                items: definition({ name: "items" }),
            },
        });
        const timed = { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00" };

        it("gives a value without a zone the zone of the record's tenant, also in a document and a list", async () => {
            const recordSchema = schema();
            const payload = { tenant: TENANT_BERLIN, range: timed, details: { range: timed }, slots: [timed, { ...timed, timeZone: "UTC" }] };
            const prepared = await recordSchema.prepare(payload, undefined, { allocateCounters: true });
            const values = recordSchema.build(payload, undefined, { prepared }).values;

            expect((values.range as IValues).timeZone).toBe("Europe/Berlin");
            expect((values.range as IValues).start).toEqual(new Date("2026-11-24T08:00:00.000Z"));
            expect(((values.details as IValues).range as IValues).timeZone).toBe("Europe/Berlin");
            const slots = values.slots as Array<IValues>;
            expect(slots[0].timeZone).toBe("Europe/Berlin");
            expect(slots[1].timeZone).toBe("UTC");
        });

        it("takes the stored record's tenant on an update", async () => {
            const recordSchema = schema();
            const stored = recordSchema.build({ tenant: TENANT_BERLIN }).values;
            const prepared = await recordSchema.prepare({ details: { range: timed } }, stored, { existingRecord: true });
            const values = recordSchema.build({ details: { range: timed } }, stored, { prepared }).values;
            expect(((values.details as IValues).range as IValues).timeZone).toBe("Europe/Berlin");
        });

        it("takes the default tenant's zone for a record without a tenant", async () => {
            const recordSchema = schema();
            const values = (await recordSchema.buildPrepared({ range: timed })).values;
            expect((values.range as IValues).timeZone).toBe("Pacific/Auckland");
        });
    });
});
