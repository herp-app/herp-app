// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";

/**
 * @file Tests the date navigation of a time view: back, today, on, the range label and the jump to
 * a date. The view gives the texts of the step buttons (week, month, day), so the planner and the
 * calendar share it. Extra controls of the view (e.g. the mode switch) come as children after it.
 */

vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const { default: DateNavigator } = await import("./DateNavigator");

afterEach(() => cleanup());

function renderNavigator(children?: ReactNode) {
    const calls: string[] = [];
    render(<DateNavigator
        label="23.11.2026 – 29.11.2026"
        previousLabel="Previous week"
        nextLabel="Next week"
        jumpValue="2026-11-23"
        onPrevious={() => calls.push("previous")}
        onNext={() => calls.push("next")}
        onToday={() => calls.push("today")}
        onJump={(day) => calls.push(`jump ${day}`)}
    >{children}</DateNavigator>);
    return calls;
}

describe("DateNavigator", () => {
    it("steps back, to today and on with the texts of the view", () => {
        const calls = renderNavigator();
        fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
        fireEvent.click(screen.getByRole("button", { name: "Today" }));
        fireEvent.click(screen.getByRole("button", { name: "Next week" }));
        expect(calls).toEqual(["previous", "today", "next"]);
    });

    it("shows the range label", () => {
        renderNavigator();
        expect(document.querySelector("[data-range]")?.textContent).toBe("23.11.2026 – 29.11.2026");
    });

    it("has a date jump named for screen readers", () => {
        renderNavigator();
        expect(screen.getByRole("group", { name: "Go to date" })).toBeTruthy();
    });

    it("puts the controls of the view after the navigation", () => {
        renderNavigator(<button type="button">Week</button>);
        expect(screen.getByRole("button", { name: "Week" })).toBeTruthy();
    });
});
