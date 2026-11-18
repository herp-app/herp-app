// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveAccentColor } from "../../utils/accent";
import { contrastTextColor, tintColor } from "../../utils/color";
import { Avatar, AvatarGroup } from "../Avatar/Avatar";
import { Badge } from "../Badge/Badge";
import { Switch } from "./Switch";

/**
 * @file Specs of the small app-shell pieces: Switch toggles through `onCheckedChange`, also by a click
 * on its label; Badge caps at `max`, hides 0 and while `invisible`; AvatarGroup folds the rest into
 * "+N"; configuration colour names resolve onto the accent palette, picked hex colours get readable
 * text. Rendered with react-dom into jsdom (no Testing Library).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    React.act(() => root.unmount());
    container.remove();
});

function render(element: React.ReactElement): void {
    React.act(() => {
        root.render(element);
    });
}

describe("Switch", () => {
    it("reports the new state on a click on the switch and on its label", () => {
        const onCheckedChange = vi.fn();
        render(<Switch label="No" onCheckedChange={onCheckedChange} />);
        const control = container.querySelector<HTMLElement>("[role='switch']");
        if (!control) throw new Error("no switch rendered");
        React.act(() => control.click());
        expect(onCheckedChange).toHaveBeenLastCalledWith(true);
        const label = container.querySelector<HTMLElement>("label span:last-child");
        if (!label) throw new Error("no label rendered");
        React.act(() => label.click());
        expect(onCheckedChange).toHaveBeenLastCalledWith(false);
    });
});

describe("Badge", () => {
    function badgeText(): string | null {
        return container.querySelector("[aria-hidden='true']")?.textContent ?? null;
    }

    it("caps the count at max", () => {
        render(<Badge badgeContent={120}><span /></Badge>);
        expect(badgeText()).toBe("99+");
    });

    it("hides 0 unless showZero, and while invisible", () => {
        render(<Badge badgeContent={0}><span /></Badge>);
        expect(badgeText()).toBeNull();
        render(<Badge badgeContent={0} showZero><span /></Badge>);
        expect(badgeText()).toBe("0");
        render(<Badge badgeContent={3} invisible><span /></Badge>);
        expect(badgeText()).toBeNull();
    });
});

describe("AvatarGroup", () => {
    it("shows max - 1 avatars and a +N for the rest", () => {
        render(
            <AvatarGroup max={3}>
                <Avatar>AB</Avatar>
                <Avatar>CD</Avatar>
                <Avatar>EF</Avatar>
                <Avatar>GH</Avatar>
            </AvatarGroup>,
        );
        const texts = Array.from(container.querySelectorAll("div > span")).map((element) => element.textContent);
        expect(texts).toEqual(["AB", "CD", "+2"]);
    });
});

describe("Avatar colour", () => {
    it("uses the palette for a key and custom properties for a picked hex value", () => {
        render(<Avatar color="deepPurple">AB</Avatar>);
        expect(container.querySelector<HTMLElement>("span")?.dataset.accent).toBe("secondary");
        render(<Avatar color="#ffeb3b">AB</Avatar>);
        const picked = container.querySelector<HTMLElement>("span");
        expect(picked?.dataset.accent).toBeUndefined();
        expect(picked?.style.getPropertyValue("--avatar-fill")).toBe("#ffeb3b");
        expect(picked?.style.getPropertyValue("--avatar-on-fill")).toBe("rgba(0, 0, 0, 0.87)");
    });
});

describe("picked colours", () => {
    it("chooses the more readable text colour and derives a tint", () => {
        expect(contrastTextColor("#1e6a94")).toBe("#ffffff");
        expect(contrastTextColor("#ffeb3b")).toBe("rgba(0, 0, 0, 0.87)");
        expect(contrastTextColor("not a colour")).toBe("rgba(0, 0, 0, 0.87)");
        expect(tintColor("#fff", 0.1)).toBe("rgba(255, 255, 255, 0.1)");
    });
});

describe("resolveAccentColor", () => {
    it("keeps palette keys, maps other MUI names, ignores the rest", () => {
        expect(resolveAccentColor("teal")).toBe("teal");
        expect(resolveAccentColor("deepPurple")).toBe("secondary");
        expect(resolveAccentColor("#ff0000")).toBeUndefined();
        expect(resolveAccentColor(undefined)).toBeUndefined();
    });
});
