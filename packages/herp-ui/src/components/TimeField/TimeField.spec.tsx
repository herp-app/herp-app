// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimeField } from "./TimeField";

/**
 * @file Specs of the herp-ui TimeField contract: the value is "HH:mm" in 24 h text while the shown
 * hour cycle follows the locale, a typed complete time is reported and a half-typed one is not,
 * clearing every segment reports null, a field left with a cleared segment shows the stored time
 * again, the minute step moves the arrow keys from step to step and rounds a typed minute, min / max
 * hold the reported time in range, a new value from outside always replaces the shown one, the hidden
 * input carries the reported time, and the states come only from props. Rendered with react-dom into
 * jsdom (no Testing Library).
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

async function render(element: React.ReactElement): Promise<void> {
    await React.act(async () => {
        root.render(element);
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

/** Moves the focus out of the field, to the "next" button rendered beside it. */
async function leave(): Promise<void> {
    await React.act(async () => {
        Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((button) => button.textContent === "next")?.focus();
    });
}

/** A controlled field that takes every reported value. */
function Host(props: { initial: string | null; reported: Array<string | null> } & Omit<React.ComponentProps<typeof TimeField>, "value" | "onValueChange">) {
    const { initial, reported, ...rest } = props;
    const [value, setValue] = React.useState<string | null>(initial);
    return (
        <>
            <TimeField {...rest} value={value} onValueChange={(next) => { reported.push(next); setValue(next); }} />
            <button type="button">next</button>
        </>
    );
}

describe("TimeField", () => {
    it("shows the value in 24 h for de-DE and names the time group by the label", async () => {
        await render(<TimeField label="Start" locale="de-DE" value="09:05" />);
        expect(segments().map((segment) => segment.getAttribute("data-type"))).toEqual(["hour", "minute"]);
        expect(texts()).toEqual(["09", "05"]);
        const group = container.querySelector("[role=group]");
        const labelId = group?.getAttribute("aria-labelledby")?.split(" ")[0] ?? "";
        expect(document.getElementById(labelId)?.textContent).toBe("Start");
    });

    it("shows a 12 h clock for en-US and still reports 24 h text", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="14:30" reported={reported} label="Start" locale="en-US" />);
        expect(segments().map((segment) => segment.getAttribute("data-type"))).toEqual(["hour", "minute", "dayPeriod"]);
        expect(texts()).toEqual(["02", "30", "PM"]);
        await type(segments()[0], "3");
        expect(reported).toEqual(["15:30"]);
        await type(segments()[2], "A");
        expect(reported).toEqual(["15:30", "03:30"]);
    });

    it("reports a complete typed time and a half-typed one not at all", async () => {
        const onValueChange = vi.fn();
        await render(<TimeField label="Start" locale="de-DE" onValueChange={onValueChange} />);
        await type(segments()[0], "14");
        expect(onValueChange).not.toHaveBeenCalled();
        await type(segments()[1], "30");
        expect(onValueChange).toHaveBeenLastCalledWith("14:30");
    });

    it("reports null when every segment is cleared", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="09:05" reported={reported} label="Start" locale="de-DE" />);
        await type(segments()[1], "\b\b");
        await type(segments()[0], "\b\b");
        expect(reported).toEqual([null]);
        expect(segments().every((segment) => segment.hasAttribute("data-placeholder"))).toBe(true);
    });

    it("shows the stored time again when left with a cleared segment", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="09:05" reported={reported} label="Start" locale="de-DE" />);
        await type(segments()[1], "\b\b");
        expect(segments()[1]?.hasAttribute("data-placeholder")).toBe(true);
        await leave();
        expect(texts()).toEqual(["09", "05"]);
        expect(reported).toEqual([]);
    });

    it("moves the minutes from step to step with the arrow keys", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="09:00" reported={reported} label="Start" locale="de-DE" minuteStep={15} />);
        await type(segments()[1], "↑");
        expect(reported).toEqual(["09:15"]);
        expect(texts()).toEqual(["09", "15"]);
        await type(segments()[1], "↑↑↑");
        expect(reported).toEqual(["09:15", "09:30", "09:45", "09:00"]);
        await type(segments()[1], "↓");
        expect(reported).toEqual(["09:15", "09:30", "09:45", "09:00", "09:45"]);
    });

    it("shows the stepped minute at once, also when the caller keeps its value", async () => {
        const onValueChange = vi.fn();
        await render(<TimeField label="Start" locale="de-DE" value="09:00" minuteStep={15} onValueChange={onValueChange} />);
        await type(segments()[1], "↑");
        expect(onValueChange).toHaveBeenLastCalledWith("09:15");
        expect(texts()).toEqual(["09", "15"]);
    });

    it("reports nothing while the typed minute rounds to the stored one", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="09:00" reported={reported} label="Start" locale="de-DE" minuteStep={15} />);
        await type(segments()[1], "07");
        expect(texts()).toEqual(["09", "07"]);
        expect(reported).toEqual([]);
    });

    it("reports a typed minute rounded to the step and shows it rounded when left", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="09:30" reported={reported} label="Start" locale="de-DE" minuteStep={15} />);
        await type(segments()[1], "38");
        expect(reported[reported.length - 1]).toBe("09:45");
        expect(texts()).toEqual(["09", "38"]);
        await leave();
        expect(texts()).toEqual(["09", "45"]);
    });

    it("holds the reported time between min and max", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="12:00" reported={reported} label="Start" locale="de-DE" minTime="08:00" maxTime="18:00" />);
        await type(segments()[0], "20");
        expect(reported[reported.length - 1]).toBe("18:00");
        expect(texts()).toEqual(["20", "00"]);
        await leave();
        expect(texts()).toEqual(["18", "00"]);
        await type(segments()[0], "07");
        expect(reported[reported.length - 1]).toBe("08:00");
        expect(reported.every((time) => time !== null && time >= "08:00" && time <= "18:00")).toBe(true);
        expect(container.firstElementChild?.hasAttribute("data-invalid")).toBe(false);
    });

    it("takes a new value from outside, also the one the shown time rounds or holds to", async () => {
        await render(<TimeField label="Start" locale="de-DE" value="09:38" minuteStep={15} />);
        expect(texts()).toEqual(["09", "38"]);
        await render(<TimeField label="Start" locale="de-DE" value="09:45" minuteStep={15} />);
        expect(texts()).toEqual(["09", "45"]);
        await render(<TimeField label="End" locale="de-DE" value="07:00" minTime="08:00" />);
        expect(texts()).toEqual(["07", "00"]);
        await render(<TimeField label="End" locale="de-DE" value="08:00" minTime="08:00" />);
        expect(texts()).toEqual(["08", "00"]);
    });

    it("shows a new value from outside while typing and after leaving", async () => {
        const noop = () => undefined;
        await render(<><TimeField label="Start" locale="de-DE" value="09:30" minuteStep={15} onValueChange={noop} /><button type="button">next</button></>);
        await type(segments()[1], "38");
        expect(texts()).toEqual(["09", "38"]);
        await render(<><TimeField label="Start" locale="de-DE" value="10:00" minuteStep={15} onValueChange={noop} /><button type="button">next</button></>);
        expect(texts()).toEqual(["10", "00"]);
        await type(segments()[1], "38");
        await leave();
        expect(texts()).toEqual(["10", "00"]);
        await render(<><TimeField label="Start" locale="de-DE" value="10:45" minuteStep={15} onValueChange={noop} /><button type="button">next</button></>);
        expect(texts()).toEqual(["10", "45"]);
    });

    it("keeps a minute shortened with Backspace as typed", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="09:30" reported={reported} label="Start" locale="de-DE" minuteStep={15} />);
        await type(segments()[1], "38\b");
        expect(texts()).toEqual(["09", "03"]);
        expect(reported[reported.length - 1]).toBe("09:00");
    });

    it("shows a rounded minute at once when the change was no typing", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="09:38" reported={reported} label="Start" locale="de-DE" minuteStep={15} />);
        await type(segments()[0], "↑");
        expect(reported).toEqual(["10:45"]);
        expect(texts()).toEqual(["10", "45"]);
    });

    it("gives a form the reported time in the hidden input", async () => {
        const reported: Array<string | null> = [];
        await render(<Host initial="14:30" reported={reported} name="start" label="Start" locale="de-DE" minuteStep={15} />);
        const inputs = () => Array.from(container.querySelectorAll<HTMLInputElement>("input[name=start]")).map((input) => [input.type, input.value]);
        expect(inputs()).toEqual([["hidden", "14:30"]]);
        await type(segments()[1], "38");
        expect(texts()).toEqual(["14", "38"]);
        expect(inputs()).toEqual([["hidden", "14:45"]]);
        await type(segments()[1], "\b\b");
        await type(segments()[0], "\b\b");
        expect(inputs()).toEqual([["hidden", ""]]);
    });

    it("works uncontrolled from defaultValue", async () => {
        const onValueChange = vi.fn();
        await render(<><TimeField label="Start" locale="de-DE" defaultValue="08:15" onValueChange={onValueChange} /><button type="button">next</button></>);
        expect(texts()).toEqual(["08", "15"]);
        await type(segments()[0], "10");
        expect(onValueChange).toHaveBeenLastCalledWith("10:15");
        await leave();
        expect(texts()).toEqual(["10", "15"]);
    });

    it("takes its states only from props", async () => {
        await render(<TimeField label="Start" locale="de-DE" value="09:05" helperText="Local time" />);
        const field = () => container.firstElementChild;
        expect(field()?.hasAttribute("data-invalid")).toBe(false);
        expect(segments()[0]?.getAttribute("aria-invalid")).toBeNull();
        expect(field()?.getAttribute("data-size")).toBe("medium");
        expect(container.textContent).toContain("Local time");
        expect(container.textContent).toContain("schedule");
        await render(<TimeField label="Start" locale="de-DE" value="09:05" error helperText="Too late" size="small" changed />);
        expect(field()?.hasAttribute("data-invalid")).toBe(true);
        expect(segments()[0]?.getAttribute("aria-invalid")).toBe("true");
        expect(field()?.hasAttribute("data-changed")).toBe(true);
        expect(field()?.getAttribute("data-size")).toBe("small");
        await render(<TimeField label="Start" locale="de-DE" value="09:05" disabled />);
        expect(field()?.hasAttribute("data-disabled")).toBe(true);
        expect(segments()[0]?.getAttribute("aria-disabled")).toBe("true");
        await render(<TimeField label="Start" locale="de-DE" value="09:05" locked />);
        expect(field()?.hasAttribute("data-locked")).toBe(true);
        expect(segments()[0]?.getAttribute("aria-readonly")).toBe("true");
        expect(container.textContent).not.toContain("schedule");
        await render(<TimeField label="Start" locale="de-DE" value="09:05" readOnly />);
        expect(field()?.hasAttribute("data-locked")).toBe(false);
        expect(segments()[0]?.getAttribute("aria-readonly")).toBe("true");
    });

    it("does not change a read-only value from the keyboard", async () => {
        const onValueChange = vi.fn();
        await render(<TimeField label="Start" locale="de-DE" value="09:05" readOnly onValueChange={onValueChange} />);
        await type(segments()[0], "↑1");
        expect(onValueChange).not.toHaveBeenCalled();
        expect(texts()).toEqual(["09", "05"]);
    });
});
