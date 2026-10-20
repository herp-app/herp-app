import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MobileTaskButton } from "herp-types/mobile";
import { MOBILE_TASK_BUTTON_COLORS } from "herp-types/mobile";
import { TEXT_ON_LIGHT } from "../theme/colors";
import {
    TASK_BUTTON_PALETTE,
    keyboardOverlap,
    taskBarBottomPadding,
    taskBarRows,
    taskButtonIcon,
    taskButtonLook,
} from "./taskButtonLayout";

/**
 * @file Tests for taskButtonLayout: palette and filled/outlined look, icon glyph lookup, the row
 * split of the task bar, keyboard overlap and the bar's bottom padding.
 */

function button(key: string, extra: Partial<MobileTaskButton> = {}): MobileTaskButton {
    return { key, label: key, ...extra };
}

describe("taskButtonLook", () => {
    it("has a colour for every contract colour", () => {
        for (const color of MOBILE_TASK_BUTTON_COLORS) assert.match(TASK_BUTTON_PALETTE[color], /^#[0-9A-F]{6}$/);
    });

    it("fills the main action with readable text", () => {
        assert.deepEqual(taskButtonLook({ primary: true }), { filled: true, color: "#73BBDC", text: TEXT_ON_LIGHT });
        assert.deepEqual(taskButtonLook({ primary: true, color: "secondary" }), { filled: true, color: "#328DC5", text: TEXT_ON_LIGHT });
        assert.equal(taskButtonLook({ primary: true, color: "error" }).color, "#F44336");
    });

    it("outlines every other button with a coloured label", () => {
        assert.deepEqual(taskButtonLook({}), { filled: false, color: "#73BBDC", text: "#73BBDC" });
        assert.deepEqual(taskButtonLook({ color: "error" }), { filled: false, color: "#F44336", text: "#F44336" });
    });
});

describe("taskButtonIcon", () => {
    const glyphMap: Record<string, number> = { "check": 1, "shopping-cart": 2 };

    it("converts Material ligature names and checks the glyph map", () => {
        assert.equal(taskButtonIcon("shopping_cart", glyphMap), "shopping-cart");
        assert.equal(taskButtonIcon("check", glyphMap), "check");
    });

    it("leaves unknown or absent icons out", () => {
        assert.equal(taskButtonIcon(undefined, glyphMap), undefined);
        assert.equal(taskButtonIcon("no_such_icon", glyphMap), undefined);
        assert.equal(taskButtonIcon("constructor", glyphMap), undefined);
    });
});

describe("taskBarRows", () => {
    const save = button("submit", { primary: true });

    it("puts up to two buttons in one row, the main action on the right", () => {
        assert.deepEqual(taskBarRows([]), []);
        assert.deepEqual(taskBarRows([save]), [[save]]);
        assert.deepEqual(taskBarRows([save, button("decline")]), [[button("decline"), save]]);
        assert.deepEqual(taskBarRows([button("a"), button("b")]), [[button("a"), button("b")]]);
    });

    it("pairs the others and gives the main action the bottom row", () => {
        const [a, b, c] = [button("a"), button("b"), button("c")];
        assert.deepEqual(taskBarRows([a, save, b]), [[a, b], [save]]);
        assert.deepEqual(taskBarRows([save, a, b, c]), [[a, b], [c], [save]]);
        assert.deepEqual(taskBarRows([a, b, c]), [[a, b], [c]]);
    });
});

describe("keyboard placement", () => {
    it("measures how far the keyboard reaches into the view", () => {
        assert.equal(keyboardOverlap(800, undefined), 0);
        assert.equal(keyboardOverlap(800, 500), 300);
        assert.equal(keyboardOverlap(800, 499.6), 300);
        // The window shrank above the keyboard (Android resize): nothing to lift.
        assert.equal(keyboardOverlap(480, 500), 0);
        assert.equal(keyboardOverlap(800, Number.NaN), 0);
    });

    it("pads clear of the home indicator only without the keyboard", () => {
        assert.equal(taskBarBottomPadding(0, 34, 8), 34);
        assert.equal(taskBarBottomPadding(0, 0, 8), 8);
        assert.equal(taskBarBottomPadding(300, 34, 8), 8);
    });
});
