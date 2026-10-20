import type { MobileTaskButton, MobileTaskButtonColor } from "herp-types";
import { MOBILE_VIEWPORT_MAX_BOTTOM_INSET } from "herp-types/utils";

/**
 * @file DEV ONLY — a plain-DOM stand-in for the phone shell's native task bar, used by the dev
 * shell so a task screen stays usable in a desktop browser: draws the page's `taskButtons` as a
 * fixed bar at the bottom, reports presses and the height it covers.
 */

/** Rough MUI palette main colours, enough to tell the buttons apart. */
const COLORS: Record<MobileTaskButtonColor, string> = {
    primary: "#1976d2",
    secondary: "#9c27b0",
    error: "#d32f2f",
    warning: "#ed6c02",
    success: "#2e7d32",
    info: "#0288d1",
};

export type DevTaskBarOptions = {
    /** A bar button was clicked (not while busy). */
    onPress: (key: string) => void;
    /** The CSS pixels the bar covers at the bottom changed (0 once it is gone). */
    onInset: (bottomInset: number) => void;
};

export type DevTaskBar = {
    /** Shows these buttons (an empty list removes the bar). */
    update: (buttons: ReadonlyArray<MobileTaskButton>, busy: boolean) => void;
};

/**
 * Creates the stand-in bar in `doc`. Like the native one: a primary button is filled, the others
 * outlined; while busy every button is disabled and the pressed one shows an ellipsis.
 */
export function createDevTaskBar(doc: Document, options: DevTaskBarOptions): DevTaskBar {
    let bar: HTMLDivElement | undefined;
    let pressed: string | undefined;
    let inset = 0;

    const reportInset = (next: number) => {
        const clamped = Math.min(MOBILE_VIEWPORT_MAX_BOTTOM_INSET, Math.max(0, Math.ceil(next)));
        if (clamped === inset) return;
        inset = clamped;
        options.onInset(clamped);
    };

    const update = (buttons: ReadonlyArray<MobileTaskButton>, busy: boolean) => {
        if (buttons.length === 0) {
            bar?.remove();
            bar = undefined;
            pressed = undefined;
            reportInset(0);
            return;
        }
        if (!bar) {
            bar = doc.createElement("div");
            bar.setAttribute("data-dev-task-bar", "");
            Object.assign(bar.style, {
                position: "fixed",
                left: "0",
                right: "0",
                bottom: "0",
                zIndex: "2000",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                padding: "12px 16px",
                background: "rgba(0, 0, 0, 0.85)",
            });
            doc.body.appendChild(bar);
        }
        if (!busy) pressed = undefined;
        bar.replaceChildren(...buttons.map((button) => {
            const color = COLORS[button.color ?? "primary"];
            const element = doc.createElement("button");
            element.type = "button";
            element.textContent = busy && pressed === button.key ? `${button.label} …` : button.label;
            element.disabled = busy;
            Object.assign(element.style, {
                height: "48px",
                borderRadius: "24px",
                font: "500 15px Roboto, sans-serif",
                color: button.primary ? "#fff" : color,
                background: button.primary ? color : "transparent",
                border: `1px solid ${color}`,
                opacity: busy ? "0.6" : "1",
            });
            element.addEventListener("click", () => {
                if (element.disabled) return;
                pressed = button.key;
                options.onPress(button.key);
            });
            return element;
        }));
        reportInset(bar.getBoundingClientRect().height);
    };

    return { update };
}
