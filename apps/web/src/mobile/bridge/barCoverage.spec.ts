import { describe, it, expect } from "vitest";
import { coveredInset, hasOpenOverlay, isTypingTarget, revealScrollDelta } from "./barCoverage";

/**
 * @file Unit tests of the bar coverage helpers: the shell's inset minus what the visual viewport
 * already leaves out, the reveal scroll above the bar (none when the
 * field is clear, never past the field's top), what counts as a typing target, and which portalled
 * elements count as an open overlay.
 */

describe("coveredInset", () => {
    it("is the shell's inset while the whole layout viewport is visible", () => {
        expect(coveredInset(90, 800, 800)).toBe(90);
        expect(coveredInset(0, 800, 800)).toBe(0);
        expect(coveredInset(Number.NaN, 800, 800)).toBe(0);
    });

    it("leaves out a keyboard the visual viewport already excludes", () => {
        // Bar 60 on a 300 keyboard: iOS shrinks the visual viewport by the keyboard.
        expect(coveredInset(360, 800, 500)).toBe(60);
        // A WebView that does not know about the keyboard: bar and keyboard both cover the page.
        expect(coveredInset(360, 800, 800)).toBe(360);
        // Never negative.
        expect(coveredInset(60, 800, 400)).toBe(0);
    });
});

describe("revealScrollDelta", () => {
    const base = { visibleTop: 0, visibleHeight: 600, bottomInset: 100, margin: 10 };

    it("scrolls a field under the bar up to the margin above it", () => {
        expect(revealScrollDelta({ ...base, elementTop: 500, elementBottom: 540 })).toBe(50);
    });

    it("leaves a field clear of the bar alone, and does nothing without a bar", () => {
        expect(revealScrollDelta({ ...base, elementTop: 400, elementBottom: 490 })).toBe(0);
        expect(revealScrollDelta({ ...base, bottomInset: 0, elementTop: 500, elementBottom: 590 })).toBe(0);
    });

    it("measures against the visible part of the viewport (keyboard open)", () => {
        // The keyboard leaves 300 px from 200 on: the free band ends at 200 + 300 - 100 - 10.
        expect(revealScrollDelta({ ...base, visibleTop: 200, visibleHeight: 300, elementTop: 380, elementBottom: 420 })).toBe(30);
    });

    it("keeps the top of a field taller than the free band in view", () => {
        expect(revealScrollDelta({ ...base, elementTop: 100, elementBottom: 900 })).toBe(90);
        expect(revealScrollDelta({ ...base, elementTop: 5, elementBottom: 900 })).toBe(0);
    });

    it("ignores broken geometry", () => {
        expect(revealScrollDelta({ ...base, elementTop: Number.NaN, elementBottom: 590 })).toBe(0);
    });
});

describe("isTypingTarget", () => {
    it("accepts text inputs, textareas and contenteditable, not buttons, checkboxes or disabled fields", () => {
        const text = document.createElement("input");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        const disabled = document.createElement("input");
        disabled.disabled = true;
        const area = document.createElement("textarea");
        const button = document.createElement("button");
        const editable = document.createElement("div");
        editable.contentEditable = "true";
        document.body.append(editable);

        expect(isTypingTarget(text)).toBe(true);
        expect(isTypingTarget(area)).toBe(true);
        expect(isTypingTarget(checkbox)).toBe(false);
        expect(isTypingTarget(disabled)).toBe(false);
        expect(isTypingTarget(button)).toBe(false);
        expect(isTypingTarget(null)).toBe(false);
        // jsdom does not compute isContentEditable; the browser does.
        expect(isTypingTarget(editable)).toBe(editable.isContentEditable === true);
        editable.remove();
    });
});

describe("hasOpenOverlay", () => {
    function rootWith(...classNames: string[]): HTMLElement {
        const root = document.createElement("div");
        for (const className of classNames) {
            const child = document.createElement("div");
            child.className = className;
            root.append(child);
        }
        return root;
    }

    it("counts dialogs, popovers and autocomplete lists", () => {
        expect(hasOpenOverlay(rootWith("MuiModal-root MuiDialog-root"))).toBe(true);
        expect(hasOpenOverlay(rootWith("MuiPopover-root MuiModal-root"))).toBe(true);
        expect(hasOpenOverlay(rootWith("MuiPopper-root MuiAutocomplete-popper"))).toBe(true);
    });

    it("ignores tooltips, hidden kept-mounted modals and ordinary content", () => {
        expect(hasOpenOverlay(rootWith("MuiPopper-root MuiTooltip-popper", "MuiModal-root MuiModal-hidden", "app"))).toBe(false);
    });
});
