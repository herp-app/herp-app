import type { IFieldDate, IFieldsInputWidgetProps, IFieldWidget, IFormState, IValues } from "herp-types";
import { useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Specs of the date input. It works in the display zone (here Europe/Berlin), never in the
 * zone of the browser. So run it also under other process zones, for example
 * TZ=America/Los_Angeles and TZ=Pacific/Auckland. A picked day keeps the stored time of day in the
 * display zone. A new value, and every value in a search form, starts at 00:00 in the display zone.
 * The field's prefix and suffix show beside the picker, as in the other inputs. With the widget
 * option withTime the input also shows the time of day in the display zone and writes the picked
 * local time in that zone. A search form stays day only. A read only field has no segment that can
 * be edited.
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

const { default: FieldDateDefault } = await import("./FieldDateDefault");
const { displayTimeZoneAtom } = await import("../../../../utils/displayTimeZone");

type Props = IFieldsInputWidgetProps<Date, IFieldDate, IFieldWidget<IValues>>;

const DISPLAY_ZONE = "Europe/Berlin";

const FIELD = {
    _hid: "Field__date.6afe9fd3284639ff10f01877", type: "field", fieldType: "date", bundle: "b",
    name: "due", label: "Due", optional: true,
} as unknown as IFieldDate;

interface RenderOptions {
    mode?: "edit" | "create" | "search";
    field?: IFieldDate;
    zone?: string;
    /** The configuration of the field widget, for example { withTime: true }. */
    configuration?: Record<string, unknown>;
    /** Gives every change back as the new value, like a form does. */
    controlled?: boolean;
}

/** The widget with its value in state, so a change comes back as the new value like in a form. */
function Controlled(props: Props) {
    const [value, setValue] = useState<Date | null>(props.value);
    return <FieldDateDefault {...props} value={value} onChange={(next, path) => {
        setValue(next instanceof Date ? next : null);
        props.onChange(next, path);
    }} />;
}

/** Renders the widget with the display zone. The stored value may be a Date or ISO text, like from the api. */
function renderWidget(value: Date | string | null, options: RenderOptions = {}) {
    const store = createStore();
    store.set(displayTimeZoneAtom, options.zone ?? DISPLAY_ZONE);
    const onChange = vi.fn();
    const onBlur = vi.fn();
    const props = {
        field: options.field ?? FIELD, value, path: ["due"], schemaPath: ["due"],
        onChange, onBlur, onFocus: () => undefined,
        widget: { _hid: "FieldWidget.1", configuration: options.configuration ?? {} },
        formConfiguration: { mode: options.mode ?? "edit" } as IFormState["formConfiguration"],
        error: null, errorShow: false,
    } as unknown as Props;
    const Widget = options.controlled ? Controlled : FieldDateDefault;
    const view = render(<Provider store={store}><Widget {...props} /></Provider>);
    // The default input format is dd.MM.yyyy, so the segments are day, month and year.
    const segments = () => Array.from(view.container.querySelectorAll<HTMLElement>("[role=spinbutton]"));
    const shownDay = () => segments().map((segment) => segment.textContent ?? "");
    return { ...view, segments, shownDay, onChange, onBlur, store };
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

/** The moment of the last change, as ISO text. */
function lastChange(onChange: ReturnType<typeof vi.fn>): string {
    const date: unknown = onChange.mock.calls.at(-1)?.[0];
    if (!(date instanceof Date)) throw new Error("no date was handed to the form");
    return date.toISOString();
}

afterEach(() => cleanup());

describe("FieldDateDefault", () => {
    it("starts a new value at 00:00 in the display zone", async () => {
        const { segments, onChange } = renderWidget(null);
        await type(segments()[0], "07");
        await type(document.activeElement as HTMLElement, "03");
        await type(document.activeElement as HTMLElement, "2025");
        expect(lastChange(onChange)).toBe("2025-03-06T23:00:00.000Z");
    });

    it("starts a new value at 00:00 in another display zone", async () => {
        const { segments, onChange } = renderWidget(null, { zone: "America/New_York" });
        await type(segments()[0], "07");
        await type(document.activeElement as HTMLElement, "03");
        await type(document.activeElement as HTMLElement, "2025");
        expect(lastChange(onChange)).toBe("2025-03-07T05:00:00.000Z");
    });

    it("keeps the stored time of day in the display zone when another day is picked", async () => {
        const { segments, onChange } = renderWidget(new Date("2024-03-07T13:30:00Z"));
        await type(segments()[0], "\b\b10");
        expect(lastChange(onChange)).toBe("2024-03-10T13:30:00.000Z");
    });

    it("keeps the seconds and the milliseconds of the stored value", async () => {
        const { segments, onChange } = renderWidget("2024-03-07T13:30:15.250Z");
        await type(segments()[2], "\b\b\b\b2025");
        expect(lastChange(onChange)).toBe("2025-03-07T13:30:15.250Z");
    });

    it("keeps the local time of day across the change to summer time", async () => {
        // 14:30 in Berlin is 13:30Z in winter time and 12:30Z on the day of the change (2026-03-29).
        const { segments, onChange } = renderWidget("2026-03-27T13:30:00Z");
        await type(segments()[0], "\b\b29");
        expect(lastChange(onChange)).toBe("2026-03-29T12:30:00.000Z");
    });

    it("moves a time in the skipped hour forward by the gap", async () => {
        // 02:30 does not exist in Berlin on 2026-03-29, so it becomes 03:30 summer time.
        const { segments, onChange } = renderWidget("2026-03-26T01:30:00Z");
        await type(segments()[0], "\b\b29");
        expect(lastChange(onChange)).toBe("2026-03-29T01:30:00.000Z");
    });

    it("hands nothing to the form when the same day is typed again", async () => {
        const { segments, onChange } = renderWidget("2024-03-07T13:30:00Z");
        await type(segments()[2], "\b\b\b\b2024");
        expect(onChange).not.toHaveBeenCalled();
    });

    it("hands nothing to the form when the same day is typed again in the repeated hour", async () => {
        // 2026-10-25T01:30Z is the second 02:30 in Berlin (winter time). The first 02:30 is 00:30Z.
        const { segments, onChange } = renderWidget("2026-10-25T01:30:00Z");
        await type(segments()[2], "\b\b\b\b2026");
        expect(onChange).not.toHaveBeenCalled();
    });

    it("keeps the stored time of day in a create form, for example for a default value", async () => {
        const { segments, onChange } = renderWidget("2024-03-07T13:30:00Z", { mode: "create" });
        await type(segments()[0], "\b\b10");
        expect(lastChange(onChange)).toBe("2024-03-10T13:30:00.000Z");
    });

    it("hands null to the form when the day is cleared", async () => {
        const { segments, onChange } = renderWidget("2024-03-07T13:30:00Z");
        await type(segments()[0], "\b\b");
        await type(segments()[1], "\b\b");
        await type(segments()[2], "\b\b\b\b");
        expect(onChange).toHaveBeenCalled();
        expect(onChange.mock.calls.at(-1)?.[0]).toBeNull();
    });

    it("starts at 00:00 in the display zone in a search form", async () => {
        const { segments, onChange } = renderWidget(new Date("2024-03-07T13:30:00Z"), { mode: "search" });
        await type(segments()[2], "\b\b\b\b2025");
        expect(lastChange(onChange)).toBe("2025-03-06T23:00:00.000Z");
    });

    it("starts at 00:00 in a search form also when the same day is typed again", async () => {
        const { segments, onChange } = renderWidget("2024-03-07T13:30:00Z", { mode: "search" });
        await type(segments()[2], "\b\b\b\b2024");
        expect(lastChange(onChange)).toBe("2024-03-06T23:00:00.000Z");
    });

    it.each([
        ["2025-03-06T23:00:00Z", ["07", "03", "2025"]],
        ["2025-03-07T22:30:00Z", ["07", "03", "2025"]],
        ["2025-03-07T23:00:00Z", ["08", "03", "2025"]],
    ])("shows the stored moment %s on its day in the display zone", (value, day) => {
        const { shownDay } = renderWidget(value);
        expect(shownDay()).toEqual(day);
    });

    it("shows nothing for a stored value that is not a valid moment", () => {
        const { shownDay } = renderWidget("not a date");
        expect(shownDay().join("")).not.toMatch(/\d/);
    });

    it("shows nothing for a moment outside the years 1 to 9999", () => {
        const { shownDay } = renderWidget("+010000-01-01T00:00:00Z");
        expect(shownDay().join("")).not.toMatch(/\d/);
    });

    it("shows the day again when the display zone changes", () => {
        const { shownDay, store } = renderWidget("2025-03-07T23:30:00Z");
        expect(shownDay()).toEqual(["08", "03", "2025"]);
        act(() => store.set(displayTimeZoneAtom, "America/New_York"));
        expect(shownDay()).toEqual(["07", "03", "2025"]);
    });

    it("has no segment that can be edited when the field is read only", () => {
        const field = { ...FIELD, options: { disabled: true } } as unknown as IFieldDate;
        const { segments } = renderWidget("2026-11-26T07:30:00Z", { field });
        // Locked like every config-locked field (read only, not disabled): no segment takes input.
        expect(segments().map((segment) => segment.getAttribute("aria-readonly"))).toEqual(["true", "true", "true"]);
        expect(segments().some((segment) => segment.getAttribute("contenteditable") === "true")).toBe(false);
    });

    it("shows the prefix and the suffix of the field", () => {
        const field = { ...FIELD, options: { prefix: "from", suffix: "CW" } } as unknown as IFieldDate;
        renderWidget(null, { field });
        expect(screen.getByText("from")).toBeTruthy();
        expect(screen.getByText("CW")).toBeTruthy();
    });
});

describe("FieldDateDefault with time", () => {
    const WITH_TIME = { withTime: true };

    it("shows the stored moment with its time in the display zone", () => {
        // 07:30Z is 08:30 in Berlin in winter time.
        const { shownDay } = renderWidget("2026-11-26T07:30:00Z", { configuration: WITH_TIME });
        expect(shownDay()).toEqual(["26", "11", "2026", "08", "30"]);
    });

    it("shows the time in another display zone", () => {
        const { shownDay } = renderWidget("2026-11-26T07:30:00Z", { configuration: WITH_TIME, zone: "America/New_York" });
        expect(shownDay()).toEqual(["26", "11", "2026", "02", "30"]);
    });

    it("writes an edited time as the moment in the display zone", async () => {
        const { segments, onChange } = renderWidget("2026-11-26T07:30:00Z", { configuration: WITH_TIME, controlled: true });
        await type(segments()[3], "\b\b09");
        await type(segments()[4], "\b\b15");
        expect(lastChange(onChange)).toBe("2026-11-26T08:15:00.000Z");
    });

    it("writes an edited time as the moment in another display zone", async () => {
        // 07:30Z shows as 02:30 in New York. 09:15 there is 14:15Z.
        const { segments, onChange } = renderWidget("2026-11-26T07:30:00Z", { configuration: WITH_TIME, zone: "America/New_York", controlled: true });
        await type(segments()[3], "\b\b09");
        await type(segments()[4], "\b\b15");
        expect(lastChange(onChange)).toBe("2026-11-26T14:15:00.000Z");
    });

    it("writes a new value with its typed time", async () => {
        const { segments, onChange } = renderWidget(null, { configuration: WITH_TIME, controlled: true });
        await type(segments()[0], "07");
        await type(segments()[1], "03");
        await type(segments()[2], "2025");
        await type(segments()[3], "14");
        expect(onChange).not.toHaveBeenCalled();
        await type(segments()[4], "05");
        expect(lastChange(onChange)).toBe("2025-03-07T13:05:00.000Z");
    });

    it("keeps the local time when the day moves across the change to summer time", async () => {
        // 14:30 in Berlin is 13:30Z in winter time and 12:30Z on the day of the change (2026-03-29).
        const { segments, onChange } = renderWidget("2026-03-27T13:30:00Z", { configuration: WITH_TIME, controlled: true });
        await type(segments()[0], "\b\b29");
        expect(lastChange(onChange)).toBe("2026-03-29T12:30:00.000Z");
    });

    it("moves a typed time in the skipped hour forward by the gap", async () => {
        // 01:30 in Berlin on 2026-03-29 is 00:30Z. 02:30 does not exist that day, so it becomes 03:30 summer time.
        const { segments, onChange, shownDay } = renderWidget("2026-03-29T00:30:00Z", { configuration: WITH_TIME, controlled: true });
        expect(shownDay()).toEqual(["29", "03", "2026", "01", "30"]);
        await type(segments()[3], "\b\b02");
        expect(lastChange(onChange)).toBe("2026-03-29T01:30:00.000Z");
    });

    it("hands nothing to the form when the same time is typed again in the repeated hour", async () => {
        // 2026-10-25T01:30Z is the second 02:30 in Berlin (winter time). Built again it would be the first one, 00:30Z.
        const { segments, onChange, shownDay } = renderWidget("2026-10-25T01:30:00Z", { configuration: WITH_TIME, controlled: true });
        expect(shownDay()).toEqual(["25", "10", "2026", "02", "30"]);
        await type(segments()[2], "\b\b\b\b2026");
        expect(onChange).not.toHaveBeenCalled();
    });

    it("hands null to the form when every segment is cleared", async () => {
        const { segments, onChange } = renderWidget("2026-11-26T07:30:00Z", { configuration: WITH_TIME, controlled: true });
        await type(segments()[0], "\b\b");
        await type(segments()[1], "\b\b");
        await type(segments()[2], "\b\b\b\b");
        await type(segments()[3], "\b\b");
        await type(segments()[4], "\b\b");
        expect(onChange).toHaveBeenCalled();
        expect(onChange.mock.calls.at(-1)?.[0]).toBeNull();
    });

    it("rounds a typed minute to the minute step of the widget", async () => {
        const { segments, onChange } = renderWidget("2026-11-26T07:30:00Z", { configuration: { withTime: true, minuteStep: 15 }, controlled: true });
        await type(segments()[4], "\b\b17");
        expect(lastChange(onChange)).toBe("2026-11-26T07:15:00.000Z");
    });

    it("hands the last written moment to onBlur", async () => {
        const { segments, onBlur } = renderWidget("2026-11-26T07:30:00Z", { configuration: WITH_TIME });
        await type(segments()[3], "\b\b09");
        await act(async () => { (document.activeElement as HTMLElement | null)?.blur(); });
        const date: unknown = onBlur.mock.calls.at(-1)?.[0];
        expect(date instanceof Date ? date.toISOString() : date).toBe("2026-11-26T08:30:00.000Z");
    });

    it("shows the time also when the field is read only, and no segment can be edited", () => {
        const field = { ...FIELD, options: { disabled: true } } as unknown as IFieldDate;
        const { shownDay, segments } = renderWidget("2026-11-26T07:30:00Z", { configuration: WITH_TIME, field });
        expect(shownDay()).toEqual(["26", "11", "2026", "08", "30"]);
        expect(segments().map((segment) => segment.getAttribute("aria-readonly"))).toEqual(["true", "true", "true", "true", "true"]);
        expect(segments().some((segment) => segment.getAttribute("contenteditable") === "true")).toBe(false);
    });

    it("stays day only in a search form and starts at 00:00 in the display zone", async () => {
        const { segments, shownDay, onChange } = renderWidget("2026-11-26T07:30:00Z", { configuration: WITH_TIME, mode: "search" });
        expect(shownDay()).toEqual(["26", "11", "2026"]);
        await type(segments()[2], "\b\b\b\b2025");
        expect(lastChange(onChange)).toBe("2025-11-25T23:00:00.000Z");
    });

    it("stays day only with the option off", async () => {
        const { segments, shownDay, onChange } = renderWidget("2026-11-26T07:30:00Z", { configuration: { withTime: false, minuteStep: 15 } });
        expect(shownDay()).toEqual(["26", "11", "2026"]);
        await type(segments()[0], "\b\b27");
        expect(lastChange(onChange)).toBe("2026-11-27T07:30:00.000Z");
    });
});
