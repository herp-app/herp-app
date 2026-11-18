import { describe, it, expect } from "vitest";
import { datePickerLocale, dateOrderOfFormat, isCompleteInput, maskForFormat, withSeconds } from "./dateFormats";

/**
 * @file Specs of the date format helpers: the picker mask from the input format, a complete input,
 * seconds added to a date-time format, the day, month and year order of an input format, and the
 * DatePicker locale of that order.
 */

describe("dateFormats", () => {
    it("derives the picker mask from the input format", () => {
        expect(maskForFormat("dd.MM.yyyy")).toBe("__.__.____");
        expect(maskForFormat("MM/dd/yyyy")).toBe("__/__/____");
        expect(maskForFormat("yyyy-MM-dd")).toBe("____-__-__");
    });

    it("treats calendar picks and fully typed text as complete", () => {
        const mask = maskForFormat("dd.MM.yyyy");
        expect(isCompleteInput(undefined, mask)).toBe(true);
        expect(isCompleteInput("01.01.2024", mask)).toBe(true);
        expect(isCompleteInput("01.01.202", mask)).toBe(false);
        expect(isCompleteInput("01.01.2", mask)).toBe(false);
        expect(isCompleteInput("2024-01-0", maskForFormat("yyyy-MM-dd"))).toBe(false);
    });

    it("adds seconds to a minute-precise date-time format only", () => {
        expect(withSeconds("dd.MM.yyyy HH:mm")).toBe("dd.MM.yyyy HH:mm:ss");
        expect(withSeconds("MM/dd/yyyy hh:mm a")).toBe("MM/dd/yyyy hh:mm a");
    });

    it("reads the day, month and year order of an input format", () => {
        expect(dateOrderOfFormat("dd.MM.yyyy")).toBe("dmy");
        expect(dateOrderOfFormat("MM/dd/yyyy")).toBe("mdy");
        expect(dateOrderOfFormat("yyyy-MM-dd")).toBe("ymd");
    });

    it("picks a DatePicker locale of the input format's order, the language's own where it fits", () => {
        expect(datePickerLocale("de", "dd.MM.yyyy")).toBe("de");
        expect(datePickerLocale("en", "dd.MM.yyyy")).toBe("en-GB");
        expect(datePickerLocale("en", "MM/dd/yyyy")).toBe("en");
        expect(datePickerLocale("de", "MM/dd/yyyy")).toBe("en-US");
        expect(datePickerLocale("en", "yyyy-MM-dd")).toBe("en-CA");
    });
});
