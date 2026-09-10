import { describe, it, expect } from "vitest";
import { isCompleteInput, maskForFormat, withSeconds } from "./dateFormats";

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
});
