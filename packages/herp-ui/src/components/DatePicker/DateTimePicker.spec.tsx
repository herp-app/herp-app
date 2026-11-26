// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DateTimePicker } from "./DateTimePicker";

/**
 * @file Specs of the herp-ui DateTimePicker contract: date and time segments in the locale's order,
 * the value is a local date time "YYYY-MM-DDTHH:mm" without zone, a typed complete value is reported
 * and a half-typed one (time missing, a short year) is not, clearing every segment reports null, a
 * day picked in the calendar keeps the time, min / max disable days and hold the reported value in
 * range (also in the shown value), the minute step moves the arrow keys, a new value from outside
 * always replaces the shown one, the hidden input carries the reported value, and the states come
 * only from props. Rendered with react-dom into jsdom (no Testing Library).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no CSS.escape, which React Aria's popover uses.
(globalThis as unknown as { CSS: { escape: (value: string) => string } }).CSS ??= { escape: (value: string) => value };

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

async function render(element: React.ReactElement): Promise<void> {
    await React.act(async () => {
        root.render(element);
    });
}

async function click(element: HTMLElement | null | undefined): Promise<void> {
    await React.act(async () => {
        element?.click();
    });
}

function segments(): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>("[role=spinbutton]"));
}

function texts(): Array<string | null> {
    return segments().map((segment) => segment.textContent);
}

/** Types into a segment. "\b" is a Backspace, "↑" / "↓" the arrow keys. */
async function type(segment: HTMLElement | undefined, text: string): Promise<void> {
    if (!segment) {
        throw new Error("no segment");
    }
    await React.act(async () => {
        segment.focus();
    });
    for (const key of text) {
        await React.act(async () => {
            if (key === "\b") {
                segment.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
                segment.dispatchEvent(new InputEvent("beforeinput", { inputType: "deleteContentBackward", bubbles: true, cancelable: true }));
                return;
            }
            if (key === "↑" || key === "↓") {
                segment.dispatchEvent(new KeyboardEvent("keydown", { key: key === "↑" ? "ArrowUp" : "ArrowDown", bubbles: true, cancelable: true }));
                return;
            }
            segment.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
            segment.dispatchEvent(new InputEvent("beforeinput", { data: key, inputType: "insertText", bubbles: true, cancelable: true }));
        });
    }
}

/** The day button of the open calendar with this number. */
function day(number: string): HTMLElement | undefined {
    return Array.from(document.querySelectorAll<HTMLElement>("[role=gridcell] > *")).find((cell) => cell.textContent === number);
}

/** A controlled picker that takes every reported value. */
function Host(props: { initial: string | null; reported: Array<string | null> } & Omit<React.ComponentProps<typeof DateTimePicker>, "value" | "onValueChange">) {
    const { initial, reported, ...rest } = props;
    const [value, setValue] = React.useState<string | null>(initial);
    return (
        <>
            <DateTimePicker {...rest} value={value} onValueChange={(next) => { reported.push(next); setValue(next); }} />
            <button type="button">next</button>
        </>
    );
}

describe("DateTimePicker", () => {
    it("orders date and time segments by locale and shows the local value", async () => {
        await render(<DateTimePicker label="Start" locale="de-DE" value="2026-11-04T09:05" />);
        expect(segments().map((segment) => segment.getAttribute("data-type"))).toEqual(["day", "month", "year", "hour", "minute"]);
        expect(texts()).toEqual(["04", "11", "2026", "09", "05"]);
        const group = container.querySelector("[role=group]");
        const labelId = group?.getAttribute("aria-labelledby")?.split(" ")[0] ?? "";
        expect(document.getElementById(labelId)?.textContent).toBe("Start");
    });

    it("shows nothing for a value with a zone, the caller converts it first", async () => {
        await render(<DateTimePicker label="Start" locale="de-DE" value="2026-11-04T09:05:00.000Z" />);
        expect(segments().every((segment) => segment.hasAttribute("data-placeholder"))).toBe(true);
    });

    it("reports a complete typed value, nothing while the time is missing", async () => {
        const onValueChange = vi.fn();
        await render(<DateTimePicker label="Start" locale="de-DE" onValueChange={onValueChange} />);
        await type(segments()[0], "17");
        await type(segments()[1], "11");
        await type(segments()[2], "2026");
        await type(segments()[3], "14");
        expect(onValueChange).not.toHaveBeenCalled();
        await type(segments()[4], "30");
        expect(onValueChange).toHaveBeenLastCalledWith("2026-11-17T14:30");
    });

    it("keeps a half-typed year to itself and shows the stored value again on leaving", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="2024-03-07T09:30" reported={reported} label="Start" locale="de-DE" />);
        const year = segments()[2];
        await type(year, "\b\b\b\b");
        await type(year, "202");
        expect(segments()[2]?.textContent).toBe("202");
        expect(reported).toEqual([]);
        await React.act(async () => {
            Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((button) => button.textContent === "next")?.focus();
        });
        expect(texts()).toEqual(["07", "03", "2024", "09", "30"]);
        expect(reported).toEqual([]);
    });

    it("reports null when every segment is cleared", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="2026-11-04T09:05" reported={reported} label="Start" locale="de-DE" />);
        for (const index of [4, 3, 2, 1, 0]) {
            await type(segments()[index], "\b\b\b\b");
        }
        expect(reported).toEqual([null]);
    });

    it("keeps the time when a day is picked in the calendar", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="2026-11-04T09:30" reported={reported} label="Start" locale="de-DE" />);
        await click(container.querySelector<HTMLElement>("button"));
        await click(day("12"));
        expect(reported).toEqual(["2026-11-12T09:30"]);
        expect(texts()).toEqual(["12", "11", "2026", "09", "30"]);
    });

    it("disables days outside min / max and holds the reported value in range", async () => {
        const reported: Array<string | null> = [];
        await render(
            <Host
                initial="2026-11-15T07:00"
                reported={reported}
                label="Start"
                locale="de-DE"
                minDate="2026-11-10T08:00"
                maxDate="2026-11-20T18:00"
            />,
        );
        await click(container.querySelector<HTMLElement>("button"));
        expect(day("9")?.getAttribute("aria-disabled")).toBe("true");
        expect(day("10")?.getAttribute("aria-disabled")).not.toBe("true");
        expect(day("21")?.getAttribute("aria-disabled")).toBe("true");
        await click(day("10"));
        expect(reported).toEqual(["2026-11-10T08:00"]);
        expect(texts()).toEqual(["10", "11", "2026", "08", "00"]);
        expect(container.firstElementChild?.hasAttribute("data-invalid")).toBe(false);
    });

    it("holds a typed day after max at the bound with its time", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="2026-11-15T09:00" reported={reported} label="Start" locale="de-DE" maxDate="2026-11-20T18:00" />);
        await type(segments()[0], "25");
        expect(reported[reported.length - 1]).toBe("2026-11-20T18:00");
        expect(reported.every((value) => value !== null && value <= "2026-11-20T18:00")).toBe(true);
    });

    it("shows the rounded minute after a day is picked in the calendar", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="2026-11-15T09:38" reported={reported} label="Start" locale="de-DE" minuteStep={15} />);
        await click(container.querySelector<HTMLElement>("button"));
        await click(day("12"));
        expect(reported).toEqual(["2026-11-12T09:45"]);
        expect(texts()).toEqual(["12", "11", "2026", "09", "45"]);
    });

    it("shows the rounded minute after a day is picked with the keyboard", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="2026-11-15T09:38" reported={reported} label="Start" locale="de-DE" minuteStep={15} />);
        await click(container.querySelector<HTMLElement>("button"));
        const cell = day("12");
        await React.act(async () => {
            cell?.focus();
        });
        await React.act(async () => {
            cell?.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
            cell?.dispatchEvent(new KeyboardEvent("keyup", { key: " ", bubbles: true, cancelable: true }));
        });
        expect(reported).toEqual(["2026-11-12T09:45"]);
        expect(texts()).toEqual(["12", "11", "2026", "09", "45"]);
    });

    it("does not take a key from before a click on the calendar as typing", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="2026-11-15T09:38" reported={reported} label="Start" locale="de-DE" minuteStep={15} />);
        await type(segments()[3], "x");
        expect(reported).toEqual([]);
        await click(container.querySelector<HTMLElement>("button"));
        await click(day("12"));
        expect(reported).toEqual(["2026-11-12T09:45"]);
        expect(texts()).toEqual(["12", "11", "2026", "09", "45"]);
    });

    it("takes a new value from outside, also the one the shown value rounds to", async () => {
        await render(<DateTimePicker label="Start" locale="de-DE" value="2026-11-24T09:38" minuteStep={15} />);
        expect(texts()).toEqual(["24", "11", "2026", "09", "38"]);
        await render(<DateTimePicker label="Start" locale="de-DE" value="2026-11-24T09:45" minuteStep={15} />);
        expect(texts()).toEqual(["24", "11", "2026", "09", "45"]);
    });

    it("gives a form the reported value in one hidden input", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="2026-11-24T14:30" reported={reported} name="at" label="Start" locale="de-DE" minuteStep={15} />);
        const inputs = () => Array.from(container.querySelectorAll<HTMLInputElement>("input[name=at]")).map((input) => [input.type, input.value]);
        expect(inputs()).toEqual([["hidden", "2026-11-24T14:30"]]);
        await type(segments()[4], "38");
        expect(inputs()).toEqual([["hidden", "2026-11-24T14:45"]]);
    });

    it("moves the minutes from step to step with the arrow keys", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="2026-11-04T09:00" reported={reported} label="Start" locale="de-DE" minuteStep={30} />);
        await type(segments()[4], "↑");
        expect(reported).toEqual(["2026-11-04T09:30"]);
        expect(texts()).toEqual(["04", "11", "2026", "09", "30"]);
        await type(segments()[4], "↓↓");
        expect(reported).toEqual(["2026-11-04T09:30", "2026-11-04T09:00", "2026-11-04T09:30"]);
    });

    it("takes its states only from props and has no calendar button when locked or read only", async () => {
        const field = () => container.firstElementChild;
        await render(<DateTimePicker label="Start" locale="de-DE" value="2026-11-04T09:05" error helperText="Too late" size="small" changed />);
        expect(field()?.hasAttribute("data-invalid")).toBe(true);
        expect(segments()[3]?.getAttribute("aria-invalid")).toBe("true");
        expect(field()?.hasAttribute("data-changed")).toBe(true);
        expect(field()?.getAttribute("data-size")).toBe("small");
        expect(container.textContent).toContain("Too late");
        expect(container.querySelector("button")).not.toBeNull();
        await render(<DateTimePicker label="Start" locale="de-DE" value="2026-11-04T09:05" locked />);
        expect(field()?.hasAttribute("data-locked")).toBe(true);
        expect(field()?.hasAttribute("data-invalid")).toBe(false);
        expect(container.querySelector("button")).toBeNull();
        expect(segments()[3]?.getAttribute("aria-readonly")).toBe("true");
        await render(<DateTimePicker label="Start" locale="de-DE" value="2026-11-04T09:05" readOnly />);
        expect(field()?.hasAttribute("data-locked")).toBe(false);
        expect(container.querySelector("button")).toBeNull();
        expect(segments()[3]?.getAttribute("aria-invalid")).toBeNull();
        await render(<DateTimePicker label="Start" locale="de-DE" value="2026-11-04T09:05" required />);
        expect(segments()[3]?.getAttribute("aria-required")).toBe("true");
        await render(<DateTimePicker label="Start" locale="de-DE" value="2026-11-04T09:05" disabled />);
        expect(field()?.hasAttribute("data-disabled")).toBe(true);
        expect(segments()[3]?.getAttribute("aria-disabled")).toBe("true");
    });
});
