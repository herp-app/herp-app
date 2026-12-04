// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { RESUME_KEY, readResumes, writeResume } from "./paletteResume";

/**
 * @file Specs of the rows "Continue: …" the palette keeps for the browser tab: a panel sets or
 * removes its label, keyed by its palette entry, in the tab's sessionStorage. Labels are trimmed and
 * kept short, a broken stored value reads as none, and a blocked storage never throws.
 */

afterEach(() => {
    window.sessionStorage.clear();
});

describe("paletteResume", () => {
    it("keeps a label per entry for the tab and removes it with null", () => {
        writeResume("App.1/ask", "  Why is order 4711 late?  ");
        writeResume("App.2/note", "Shopping");

        expect(readResumes()).toEqual({ "App.1/ask": "Why is order 4711 late?", "App.2/note": "Shopping" });

        writeResume("App.1/ask", null);
        expect(readResumes()).toEqual({ "App.2/note": "Shopping" });
    });

    it("treats an empty label as none and keeps a long one short", () => {
        writeResume("App.1/ask", "   ");
        expect(readResumes()).toEqual({});

        writeResume("App.1/ask", "x".repeat(300));
        expect(readResumes()["App.1/ask"]).toHaveLength(120);
    });

    it("reads a broken or foreign stored value as none", () => {
        window.sessionStorage.setItem(RESUME_KEY, "{broken");
        expect(readResumes()).toEqual({});

        window.sessionStorage.setItem(RESUME_KEY, JSON.stringify({ "App.1/ask": 5, "App.2/note": "Kept" }));
        expect(readResumes()).toEqual({ "App.2/note": "Kept" });
    });

    it("never throws on a blocked storage", () => {
        const blocked = {
            getItem: () => { throw new Error("blocked"); },
            setItem: () => { throw new Error("blocked"); },
            removeItem: () => { throw new Error("blocked"); },
        };

        expect(readResumes(blocked)).toEqual({});
        expect(() => writeResume("App.1/ask", "Hi", blocked)).not.toThrow();
    });
});
