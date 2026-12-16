import type { IDateRangeValue, IFieldDateRange, IFieldsInputWidgetProps, IFieldWidget, IFormState, IValues } from "herp-types";
import { useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Specs of the dateRange input. The field shows the range as text in the display zone (here
 * Europe/Berlin) and a calendar button. The button opens a popover with start, end, an all-day
 * switch and the zone. Run it also under TZ=America/Los_Angeles and TZ=Pacific/Auckland (web
 * test:tz), the zone of the browser must never count. The widget writes the whole value at once
 * and only startLocal, endLocal, allDay and timeZone. A new value takes the display zone. All day
 * drops the zone and shows the last day, the stored end is the day after. Moving the start keeps
 * the duration, a zone change keeps the wall time. The problems of herp-times show as the error.
 * Before there is a value, the all-day switch and the zone chooser only set what the first value
 * gets. The seconds fields show only with withSeconds on a timed value.
 */

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));
vi.mock("../../../forms/fieldsLayer/FieldFocusingUsers", () => ({ default: () => null }));
vi.mock("../../../forms/fieldsLayer/FieldEditedUsersDefault", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

// jsdom has no CSS.escape, which React Aria's popover uses.
(globalThis as unknown as { CSS: { escape: (value: string) => string } }).CSS ??= { escape: (value: string) => value };

const { default: FieldDateRangeDefault } = await import("./FieldDateRangeDefault");
const { displayTimeZoneAtom } = await import("../../../../utils/displayTimeZone");

type Props = IFieldsInputWidgetProps<IDateRangeValue, IFieldDateRange, IFieldWidget<IValues>>;

const DISPLAY_ZONE = "Europe/Berlin";
const HID = "6b05f2a1c0ffee0000000001";

const FIELD = {
    _hid: `Field__dateRange.${HID}`, type: "field", fieldType: "dateRange", bundle: "b",
    name: "when", label: "When", optional: true,
} as unknown as IFieldDateRange;

/** The id of the range input. The pickers add -start, -end and so on. */
const ID = `Field__dateRange.${HID}`;

const TIMED: IDateRangeValue = { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30", timeZone: DISPLAY_ZONE };

interface RenderOptions {
    field?: IFieldDateRange;
    zone?: string;
    configuration?: Record<string, unknown>;
    error?: string | null;
    /** Does not give a change back as the new value, as a form does a moment later. */
    uncontrolled?: boolean;
}

/** The widget with its value in state, so a change comes back as the new value like in a form. */
function Controlled(props: Props) {
    const [value, setValue] = useState<IDateRangeValue | null>(props.value);
    return <FieldDateRangeDefault {...props} value={value} onChange={(next, path) => {
        setValue(next === null ? null : next as IDateRangeValue);
        props.onChange(next, path);
    }} />;
}

function renderWidget(value: IDateRangeValue | null, options: RenderOptions = {}) {
    const store = createStore();
    store.set(displayTimeZoneAtom, options.zone ?? DISPLAY_ZONE);
    const onChange = vi.fn();
    const onBlur = vi.fn();
    const onFocus = vi.fn();
    const props = {
        field: options.field ?? FIELD, value, path: ["when"], schemaPath: ["when"],
        onChange, onBlur, onFocus,
        widget: { _hid: "FieldWidget.1", configuration: options.configuration ?? {} },
        formConfiguration: { mode: "edit" } as IFormState["formConfiguration"],
        error: options.error ?? null, errorShow: !!options.error,
    } as unknown as Props;
    const view = render(<Provider store={store}>{options.uncontrolled ? <FieldDateRangeDefault {...props} /> : <Controlled {...props} />}</Provider>);
    return { ...view, onChange, onBlur, onFocus, store };
}

/** The text field that shows the range. */
function rangeInput(): HTMLInputElement {
    const input = document.getElementById(ID);
    if (!(input instanceof HTMLInputElement)) throw new Error("no range input");
    return input;
}

async function openPopover() {
    await act(async () => { screen.getByRole("button", { name: "Edit date range" }).click(); });
}

/** The editable segments of the picker with this id. */
function segmentsOf(id: string): HTMLElement[] {
    const picker = document.getElementById(id);
    if (!picker) throw new Error(`no picker ${id}`);
    return Array.from(picker.querySelectorAll<HTMLElement>("[role=spinbutton]"));
}

function shown(id: string): string[] {
    return segmentsOf(id).map((segment) => segment.textContent ?? "");
}

/** The text of the labels that name the element with this id. */
function labelOf(id: string): string {
    const ids = document.getElementById(id)?.getAttribute("aria-labelledby")?.split(" ") ?? [];
    return ids.map((labelId) => document.getElementById(labelId)?.textContent ?? "").join(" ");
}

/** Types into a date segment. "\b" is a Backspace. */
async function type(segment: HTMLElement | undefined, text: string) {
    if (!segment) throw new Error("no segment");
    await act(async () => { segment.focus(); });
    for (const key of text) {
        await act(async () => {
            if (key === "\b") {
                segment.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
                segment.dispatchEvent(new InputEvent("beforeinput", { inputType: "deleteContentBackward", bubbles: true, cancelable: true }));
                return;
            }
            segment.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
            segment.dispatchEvent(new InputEvent("beforeinput", { data: key, inputType: "insertText", bubbles: true, cancelable: true }));
        });
    }
}

function lastValue(onChange: ReturnType<typeof vi.fn>): unknown {
    expect(onChange).toHaveBeenCalled();
    return onChange.mock.calls.at(-1)?.[0];
}

async function toggleAllDay() {
    await act(async () => { screen.getByRole("switch", { name: "All day" }).click(); });
}

afterEach(() => cleanup());

describe("FieldDateRangeDefault", () => {
    it("shows the range as text in the display zone", () => {
        renderWidget(TIMED, { zone: "America/New_York" });
        expect(rangeInput().value).toBe("24 Nov 2026, 03:00–04:30");
    });

    it("shows an all-day value on its days in every display zone", () => {
        renderWidget({ startLocal: "2026-11-24", endLocal: "2026-11-26", allDay: true }, { zone: "Pacific/Auckland" });
        // The space around the dash depends on the ICU data of the Node version.
        expect(rangeInput().value.replace(/\s*–\s*/, "–")).toBe("24–25 Nov 2026");
    });

    it("opens a popover with start, end, all day and each its own id and label", async () => {
        const { onFocus } = renderWidget(TIMED);
        await openPopover();
        expect(onFocus).toHaveBeenCalled();
        expect(shown(`${ID}-start`)).toEqual(["24", "11", "2026", "09", "00"]);
        expect(shown(`${ID}-end`)).toEqual(["24", "11", "2026", "10", "30"]);
        expect(labelOf(`${ID}-start`)).toContain("Start");
        expect(labelOf(`${ID}-end`)).toContain("End");
        expect(screen.getByRole("switch", { name: "All day" }).getAttribute("aria-checked")).toBe("false");
    });

    it("moves the end with the start, so the duration stays", async () => {
        const { onChange } = renderWidget(TIMED);
        await openPopover();
        await type(segmentsOf(`${ID}-start`)[0], "\b\b25");
        expect(lastValue(onChange)).toEqual({ startLocal: "2026-11-25T09:00", endLocal: "2026-11-25T10:30", timeZone: DISPLAY_ZONE });
    });

    it("writes only the four parts, never the moments of the server", async () => {
        const fromServer = { ...TIMED, start: "2026-11-24T08:00:00.000Z", end: "2026-11-24T09:30:00.000Z", seriesEnd: "2026-11-24T09:30:00.000Z" };
        const { onChange } = renderWidget(fromServer);
        await openPopover();
        await type(segmentsOf(`${ID}-end`)[3], "\b\b11");
        expect(lastValue(onChange)).toEqual({ ...TIMED, endLocal: "2026-11-24T11:30" });
    });

    it("starts a new value one hour long in the display zone", async () => {
        const { onChange } = renderWidget(null, { zone: "America/New_York" });
        await openPopover();
        const start = `${ID}-start`;
        await type(segmentsOf(start)[0], "07");
        await type(segmentsOf(start)[1], "03");
        await type(segmentsOf(start)[2], "2027");
        await type(segmentsOf(start)[3], "14");
        await type(segmentsOf(start)[4], "05");
        expect(lastValue(onChange)).toEqual({ startLocal: "2027-03-07T14:05", endLocal: "2027-03-07T15:05", timeZone: "America/New_York" });
    });

    it("drops the zone when all day is ticked and shows the last day", async () => {
        const { onChange } = renderWidget({ startLocal: "2026-11-24T09:00", endLocal: "2026-11-26T10:00", timeZone: "Asia/Tokyo" });
        await openPopover();
        await toggleAllDay();
        const written = lastValue(onChange);
        expect(written).toEqual({ startLocal: "2026-11-24", endLocal: "2026-11-27", allDay: true });
        expect(Object.keys(written as object)).not.toContain("timeZone");
        expect(shown(`${ID}-end`)).toEqual(["26", "11", "2026"]);
        expect(screen.queryByRole("combobox", { name: "Time zone" })).toBeNull();
    });

    it("writes the day after the picked last day of an all-day value", async () => {
        const { onChange } = renderWidget({ startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true });
        await openPopover();
        expect(shown(`${ID}-end`)).toEqual(["24", "11", "2026"]);
        await type(segmentsOf(`${ID}-end`)[0], "\b\b28");
        expect(lastValue(onChange)).toEqual({ startLocal: "2026-11-24", endLocal: "2026-11-29", allDay: true });
    });

    it("starts at 09:00 for one hour in the display zone when all day is turned off", async () => {
        const { onChange } = renderWidget({ startLocal: "2026-11-24", endLocal: "2026-11-27", allDay: true });
        await openPopover();
        await toggleAllDay();
        expect(lastValue(onChange)).toEqual({ startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", timeZone: DISPLAY_ZONE });
    });

    it("keeps the wall time when another zone is chosen", async () => {
        const { onChange } = renderWidget(TIMED);
        await openPopover();
        // The zone is the display zone, so only a button shows it.
        expect(screen.queryByRole("combobox", { name: "Time zone" })).toBeNull();
        await act(async () => { screen.getByRole("button", { name: `Time zone: ${DISPLAY_ZONE}` }).click(); });
        const zone = screen.getByRole("combobox", { name: "Time zone" });
        await act(async () => { zone.focus(); fireEvent.keyDown(zone, { key: "ArrowDown" }); });
        await act(async () => { fireEvent.change(zone, { target: { value: "Asia/Tok" } }); });
        await act(async () => { screen.getByRole("option", { name: "Asia/Tokyo" }).click(); });
        expect(lastValue(onChange)).toEqual({ ...TIMED, timeZone: "Asia/Tokyo" });
    });

    it("shows the zone chooser at once when the zone differs from the display zone", async () => {
        renderWidget({ ...TIMED, timeZone: "Asia/Tokyo" });
        await openPopover();
        expect((screen.getByRole("combobox", { name: "Time zone" }) as HTMLInputElement).value).toBe("Asia/Tokyo");
    });

    it("shows an end before the start as the translated error of herp-times", async () => {
        const { onChange } = renderWidget(TIMED);
        await openPopover();
        await type(segmentsOf(`${ID}-end`)[3], "\b\b08");
        expect(lastValue(onChange)).toEqual({ ...TIMED, endLocal: "2026-11-24T08:30" });
        // Once below the range field and once below the end picker.
        expect(screen.getAllByText("The end must be after the start")).toHaveLength(2);
        expect(rangeInput().getAttribute("aria-invalid")).toBe("true");
    });

    it("shows the error of the form when the value itself is fine", () => {
        renderWidget(TIMED, { error: "Required" });
        expect(screen.getByText("Required")).toBeTruthy();
    });

    it("rounds a typed minute to the minute step of the widget", async () => {
        const { onChange } = renderWidget(TIMED, { configuration: { minuteStep: 15 } });
        await openPopover();
        await type(segmentsOf(`${ID}-end`)[4], "\b\b17");
        expect(lastValue(onChange)).toEqual({ ...TIMED, endLocal: "2026-11-24T10:15" });
    });

    it("rounds a typed start minute to the minute step and keeps the duration", async () => {
        const { onChange } = renderWidget(TIMED, { configuration: { minuteStep: 15 } });
        await openPopover();
        await type(segmentsOf(`${ID}-start`)[4], "\b\b17");
        expect(lastValue(onChange)).toEqual({ ...TIMED, startLocal: "2026-11-24T09:15", endLocal: "2026-11-24T10:45" });
    });

    it("has no seconds field without withSeconds and drops the stored seconds on a change", async () => {
        const { onChange } = renderWidget({ ...TIMED, endLocal: "2026-11-24T10:30:20" });
        await openPopover();
        expect(document.getElementById(`${ID}-endSeconds`)).toBeNull();
        await type(segmentsOf(`${ID}-end`)[3], "\b\b11");
        expect(lastValue(onChange)).toEqual({ ...TIMED, endLocal: "2026-11-24T11:30" });
    });

    it("edits the seconds with withSeconds and keeps them on a picker change", async () => {
        const { onChange } = renderWidget({ ...TIMED, startLocal: "2026-11-24T09:00:10" }, { configuration: { withSeconds: true } });
        await openPopover();
        const seconds = document.getElementById(`${ID}-startSeconds`) as HTMLInputElement;
        expect(seconds.value).toBe("10");
        await act(async () => { fireEvent.change(seconds, { target: { value: "40" } }); });
        // Moving the start by 30 seconds moves the end too.
        expect(lastValue(onChange)).toEqual({ startLocal: "2026-11-24T09:00:40", endLocal: "2026-11-24T10:30:30", timeZone: DISPLAY_ZONE });
        await type(segmentsOf(`${ID}-start`)[3], "\b\b08");
        expect((lastValue(onChange) as IDateRangeValue).startLocal).toBe("2026-11-24T08:00:40");
    });

    it("drops the seconds of the moved end without withSeconds", async () => {
        const { onChange } = renderWidget({ ...TIMED, startLocal: "2026-11-24T09:00:10" });
        await openPopover();
        await type(segmentsOf(`${ID}-start`)[4], "\b\b15");
        // The picker cannot show seconds, so 10:44:50 would stay hidden in the end.
        expect(lastValue(onChange)).toEqual({ startLocal: "2026-11-24T09:15", endLocal: "2026-11-24T10:44", timeZone: DISPLAY_ZONE });
    });

    it("edits only the end with the end seconds", async () => {
        const { onChange } = renderWidget(TIMED, { configuration: { withSeconds: true } });
        await openPopover();
        const seconds = document.getElementById(`${ID}-endSeconds`) as HTMLInputElement;
        await act(async () => { fireEvent.change(seconds, { target: { value: "15" } }); });
        expect(lastValue(onChange)).toEqual({ ...TIMED, endLocal: "2026-11-24T10:30:15" });
    });

    it("has no seconds fields for an all-day value even with withSeconds", async () => {
        renderWidget({ startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true }, { configuration: { withSeconds: true } });
        await openPopover();
        expect(document.getElementById(`${ID}-allDay`)).not.toBeNull();
        expect(document.getElementById(`${ID}-startSeconds`)).toBeNull();
        expect(document.getElementById(`${ID}-endSeconds`)).toBeNull();
    });

    it("writes nothing for seconds above 59", async () => {
        const { onChange } = renderWidget(TIMED, { configuration: { withSeconds: true } });
        await openPopover();
        // The end seconds, because a broken start would also stop in herp-times before a write.
        const seconds = document.getElementById(`${ID}-endSeconds`) as HTMLInputElement;
        await act(async () => { fireEvent.change(seconds, { target: { value: "75" } }); });
        await act(async () => { fireEvent.change(seconds, { target: { value: "60" } }); });
        expect(onChange).not.toHaveBeenCalled();
    });

    it("keeps all day chosen before there is a value for the first value", async () => {
        const { onChange } = renderWidget(null);
        await openPopover();
        await toggleAllDay();
        expect(onChange).not.toHaveBeenCalled();
        const start = `${ID}-start`;
        expect(segmentsOf(start)).toHaveLength(3);
        await type(segmentsOf(start)[0], "07");
        await type(segmentsOf(start)[1], "03");
        await type(segmentsOf(start)[2], "2027");
        expect(lastValue(onChange)).toEqual({ startLocal: "2027-03-07", endLocal: "2027-03-08", allDay: true });
    });

    it("keeps the zone chosen before there is a value for the first value", async () => {
        const { onChange } = renderWidget(null);
        await openPopover();
        await act(async () => { screen.getByRole("button", { name: `Time zone: ${DISPLAY_ZONE}` }).click(); });
        const zone = screen.getByRole("combobox", { name: "Time zone" });
        await act(async () => { zone.focus(); fireEvent.keyDown(zone, { key: "ArrowDown" }); });
        await act(async () => { fireEvent.change(zone, { target: { value: "Asia/Tok" } }); });
        await act(async () => { screen.getByRole("option", { name: "Asia/Tokyo" }).click(); });
        expect(onChange).not.toHaveBeenCalled();
        const start = `${ID}-start`;
        await type(segmentsOf(start)[0], "07");
        await type(segmentsOf(start)[1], "03");
        await type(segmentsOf(start)[2], "2027");
        await type(segmentsOf(start)[3], "14");
        await type(segmentsOf(start)[4], "05");
        expect(lastValue(onChange)).toEqual({ startLocal: "2027-03-07T14:05", endLocal: "2027-03-07T15:05", timeZone: "Asia/Tokyo" });
    });

    it("has a disabled end picker while there is no value", async () => {
        renderWidget(null);
        await openPopover();
        const end = segmentsOf(`${ID}-end`);
        expect(end.length).toBeGreaterThan(0);
        expect(end.every((segment) => segment.getAttribute("aria-disabled") === "true")).toBe(true);
        expect(segmentsOf(`${ID}-start`).some((segment) => segment.getAttribute("aria-disabled") === "true")).toBe(false);
    });

    // Uncontrolled, so the half-cleared picker values do not come back and the picker reaches null.
    it("clears the value when the start picker is emptied", async () => {
        const { onChange } = renderWidget(TIMED, { uncontrolled: true });
        await openPopover();
        for (const index of [4, 3, 2, 1, 0]) {
            await type(segmentsOf(`${ID}-start`)[index], "\b\b\b\b");
        }
        expect(lastValue(onChange)).toBeNull();
    });

    it("starts the default length again in the stored zone when the end picker is emptied", async () => {
        const { onChange } = renderWidget({ ...TIMED, endLocal: "2026-11-24T11:45", timeZone: "Asia/Tokyo" }, { uncontrolled: true });
        await openPopover();
        for (const index of [4, 3, 2, 1, 0]) {
            await type(segmentsOf(`${ID}-end`)[index], "\b\b\b\b");
        }
        expect(lastValue(onChange)).toEqual({ startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", timeZone: "Asia/Tokyo" });
    });

    it("marks the zone chooser invalid when the zone is not valid", async () => {
        renderWidget({ ...TIMED, timeZone: "Not/AZone" });
        await openPopover();
        expect(screen.getByRole("combobox", { name: "Time zone" }).getAttribute("aria-invalid")).toBe("true");
    });

    it("folds the zone chooser back to a button when the popover closes", async () => {
        renderWidget(TIMED);
        await openPopover();
        await act(async () => { screen.getByRole("button", { name: `Time zone: ${DISPLAY_ZONE}` }).click(); });
        expect(screen.queryByRole("combobox", { name: "Time zone" })).not.toBeNull();
        await act(async () => { screen.getByRole("button", { name: "Close" }).click(); });
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
        await openPopover();
        expect(screen.queryByRole("combobox", { name: "Time zone" })).toBeNull();
        expect(screen.getByRole("button", { name: `Time zone: ${DISPLAY_ZONE}` })).toBeTruthy();
    });

    it("stays open when a day is picked in the calendar of a picker", async () => {
        const { onChange } = renderWidget(TIMED);
        await openPopover();
        const picker = document.getElementById(`${ID}-start`);
        const calendarButton = picker?.closest("[data-rac]")?.querySelector<HTMLElement>("button")
            ?? picker?.parentElement?.querySelector<HTMLElement>("button");
        if (!calendarButton) throw new Error("no calendar button");
        await act(async () => {
            fireEvent.pointerDown(calendarButton);
            fireEvent.pointerUp(calendarButton);
            calendarButton.click();
        });
        const day = Array.from(document.querySelectorAll<HTMLElement>("[role=gridcell] > *")).find((cell) => cell.textContent === "26" && !cell.hasAttribute("data-outside-month"));
        if (!day) throw new Error("no calendar day");
        await act(async () => { day.click(); });
        // The popover decides on a close request one tick later.
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
        expect(lastValue(onChange)).toEqual({ startLocal: "2026-11-26T09:00", endLocal: "2026-11-26T10:30", timeZone: DISPLAY_ZONE });
        expect(screen.queryByRole("switch", { name: "All day" })).not.toBeNull();
    });

    it("clears the whole value of an optional field", async () => {
        const { onChange } = renderWidget(TIMED);
        await openPopover();
        await act(async () => { screen.getByRole("button", { name: "Clear" }).click(); });
        expect(lastValue(onChange)).toBeNull();
    });

    it("has no Clear button for a required field", async () => {
        const field = { ...FIELD, optional: false } as unknown as IFieldDateRange;
        renderWidget(TIMED, { field });
        await openPopover();
        expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    });

    it("hands the last written value to onBlur when the popover closes", async () => {
        const { onBlur } = renderWidget(TIMED);
        await openPopover();
        await toggleAllDay();
        await act(async () => {
            document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        });
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
        expect(document.getElementById(`${ID}-allDay`)).toBeNull();
        expect(onBlur.mock.calls.at(-1)?.[0]).toEqual({ startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true });
    });

    it("cannot open the popover when the field is read only", () => {
        const field = { ...FIELD, options: { disabled: true } } as unknown as IFieldDateRange;
        renderWidget(TIMED, { field });
        expect(screen.getByRole("button", { name: "Edit date range" }).hasAttribute("disabled")).toBe(true);
    });

    it("does not open the popover from the range text when the field is read only", async () => {
        const field = { ...FIELD, options: { disabled: true } } as unknown as IFieldDateRange;
        const { onFocus } = renderWidget(TIMED, { field });
        await act(async () => { rangeInput().click(); });
        expect(document.getElementById(`${ID}-allDay`)).toBeNull();
        expect(onFocus).not.toHaveBeenCalled();
    });

    it("hands the written value to onBlur before the form gives it back", async () => {
        const { onBlur } = renderWidget(TIMED, { uncontrolled: true });
        await act(async () => { rangeInput().click(); });
        await toggleAllDay();
        await act(async () => { screen.getByRole("button", { name: "Close" }).click(); });
        expect(onBlur.mock.calls.at(-1)?.[0]).toEqual({ startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true });
    });
});

describe("FieldDateRangeDefault registry", () => {
    it("is the default input of a dateRange field and the widget of its widget type hid", async () => {
        const { default: widgets, getInputWidgetById } = await import("../index");
        expect(widgets.FieldDateRangeDefault).toBe(FieldDateRangeDefault);
        expect(getInputWidgetById("FieldWidgetType.6b05efe76403450778306cc4")).toBe(FieldDateRangeDefault);
    }, 60_000);
});
