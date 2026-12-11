// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToggleGroup, type ToggleGroupProps } from "./ToggleGroup";

/**
 * @file Specs of the herp-ui ToggleGroup: a named group of toggle buttons with exactly one pressed,
 * a press on another segment reports its value, a press on the pressed one keeps it (no empty
 * choice), disabled ignores presses, icon only names each segment by its label, a segment with a
 * tooltip keeps its label as its name, arrow keys move the
 * focus between the segments, and size, className and ref land on the root.
 * Rendered with react-dom into jsdom (no Testing Library).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Mode = "month" | "week" | "day";

const OPTIONS: ToggleGroupProps<Mode>["options"] = [
    { value: "month", label: "Month", icon: "calendar_view_month" },
    { value: "week", label: "Week", icon: "calendar_view_week" },
    { value: "day", label: "Day" },
];

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    React.act(() => root.unmount());
    container.remove();
});

function renderGroup(props: Partial<ToggleGroupProps<Mode>> = {}): void {
    React.act(() => {
        root.render(
            <ToggleGroup<Mode>
                options={OPTIONS}
                value="week"
                onValueChange={vi.fn()}
                aria-label="Calendar mode"
                {...props}
            />,
        );
    });
}

function segments(): HTMLButtonElement[] {
    return Array.from(container.querySelectorAll<HTMLButtonElement>("button"));
}

describe("ToggleGroup", () => {
    it("renders a named group with one pressed segment per option", () => {
        renderGroup();
        const group = container.querySelector<HTMLElement>("[role='group']");
        expect(group?.getAttribute("aria-label")).toBe("Calendar mode");
        expect(segments().map((segment) => segment.textContent)).toEqual([
            "calendar_view_monthMonth",
            "calendar_view_weekWeek",
            "Day",
        ]);
        expect(segments().map((segment) => segment.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
        expect(segments()[1].hasAttribute("data-pressed")).toBe(true);
    });

    it("reports the value of another segment when it is pressed", () => {
        const onValueChange = vi.fn();
        renderGroup({ onValueChange });
        React.act(() => segments()[2].click());
        expect(onValueChange).toHaveBeenCalledTimes(1);
        expect(onValueChange).toHaveBeenCalledWith("day");
    });

    it("keeps the pressed segment when it is pressed again", () => {
        const onValueChange = vi.fn();
        renderGroup({ onValueChange });
        React.act(() => segments()[1].click());
        expect(onValueChange).not.toHaveBeenCalled();
        expect(segments()[1].getAttribute("aria-pressed")).toBe("true");
    });

    it("follows a new value from outside", () => {
        renderGroup({ value: "week" });
        renderGroup({ value: "month" });
        expect(segments().map((segment) => segment.getAttribute("aria-pressed"))).toEqual(["true", "false", "false"]);
    });

    it("ignores presses while disabled", () => {
        const onValueChange = vi.fn();
        renderGroup({ onValueChange, disabled: true });
        expect(container.querySelector("[role='group']")?.hasAttribute("data-disabled")).toBe(true);
        expect(segments().every((segment) => segment.hasAttribute("data-disabled"))).toBe(true);
        React.act(() => segments()[0].click());
        expect(onValueChange).not.toHaveBeenCalled();
    });

    it("names icon-only segments by their label and shows no text", () => {
        renderGroup({
            iconOnly: true,
            options: [
                { value: "month", label: "Month", icon: "calendar_view_month" },
                { value: "week", label: "Week", icon: "calendar_view_week" },
            ],
        });
        expect(segments().map((segment) => segment.getAttribute("aria-label"))).toEqual(["Month", "Week"]);
        expect(segments().map((segment) => segment.textContent)).toEqual(["calendar_view_month", "calendar_view_week"]);
    });

    it("keeps the label as the name of a segment with a tooltip", () => {
        renderGroup({
            options: [
                { value: "month", label: "Month", tooltip: "Shows the whole month" },
                { value: "week", label: "Week" },
            ],
        });
        // The tooltip would otherwise name the segment after its text; the visible label stays its name.
        expect(segments().map((segment) => segment.getAttribute("aria-label"))).toEqual(["Month", null]);
        expect(segments().map((segment) => segment.textContent)).toEqual(["Month", "Week"]);
    });

    it("moves the focus to the next segment with the arrow keys", async () => {
        renderGroup();
        const [first, second] = segments();
        React.act(() => first.focus());
        expect(document.activeElement).toBe(first);
        // Base UI moves the focus in a microtask, so the act is async.
        await React.act(async () => {
            first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
        });
        expect(document.activeElement).toBe(second);
    });

    it("puts size, className and ref on the root", () => {
        const ref = React.createRef<HTMLDivElement>();
        React.act(() => {
            root.render(
                <ToggleGroup<Mode>
                    ref={ref}
                    options={OPTIONS}
                    value="day"
                    onValueChange={vi.fn()}
                    size="small"
                    className="toolbarSpot"
                />,
            );
        });
        const group = container.querySelector<HTMLElement>("[role='group']");
        expect(ref.current).toBe(group);
        expect(group?.getAttribute("data-size")).toBe("small");
        expect(group?.classList.contains("toolbarSpot")).toBe(true);
    });
});
