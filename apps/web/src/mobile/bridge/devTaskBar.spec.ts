import type { MobileTaskButton } from "herp-types";
import { describe, it, expect, vi, afterEach } from "vitest";
import { createDevTaskBar } from "./devTaskBar";

/**
 * @file Unit tests of the dev shell's stand-in task bar: draws the page's buttons fixed at the
 * bottom, reports a click as a press, disables everything while busy, reports the covered height
 * and goes away (inset 0) on an empty list.
 */

const BUTTONS: MobileTaskButton[] = [
    { key: "submit", label: "Save", primary: true },
    { key: "later", label: "Later", color: "warning" },
];

function barButtons(): HTMLButtonElement[] {
    return Array.from(document.querySelectorAll<HTMLButtonElement>("[data-dev-task-bar] button"));
}

afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
});

describe("createDevTaskBar", () => {
    it("draws the buttons, reports presses and the covered height, and goes away on an empty list", () => {
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 600, 400, 131.4));
        const onPress = vi.fn<(key: string) => void>();
        const onInset = vi.fn<(bottomInset: number) => void>();
        const bar = createDevTaskBar(document, { onPress, onInset });

        bar.update(BUTTONS, false);
        expect(barButtons().map((button) => button.textContent)).toEqual(["Save", "Later"]);
        expect(onInset).toHaveBeenLastCalledWith(132);

        barButtons()[1].click();
        expect(onPress).toHaveBeenCalledWith("later");

        // Busy: all disabled, the pressed one marked, clicks ignored.
        bar.update(BUTTONS, true);
        expect(barButtons().map((button) => button.disabled)).toEqual([true, true]);
        expect(barButtons()[1].textContent).toBe("Later …");
        barButtons()[0].click();
        expect(onPress).toHaveBeenCalledTimes(1);
        // Same height: no second inset report.
        expect(onInset).toHaveBeenCalledTimes(1);

        bar.update([], false);
        expect(document.querySelector("[data-dev-task-bar]")).toBeNull();
        expect(onInset).toHaveBeenLastCalledWith(0);
    });

    it("reports nothing for an empty list while no bar was shown", () => {
        const onInset = vi.fn<(bottomInset: number) => void>();
        createDevTaskBar(document, { onPress: vi.fn(), onInset }).update([], false);
        expect(onInset).not.toHaveBeenCalled();
        expect(document.querySelector("[data-dev-task-bar]")).toBeNull();
    });
});
