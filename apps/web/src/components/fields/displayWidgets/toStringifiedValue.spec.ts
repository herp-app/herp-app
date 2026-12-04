// @vitest-environment jsdom
import type { IField } from "herp-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import toStringifiedValue, { hasStringConversion } from "./toStringifiedValue";

/**
 * @file Specs of the text of a date range value in toStringifiedValue: the range text instead of
 * "[object Object]", in the given display zone, else in the zone of the event, and in the given
 * locale, else in the browser language (a date too). An all-day value
 * never converts. hasStringConversion tells which fields have a text of their own. Run it also
 * under TZ=America/Los_Angeles and TZ=Pacific/Auckland.
 */

const field = { _hid: "Field__dateRange.6b05f0000000000000000021", name: "range", fieldType: "dateRange" } as unknown as IField;
const TIMED = { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30", timeZone: "Europe/Berlin" };
const ONE_DAY = { startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true };

beforeEach(() => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("de-DE");
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("toStringifiedValue of a date range", () => {
    it("shows the range in the given display zone", () => {
        expect(toStringifiedValue(TIMED, field, { widgets: {}, timeZone: "America/New_York" })).toBe("24.11.2026, 03:00–04:30 Uhr");
    });

    it("shows the range in the zone of the event without a display zone", () => {
        expect(toStringifiedValue(TIMED, field, { widgets: {} })).toBe("24.11.2026, 09:00–10:30 Uhr");
    });

    it("uses the given locale before the browser language", () => {
        vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");
        expect(toStringifiedValue(TIMED, field, { widgets: {}, timeZone: "Europe/Berlin", locale: "de-DE" })).toBe("24.11.2026, 09:00–10:30 Uhr");
    });

    it("never converts an all-day value", () => {
        expect(toStringifiedValue(ONE_DAY, field, { widgets: {}, timeZone: "America/Los_Angeles" })).toBe("24.11.2026");
        expect(toStringifiedValue(ONE_DAY, field, { widgets: {}, timeZone: "Pacific/Auckland" })).toBe("24.11.2026");
    });

    it("gives an empty text for no value", () => {
        expect(toStringifiedValue(undefined, field, { widgets: {} })).toBe("");
        expect(toStringifiedValue({}, field, { widgets: {} })).toBe("");
    });
});

describe("toStringifiedValue of a date", () => {
    it("uses the given locale before the browser language", () => {
        vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");
        const dateField = { ...field, fieldType: "dateOnly" } as IField;
        expect(toStringifiedValue("2026-11-24", dateField, { widgets: {}, locale: "de-DE" })).toBe("24.11.2026");
        expect(toStringifiedValue("2026-11-24", dateField, { widgets: {} })).toBe("Nov 24, 2026");
    });
});

describe("hasStringConversion", () => {
    it("is true for a field type or a display widget with its own text", () => {
        expect(hasStringConversion(field)).toBe(true);
        expect(hasStringConversion({ ...field, fieldType: "measure" } as IField)).toBe(true);
        const unitsWidget = { ...field, fieldType: "number", defaultDisplayWidget: "FieldWidget.630c8480a96db4c7650bcce6" } as unknown as IField;
        expect(hasStringConversion(unitsWidget)).toBe(true);
    });

    it("is false for a field without a text of its own", () => {
        expect(hasStringConversion({ ...field, fieldType: "document" } as IField)).toBe(false);
        expect(hasStringConversion({ ...field, fieldType: "number", defaultDisplayWidget: "FieldWidget.000000000000000000000000" } as unknown as IField)).toBe(false);
    });
});
