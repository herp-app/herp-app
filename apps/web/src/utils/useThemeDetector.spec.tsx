// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setColorModePreference, useColorModePreference, type ColorModePreference } from "./useThemeDetector";

/**
 * @file Specs of the colour mode choice: light and dark are stored per browser, "system" clears the
 * stored choice, and useColorModePreference reports the choice ("system" while nothing is stored).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const STORAGE_KEY = "herp.colorMode";

let container: HTMLDivElement;
let root: Root;
let seen: ColorModePreference | null = null;

function Probe() {
    seen = useColorModePreference();
    return null;
}

beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    React.act(() => setColorModePreference("system"));
    React.act(() => root.render(<Probe />));
});

afterEach(() => {
    React.act(() => root.unmount());
    container.remove();
    localStorage.clear();
});

describe("colour mode preference", () => {
    it("is system while nothing is stored", () => {
        expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
        expect(seen).toBe("system");
    });

    it("stores light or dark and reports it", () => {
        React.act(() => setColorModePreference("dark"));
        expect(localStorage.getItem(STORAGE_KEY)).toBe("dark");
        expect(seen).toBe("dark");
        React.act(() => setColorModePreference("light"));
        expect(localStorage.getItem(STORAGE_KEY)).toBe("light");
        expect(seen).toBe("light");
    });

    it("clears the stored choice for system", () => {
        React.act(() => setColorModePreference("dark"));
        React.act(() => setColorModePreference("system"));
        expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
        expect(seen).toBe("system");
    });
});
