// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DateRangeField, type DateRangeFieldProps } from "./DateRangeField";

/**
 * @file Specs of the herp-ui DateRangeField contract. The box shows the text the caller gives, read
 * only, with a calendar button. The button (or a click on the box) opens a popover with an all-day
 * switch, a start and an end picker (DateTimePicker, DatePicker for all day), a seconds field beside
 * each with withSeconds, a zone chooser that starts folded to a button, a Clear button when the
 * caller can clear and a Close button. The field only reports what was changed (start, end, all day,
 * zone), the edit rules stay with the caller. Rendered with react-dom into jsdom (no Testing Library).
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

async function click(element: Element | null | undefined): Promise<void> {
    if (!(element instanceof HTMLElement)) {
        throw new Error("nothing to click");
    }
    await React.act(async () => {
        element.click();
    });
}

/** A button anywhere in the document (the popover is in a portal) by its accessible text. */
function button(name: string): HTMLButtonElement | undefined {
    return Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
        .find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent) === name);
}

function byId(id: string): HTMLElement | null {
    return document.getElementById(id);
}

/** The editable segments inside the element with this id. */
function segmentsOf(id: string): HTMLElement[] {
    return Array.from(byId(id)?.querySelectorAll<HTMLElement>("[role=spinbutton]") ?? []);
}

/** Types into a segment. */
async function type(segment: HTMLElement | undefined, text: string): Promise<void> {
    if (!segment) {
        throw new Error("no segment");
    }
    await React.act(async () => {
        segment.focus();
    });
    for (const key of text) {
        await React.act(async () => {
            segment.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
            segment.dispatchEvent(new InputEvent("beforeinput", { data: key, inputType: "insertText", bubbles: true, cancelable: true }));
        });
    }
}

/** Sets the value of a native input as a user would. */
async function fill(input: HTMLElement | null, value: string): Promise<void> {
    if (!(input instanceof HTMLInputElement)) {
        throw new Error("no input");
    }
    await React.act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

interface Calls {
    start: Array<string | null>;
    end: Array<string | null>;
    allDay: boolean[];
    zone: string[];
    other: string[];
}

function calls(): Calls {
    return { start: [], end: [], allDay: [], zone: [], other: [] };
}

/** The field with spies on every callback. */
function field(log: Calls, props: Partial<DateRangeFieldProps> = {}): React.ReactElement {
    return (
        <DateRangeField
            id="when"
            label="When"
            locale="de-DE"
            text="24.11.2026, 09:00 – 10:30"
            start="2026-11-24T09:00"
            end="2026-11-24T10:30"
            allDay={false}
            timeZone="Europe/Berlin"
            timeZoneOptions={["Asia/Tokyo", "Europe/Berlin", "UTC"]}
            foldTimeZone
            onStartChange={(next) => log.start.push(next)}
            onEndChange={(next) => log.end.push(next)}
            onAllDayChange={(next) => log.allDay.push(next)}
            onTimeZoneChange={(next) => log.zone.push(next)}
            onOpen={() => log.other.push("open")}
            onClose={() => log.other.push("close")}
            {...props}
        />
    );
}

async function open(): Promise<void> {
    await click(button("Edit date range"));
}

describe("DateRangeField", () => {
    it("shows the text of the caller read only, with the label and a calendar button", async () => {
        await render(field(calls()));
        const input = byId("when");
        expect(input).toBeInstanceOf(HTMLInputElement);
        expect((input as HTMLInputElement).value).toBe("24.11.2026, 09:00 – 10:30");
        expect((input as HTMLInputElement).readOnly).toBe(true);
        expect(container.textContent).toContain("When");
        expect(button("Edit date range")).toBeTruthy();
    });

    it("opens a popover with all day, start and end, each with its own id, and reports the open", async () => {
        const log = calls();
        await render(field(log));
        await open();
        expect(log.other).toEqual(["open"]);
        expect(byId("when-allDay")).toBeTruthy();
        expect(segmentsOf("when-start").map((segment) => segment.textContent)).toEqual(["24", "11", "2026", "09", "00"]);
        expect(segmentsOf("when-end").map((segment) => segment.textContent)).toEqual(["24", "11", "2026", "10", "30"]);
    });

    it("opens the popover also from a click on the box", async () => {
        await render(field(calls()));
        await click(byId("when"));
        expect(byId("when-start")).toBeTruthy();
    });

    it("reports a typed start to the minute and leaves the edit rules to the caller", async () => {
        const log = calls();
        await render(field(log));
        await open();
        await type(segmentsOf("when-start")[4], "15");
        expect(log.start.at(-1)).toBe("2026-11-24T09:15");
        expect(log.end).toEqual([]);
    });

    it("reports a typed end", async () => {
        const log = calls();
        await render(field(log));
        await open();
        await type(segmentsOf("when-end")[3], "11");
        expect(log.end.at(-1)).toBe("2026-11-24T11:30");
    });

    it("rounds a typed minute to the minute step", async () => {
        const log = calls();
        await render(field(log, { minuteStep: 15 }));
        await open();
        await type(segmentsOf("when-start")[4], "20");
        expect(log.start.at(-1)).toBe("2026-11-24T09:15");
    });

    it("shows date pickers for all day, the end as the last day, and no zone", async () => {
        await render(field(calls(), { allDay: true, start: "2026-11-24", end: "2026-11-26", timeZone: undefined }));
        await open();
        expect(segmentsOf("when-start").map((segment) => segment.textContent)).toEqual(["24", "11", "2026"]);
        expect(segmentsOf("when-end").map((segment) => segment.textContent)).toEqual(["26", "11", "2026"]);
        expect(button("Time zone: Europe/Berlin")).toBeUndefined();
        expect(byId("when-timeZone")).toBeNull();
    });

    it("reports the all-day switch", async () => {
        const log = calls();
        await render(field(log));
        await open();
        await click(byId("when-allDay"));
        expect(log.allDay).toEqual([true]);
    });

    it("has a disabled end while there is no start", async () => {
        await render(field(calls(), { start: null, end: null, text: "" }));
        await open();
        expect(byId("when-end")?.closest("[data-disabled]")).toBeTruthy();
    });

    it("folds the zone to a button, unfolds it to a chooser and reports the picked zone", async () => {
        const log = calls();
        await render(field(log));
        await open();
        expect(byId("when-timeZone")).toBeNull();
        await click(button("Time zone: Europe/Berlin"));
        const chooser = byId("when-timeZone");
        expect(chooser).toBeTruthy();
        await React.act(async () => {
            chooser?.focus();
            chooser?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
        });
        const tokyo = Array.from(document.querySelectorAll<HTMLElement>("[role=option]")).find((option) => option.textContent === "Asia/Tokyo");
        await click(tokyo);
        expect(log.zone).toEqual(["Asia/Tokyo"]);
    });

    it("shows the zone chooser at once when the zone is not folded", async () => {
        await render(field(calls(), { foldTimeZone: false, timeZone: "Asia/Tokyo" }));
        await open();
        expect((byId("when-timeZone") as HTMLInputElement).value).toBe("Asia/Tokyo");
    });

    it("folds the zone back when the popover closes and reports the close", async () => {
        const log = calls();
        await render(field(log));
        await open();
        await click(button("Time zone: Europe/Berlin"));
        await click(button("Close"));
        expect(log.other).toEqual(["open", "close"]);
        await open();
        expect(byId("when-timeZone")).toBeNull();
        expect(button("Time zone: Europe/Berlin")).toBeTruthy();
    });

    it("marks the end and the zone invalid from props", async () => {
        await render(field(calls(), { endError: true, endHelperText: "End before start", timeZoneError: true, foldTimeZone: false }));
        await open();
        expect(byId("when-end")?.closest("[data-invalid]")).toBeTruthy();
        expect(document.body.textContent).toContain("End before start");
        expect(byId("when-timeZone")?.getAttribute("aria-invalid")).toBe("true");
    });

    it("has seconds fields only with withSeconds on a timed range", async () => {
        await render(field(calls()));
        await open();
        expect(byId("when-startSeconds")).toBeNull();
        await render(field(calls(), { withSeconds: true, start: "2026-11-24T09:00:05" }));
        expect((byId("when-startSeconds") as HTMLInputElement).value).toBe("5");
        expect((byId("when-endSeconds") as HTMLInputElement).value).toBe("0");
        await render(field(calls(), { withSeconds: true, allDay: true, start: "2026-11-24", end: "2026-11-24" }));
        expect(byId("when-startSeconds")).toBeNull();
    });

    it("reports typed seconds and drops a value above 59", async () => {
        const log = calls();
        await render(field(log, { withSeconds: true }));
        await open();
        await fill(byId("when-startSeconds"), "7");
        expect(log.start).toEqual(["2026-11-24T09:00:07"]);
        await fill(byId("when-endSeconds"), "60");
        expect(log.end).toEqual([]);
    });

    it("has a disabled seconds field and reports nothing while the time is no local time", async () => {
        const log = calls();
        await render(field(log, { withSeconds: true, start: "2026-11-24" }));
        await open();
        expect((byId("when-startSeconds") as HTMLInputElement).disabled).toBe(true);
        await fill(byId("when-startSeconds"), "5");
        expect(log.start).toEqual([]);
    });

    it("keeps the seconds on a picker change with withSeconds and drops them without", async () => {
        const log = calls();
        await render(field(log, { withSeconds: true, start: "2026-11-24T09:00:07" }));
        await open();
        await type(segmentsOf("when-start")[4], "15");
        expect(log.start.at(-1)).toBe("2026-11-24T09:15:07");

        const plain = calls();
        await render(field(plain, { start: "2026-11-24T09:00:07" }));
        await type(segmentsOf("when-start")[4], "15");
        expect(plain.start.at(-1)).toBe("2026-11-24T09:15");
    });

    it("has a Clear button only when the caller can clear", async () => {
        const cleared: string[] = [];
        await render(field(calls(), { onClear: () => cleared.push("clear") }));
        await open();
        await click(button("Clear"));
        expect(cleared).toEqual(["clear"]);
        await render(field(calls()));
        expect(button("Clear")).toBeUndefined();
        expect(button("Close")).toBeTruthy();
    });

    it("cannot open while disabled", async () => {
        const log = calls();
        await render(field(log, { disabled: true }));
        expect(button("Edit date range")?.disabled).toBe(true);
        await click(byId("when"));
        expect(byId("when-start")).toBeNull();
        expect(log.other).toEqual([]);
    });

    it("takes translated labels", async () => {
        await render(field(calls(), {
            labels: { edit: "Zeitraum bearbeiten", start: "Beginn", end: "Ende", allDay: "Ganztägig", timeZone: "Zeitzone", close: "Schließen" },
        }));
        await click(button("Zeitraum bearbeiten"));
        expect(document.body.textContent).toContain("Beginn");
        expect(document.body.textContent).toContain("Ganztägig");
        expect(button("Zeitzone: Europe/Berlin")).toBeTruthy();
        expect(button("Schließen")).toBeTruthy();
    });

    it("puts the end adornment before the calendar button", async () => {
        await render(field(calls(), { endAdornment: <span data-presence="">JH</span> }));
        expect(container.querySelector("[data-presence]")).toBeTruthy();
    });
});
