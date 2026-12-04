import { describe, it } from "node:test";
import assert from "node:assert/strict";
// api and web import these names from the package root, so the test does too.
// A missing export line in types.ts then fails the type-check of this test.
import {
    COMPOSITE_FIELD_TYPES,
    compositeFilterFormParts,
    isCompositeFieldType,
    isBulkClosedComposite,
    isCompositeFilterFormPart,
    sortPathForField,
} from "./types.js";
import type { IDateRangeValue, IFieldDateRange } from "./types.js";
import { filterOperatorKeysForFieldType } from "./filterOperators.js";
import { bulkOperationKeysForFieldType, isBulkEditableFieldType } from "./bulkOperations.js";
import type { Fields } from "./fields/index.js";

/**
 * @file Tests of the composite field table (measure, dateRange): which parts the filter form
 * offers, which part a column sorts by (dateRange its start, measure its base amount) and which
 * composite the bulk form treats as one closed value (dateRange). Also checks that every composite has empty entries in
 * the filter and bulk tables, and at compile time that the dateRange types fit the Fields union
 * and have exactly the keys of a value without recurrence.
 */

/**
 * The keys of a dateRange value. There is no recurrence yet, so rrule, exdate, rdate and overrides
 * are not among them.
 */
type DateRangeKey = "startLocal" | "endLocal" | "allDay" | "timeZone" | "start" | "end" | "seriesEnd";

/** true only when the two key sets are the same, in both directions. */
type SameKeys<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

describe("composite field table", () => {
    it("names measure and dateRange as composites", () => {
        assert.deepEqual(Object.keys(COMPOSITE_FIELD_TYPES).sort(), ["dateRange", "measure"]);
        assert.equal(isCompositeFieldType("measure"), true);
        assert.equal(isCompositeFieldType("dateRange"), true);
        assert.equal(isCompositeFieldType("date"), false);
        assert.equal(isCompositeFieldType("document"), false);
        assert.equal(isCompositeFieldType(undefined), false);
    });

    it("dateRange offers only start, end and allDay in the filter form", () => {
        assert.deepEqual(compositeFilterFormParts("dateRange"), ["start", "end", "allDay"]);
        assert.equal(isCompositeFilterFormPart("dateRange", "start"), true);
        assert.equal(isCompositeFilterFormPart("dateRange", "end"), true);
        assert.equal(isCompositeFilterFormPart("dateRange", "allDay"), true);
        for (const part of ["startLocal", "endLocal", "timeZone", "seriesEnd"]) {
            assert.equal(isCompositeFilterFormPart("dateRange", part), false, part);
        }
    });

    it("measure keeps offering every part in the filter form", () => {
        assert.equal(compositeFilterFormParts("measure"), undefined);
        for (const part of ["amount", "unit", "baseAmount"]) {
            assert.equal(isCompositeFilterFormPart("measure", part), true, part);
        }
    });

    it("a part of a field that is no composite is always offered", () => {
        assert.equal(isCompositeFilterFormPart("document", "anything"), true);
    });

    it("a dateRange column sorts by its start, a measure column by its base amount, other fields by themselves", () => {
        assert.equal(sortPathForField("range", "dateRange"), "range.start");
        assert.equal(sortPathForField("doc.range", "dateRange"), "doc.range.start");
        // the base amount is the same unit for every value, so 1 m sorts after 50 cm
        assert.equal(sortPathForField("price", "measure"), "price.baseAmount");
        assert.equal(sortPathForField("doc.weight", "measure"), "doc.weight.baseAmount");
        assert.equal(sortPathForField("name", "string"), "name");
        assert.equal(sortPathForField("name", undefined), "name");
    });

    it("the bulk form treats a dateRange as one closed value, a measure offers its parts", () => {
        // the local times, the zone and allDay only make sense together, the moments come from them
        assert.equal(isBulkClosedComposite("dateRange"), true);
        assert.equal(isBulkClosedComposite("measure"), false);
        assert.equal(isBulkClosedComposite("document"), false);
        assert.equal(isBulkClosedComposite(undefined), false);
    });
});

describe("composites in the filter and bulk tables", () => {
    it("every composite offers no operator and no bulk operation on the parent", () => {
        // Without its [] entries a composite falls back to $eq on the parent in the filter form.
        for (const type of Object.keys(COMPOSITE_FIELD_TYPES)) {
            assert.deepEqual(filterOperatorKeysForFieldType(type, "form"), [], type);
            assert.deepEqual(bulkOperationKeysForFieldType(type), [], type);
        }
    });


    it("the filter form offers no operator on the parent, not the $eq fallback", () => {
        assert.deepEqual(filterOperatorKeysForFieldType("dateRange", "form"), []);
    });

    it("the bulk form offers no operation on the parent", () => {
        assert.deepEqual(bulkOperationKeysForFieldType("dateRange"), []);
        assert.equal(isBulkEditableFieldType("dateRange"), false);
    });
});

describe("dateRange types (compile time)", () => {
    it("a dateRange definition is part of the Fields union", () => {
        const field: IFieldDateRange = {
            _hid: "Field__dateRange.6b05f000015da47b1f74e062",
            type: "field", fieldType: "dateRange", name: "range", label: "Range", bundle: "system",
        };
        const asUnion: Fields = field;
        assert.equal(asUnion.fieldType, "dateRange");
    });

    it("a value has the keys without recurrence, the derived parts as ISO text", () => {
        const timed: IDateRangeValue = {
            startLocal: "2026-11-24T09:00",
            endLocal: "2026-11-24T10:30:15",
            timeZone: "Europe/Berlin",
            start: "2026-11-24T08:00:00.000Z",
            end: "2026-11-24T09:30:15.000Z",
            seriesEnd: "2026-11-24T09:30:15.000Z",
        };
        const allDay: IDateRangeValue = { startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true };
        // @ts-expect-error recurrence keys are not part of the value yet
        const withRule: IDateRangeValue = { startLocal: "2026-11-24", endLocal: "2026-11-25", rrule: "FREQ=DAILY" };
        assert.equal(timed.timeZone, "Europe/Berlin");
        assert.equal(allDay.allDay, true);
        assert.ok(withRule);
    });

    it("a value has exactly these keys, no more and no less", () => {
        const exact: SameKeys<keyof IDateRangeValue, DateRangeKey> = true;
        assert.equal(exact, true);
    });
});
