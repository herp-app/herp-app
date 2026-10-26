import type { IValues } from "herp-types";
import { describeUnresolved, isDebugFallback, isDebugFallbackText, unresolvedExpressionsOf, withoutUnresolved } from "./unresolvedContext";

/**
 * @file Unit tests of the unresolved-context helpers: recognising the pill's diagnostic placeholder,
 * picking the unresolved expressions of a template, describing them, and clearing their leaves.
 */

describe("isDebugFallback", () => {
    it("recognises the placeholder the pill picker writes", () => {
        expect(isDebugFallback("defaultValue:Could not resolve currentUser:/currentUser ")).toBe(true);
        expect(isDebugFallbackText("Could not resolve contentId:/contentId")).toBe(true);
    });
    it("rejects explicit fallbacks", () => {
        expect(isDebugFallback("defaultValue:-")).toBe(false);
        expect(isDebugFallback("defaultValue:")).toBe(false);
        expect(isDebugFallback("")).toBe(false);
        expect(isDebugFallback("error:Could not resolve currentUser:/currentUser ")).toBe(false);
    });
});

describe("unresolvedExpressionsOf", () => {
    const template = "{{context(currentUser:/currentUser;defaultValue:Could not resolve currentUser:/currentUser )}}";
    it("reports a placeholder pill whose lookup missed", () => {
        expect(unresolvedExpressionsOf(template, new Set(["currentUser:/currentUser"]), ["a"]))
            .toEqual([{ path: ["a"], contextKey: "currentUser", contextPath: "/currentUser" }]);
    });
    it("ignores a placeholder pill whose lookup found a value", () => {
        expect(unresolvedExpressionsOf(template, new Set(["contentId:/contentId"]), ["a"])).toEqual([]);
    });
});

describe("describeUnresolved", () => {
    it("names each expression once", () => {
        expect(describeUnresolved([
            { path: ["a"], contextKey: "currentUser", contextPath: "/currentUser" },
            { path: ["b"], contextKey: "currentUser", contextPath: "/currentUser" },
            { path: ["c"], contextKey: "contentId", contextPath: "/contentId" },
        ])).toEqual(["currentUser:/currentUser", "contentId:/contentId"]);
        expect(describeUnresolved(undefined)).toEqual([]);
    });
});

describe("withoutUnresolved", () => {
    it("clears the unresolved leaves of a copy and leaves the rest", () => {
        const values = { _hid: "", owner: "Could not resolve currentUser:/currentUser ", note: "keep", tags: ["x", "Could not resolve a:/b "] } as IValues;
        const out = withoutUnresolved(values, [
            { path: ["owner"], contextKey: "currentUser", contextPath: "/currentUser" },
            { path: ["tags", "1"], contextKey: "a", contextPath: "/b" },
        ]);
        expect(out).toEqual({ _hid: "", owner: undefined, note: "keep", tags: ["x", undefined] });
        expect(values.owner).toBe("Could not resolve currentUser:/currentUser ");
    });
    it("returns the values unchanged without unresolved leaves", () => {
        const values = { _hid: "", a: 1 } as IValues;
        expect(withoutUnresolved(values, [])).toBe(values);
        expect(withoutUnresolved(undefined, [{ path: ["a"], contextKey: "k", contextPath: "/p" }])).toBeUndefined();
    });
});
