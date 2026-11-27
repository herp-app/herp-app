import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";
import type { IValues, IView } from "herp-types";
import { QueryClientProvider } from "@tanstack/react-query";
import Axios, { AxiosError } from "axios";
import { Query } from "mingo";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "../../../../../../test/util/test-utils";
import { queryClient } from "../../../../../utils/queryClient";
import { DataContextProvider } from "../../../../../app/dataContext/DataContext";
import useDataContextResolver from "../../../../../app/dataContext/useDataContextResolver";
import { CalendarSidebar } from "./CalendarSidebar";

/**
 * @file Tests of the calendar editor of the view designer with the real form and the normal
 * reference widget. The answers of the api are faked with an axios adapter, the field lists are
 * filtered with mingo like the api does. It checks that the stored values show without a change,
 * that the pickers offer only the right fields of the view entity, that a change goes up as the new
 * calendar with the item actions and the settings kept, that a switch of the time block sends only
 * the new kind, and that the form values stay in the editor's own context.
 */

vi.mock("../../../../../components/translation/Translation", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../../../components/translation/Translation")>()),
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const BUNDLE = "Bundle.6b083b9e9adae96469939c27";
const ENTITY_HID = "Entity.6b083b9c0221c1d931f5c74e";
const DISPLAY_HID = "Display.6b083b9d698fd33e2ccc88e1";
const OTHER_DISPLAY_HID = "Display.6b083b9e8458650159bb61ae";
const ACTION_HID = "Menu.6b083b9dd85a44a203226788";

function fieldOf(hid: string, name: string, label: string, fieldType: string) {
    return { _hid: hid, type: "field", bundle: BUNDLE, name, label, fieldType, optional: true };
}

const WHEN = fieldOf("Field__dateRange.6b083b9c0dd843e5a53b49a6", "when", "When", "dateRange");
const START = fieldOf("Field__date.6b083b9c88d3ce1b6f10cc26", "start", "Start", "date");
const DUE = fieldOf("Field__dateOnly.6b083b9c157c85451dde64df", "due", "Due", "dateOnly");
const ALL_DAY = fieldOf("Field__boolean.6b083b9c4bf72ad2aef14df1", "allDay", "All day", "boolean");
const STATUS = fieldOf("Field__enumeration.6b083b9d68b67bf5fbcc428f", "status", "Status", "enumeration");
const TITLE = fieldOf("Field__string.6b083d5422e5c6fcc8f74e9e", "title", "Title", "string");
/** A field of another entity: no picker of this view may offer it. */
const OTHER_WHEN = fieldOf("Field__dateRange.6b083b9ee6bc6740ef1ed51f", "slot", "Slot", "dateRange");
const ALL_FIELDS = [WHEN, START, DUE, ALL_DAY, STATUS, TITLE, OTHER_WHEN];

const ENTITY = {
    _hid: ENTITY_HID, type: "entity", bundle: BUNDLE, name: "appointment", label: "Appointment",
    fields: { when: WHEN, start: START, due: DUE, allDay: ALL_DAY, status: STATUS, title: TITLE },
};
const ENTITIES: Record<string, unknown> = { [ENTITY_HID]: ENTITY };

/** The displays as the api stores them: the entity is a hid. */
const DISPLAYS = [
    { _hid: DISPLAY_HID, type: "display", bundle: BUNDLE, name: "appointmentEntry", label: "Appointment entry", entity: ENTITY_HID },
    { _hid: OTHER_DISPLAY_HID, type: "display", bundle: BUNDLE, name: "slotCard", label: "Slot card", entity: "Entity.6b083b9e96ea7d8ab124d3c2" },
];

/** One display as the api sends it by its hid: the entity is loaded. */
function loadedDisplay(hid: string) {
    const display = DISPLAYS.find((item) => item._hid === hid);
    return display ? { ...display, entity: ENTITIES[display.entity] ?? display.entity } : undefined;
}

const CALENDAR = {
    time: { range: { field: WHEN._hid } },
    display: DISPLAY_HID,
    itemActions: [ACTION_HID],
    dayStartHour: 6,
    settings: { disableFilter: true },
};

function viewOf(calendar: Record<string, unknown> | null): IView {
    return {
        _hid: "View.6b083d53ef62e7fef1e1a1e4",
        type: "view",
        bundle: BUNDLE,
        name: "appointments",
        label: "Appointments",
        entity: ENTITY,
        // The hid of the view type block must stay when the calendar changes.
        viewType: calendar ? { _hid: "", calendar } : {},
    } as unknown as IView;
}

/** The text input of the field at a form path. */
function inputAt(path: string): HTMLInputElement {
    const input = document.querySelector<HTMLInputElement>(`[data-field-path='${path}'] input:not([aria-hidden])`);
    if (!input) throw new Error(`No input at ${path}`);
    return input;
}

/** Opens the picker at a form path and gives the texts of its options once they are there. */
async function optionsAt(path: string, waitFor: string): Promise<string[]> {
    fireEvent.keyDown(inputAt(path), { key: "ArrowDown" });
    const listbox = await screen.findByRole("listbox");
    await within(listbox).findByText(waitFor);
    // The picked option carries a check icon. Its ligature text is no part of the label.
    return within(listbox).getAllByRole("option").map((option) => Array.from(option.childNodes)
        .filter((node) => !(node instanceof Element && node.getAttribute("aria-hidden") === "true"))
        .map((node) => node.textContent ?? "")
        .join(""));
}

/** Picks the kind of the block at a form path in its select. */
async function pickBlock(path: string, label: string): Promise<void> {
    const select = document.querySelector<HTMLElement>(`[data-field-path='${path}'] [role='combobox']`);
    if (!select) throw new Error(`No block select at ${path}`);
    fireEvent.mouseDown(select);
    const listbox = await screen.findByRole("listbox");
    fireEvent.click(within(listbox).getByText(label));
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
}

describe("CalendarSidebar", () => {
    const originalAdapter = Axios.defaults.adapter;

    beforeEach(() => {
        const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
            const url = decodeURIComponent(String(config.url).replace(/^.*?(\/(entities|fields|displays|forms|menus|bundles)\b)/, "$1"));
            const ok = (data: unknown) => ({ data, status: 200, statusText: "OK", headers: {}, config });
            const [path, query = ""] = url.split("?");
            const filterParam = /(?:^|&)filter=(.*?)(&|$)/.exec(query)?.[1];
            const filter: { fields?: Record<string, unknown> } = filterParam ? JSON.parse(filterParam) : {};
            const byId = /^\/(entities|displays|fields)\/(.+)$/.exec(path);
            if (byId?.[1] === "entities" && ENTITIES[byId[2]]) return ok(ENTITIES[byId[2]]);
            const fieldById = byId?.[1] === "fields" ? ALL_FIELDS.find((item) => item._hid === byId[2]) : undefined;
            if (fieldById) return ok(fieldById);
            if (byId?.[1] === "displays" && loadedDisplay(byId[2])) return ok(loadedDisplay(byId[2]));
            const listed: Record<string, unknown[]> = { "/fields": ALL_FIELDS, "/displays": DISPLAYS, "/forms": [], "/menus": [], "/entities": Object.values(ENTITIES), "/bundles": [] };
            if (listed[path]) {
                const matching = new Query(filter.fields ?? {}).find(listed[path] as Array<Record<string, unknown>>).all();
                return ok({ data: matching, length: matching.length });
            }
            throw new AxiosError("Not found", AxiosError.ERR_BAD_REQUEST, config, undefined, {
                status: 404, statusText: "Not found", data: {}, headers: {}, config,
            });
        };
        Axios.defaults.adapter = adapter;
    });

    afterEach(async () => {
        cleanup();
        await queryClient.cancelQueries();
        queryClient.clear();
        Axios.defaults.adapter = originalAdapter;
    });

    function renderSidebar(calendar: Record<string, unknown> | null = CALENDAR) {
        const onViewTypeChange = vi.fn();
        render(<QueryClientProvider client={queryClient}>
            <CalendarSidebar view={viewOf(calendar)} onViewTypeChange={onViewTypeChange} />
        </QueryClientProvider>);
        return { onViewTypeChange };
    }

    it("keeps its form values in its own data context, so the preview next to it does not see them", async () => {
        const seen: unknown[] = [];
        function OuterProbe() {
            const { resolved } = useDataContextResolver({ _hid: "", entity: "{{context(formValues:/entity;defaultValue:none)}}" } as unknown as IValues);
            seen.push((resolved as Record<string, unknown> | undefined)?.entity);
            return null;
        }
        render(<QueryClientProvider client={queryClient}>
            <DataContextProvider contextName="designer">
                <CalendarSidebar view={viewOf(CALENDAR)} onViewTypeChange={vi.fn()} />
                <OuterProbe />
            </DataContextProvider>
        </QueryClientProvider>);

        await waitFor(() => expect(inputAt("dayStartHour").value).toBe("6"));
        expect(seen.length).toBeGreaterThan(0);
        expect(seen.filter((entity) => entity === ENTITY_HID)).toEqual([]);
    });

    it("shows nothing for a view without a calendar", () => {
        renderSidebar(null);

        expect(document.querySelector("[data-field-path]")).toBeNull();
    });

    it("shows the stored values, a saved range field and a saved display, and sends no change", async () => {
        const { onViewTypeChange } = renderSidebar();

        await waitFor(() => expect(inputAt("dayStartHour").value).toBe("6"));
        await waitFor(() => expect(inputAt("time.range.field").value).toBe("When"));
        await waitFor(() => expect(inputAt("display").value).toBe("Appointment entry"));
        // The widget would clear a value that fails its filter after 100 ms.
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(inputAt("display").value).toBe("Appointment entry");
        expect(onViewTypeChange).not.toHaveBeenCalled();
    });

    it("sends a changed hour up as the new calendar and keeps the item actions, the settings and the rest of the view type", async () => {
        const { onViewTypeChange } = renderSidebar();
        await waitFor(() => expect(inputAt("dayStartHour").value).toBe("6"));

        fireEvent.change(inputAt("dayStartHour"), { target: { value: "8" } });

        await waitFor(() => expect(onViewTypeChange).toHaveBeenCalled());
        expect(onViewTypeChange).toHaveBeenLastCalledWith({ _hid: "", calendar: { ...CALENDAR, dayStartHour: 8 } });
    });

    it("sends nothing when the values come back to the stored ones", async () => {
        const { onViewTypeChange } = renderSidebar();
        await waitFor(() => expect(inputAt("dayStartHour").value).toBe("6"));

        fireEvent.change(inputAt("dayStartHour"), { target: { value: "8" } });
        await waitFor(() => expect(onViewTypeChange).toHaveBeenCalledTimes(1));
        fireEvent.change(inputAt("dayStartHour"), { target: { value: "6" } });
        await new Promise((resolve) => setTimeout(resolve, 100));

        expect(onViewTypeChange).toHaveBeenCalledTimes(1);
    });

    it("edits the title as a text with pills, the other texts without", async () => {
        renderSidebar({ ...CALENDAR, title: "{{context(referencedContent:/title)}}" });
        await waitFor(() => expect(inputAt("dayStartHour").value).toBe("6"));

        const title = document.querySelector<HTMLElement>("[data-field-path='title']");
        await waitFor(() => expect(title?.querySelector("[contenteditable]")).not.toBeNull());
        expect(title?.innerHTML).toContain("FieldStringDefault (DataInput)");
        expect(document.querySelector("[data-field-path='dayStartHour'] [contenteditable]")).toBeNull();
    });

    it("offers only the date range fields of the view entity for the time", async () => {
        renderSidebar({ ...CALENDAR, time: { range: {} } });

        expect(await optionsAt("time.range.field", "When")).toEqual(["When"]);
    });

    it("offers only the displays of the view entity", async () => {
        renderSidebar({ ...CALENDAR, display: undefined });

        expect(await optionsAt("display", "Appointment entry")).toEqual(["Appointment entry"]);
    });

    it("sends only the single fields when the time switches from the range", async () => {
        const { onViewTypeChange } = renderSidebar();
        await waitFor(() => expect(inputAt("time.range.field").value).toBe("When"));

        await pickBlock("time", "Single fields");
        expect(await optionsAt("time.fields.start", "Start")).toEqual(["Start", "Due"]);
        fireEvent.click(within(screen.getByRole("listbox")).getByText("Start"));

        await waitFor(() => expect(onViewTypeChange).toHaveBeenLastCalledWith({
            _hid: "",
            calendar: { ...CALENDAR, time: { fields: { start: START._hid, end: null, defaultDuration: null, allDay: null } } },
        }));
    });
});
