import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IEntity, IField, IForm, IMenu, IValues, IView, IViewCalendar } from "herp-types";
import type { Atom, WritableAtom } from "jotai";
import type { ReactNode } from "react";
import type { FakeSocketListener } from "../../../../test/util/contentPathServer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import axios from "axios";
import { Provider, createStore, useAtomValue } from "jotai";
import { BUNDLE_LIST, ORDERMANAGEMENT_HID, refused, servePaths } from "../../../../test/util/contentPathServer";

/**
 * @file Tests the calendar view (stage F1: week, work week and day, read only) inside the real view
 * provider, with a fake server that answers by path. Guards: a calendar without its time shows a
 * hint, and nothing draws before the display zone is known. Layout: one column per day of the week
 * from the first day of the week, today marked, an entry at its local time in the display zone (a
 * Tokyo entry moves), all-day entries in the band, an entry over midnight in two parts, two entries
 * at the same time side by side, background entries behind the others. The text of an entry is its
 * title template or its label (a chained pill loads its reference with the records, also for the
 * background), its tooltip the time, its colour the one of its status. The mode
 * switch and the navigation change the days and are remembered. A click opens the record rail. A
 * 403 shows a quiet hint. The month shows six rows with bars and lines and "+N" for a full day,
 * the agenda lists the days with entries, and a narrow calendar opens in the agenda. A read-only
 * calendar (the preview of the view designer, decision 23) has no drag, no resize and no create, its
 * entries still open in the rail. "Today" is fixed with a fake clock (also run under LA and Auckland).
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());
const navigate = vi.hoisted(() => ({ go: vi.fn(), openInNewTab: vi.fn(), goToContent: vi.fn() }));
const translate = vi.hoisted(() => (text: string, values?: Record<string, unknown>): string =>
    Object.entries(values ?? {}).reduce((result, [key, value]) => result.replace(key, String(value)), text));

vi.mock("../../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});
vi.mock("../../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: translate,
    useT: () => translate,
    getTranslations: () => ({}),
    reportMissingTranslationKey: () => undefined,
}));
vi.mock("../../../app/tabs/useTabNavigate", () => ({ default: () => navigate }));
// The display zone comes from an atom the spec sets. Undefined means "not known yet".
vi.mock("../../../utils/displayTimeZone", async () => {
    const { atom, useAtomValue } = await import("jotai");
    const zoneTestAtom = atom<string | undefined>("Europe/Berlin");
    return {
        zoneTestAtom,
        useKnownDisplayTimeZone: () => useAtomValue(zoneTestAtom),
        useDisplayTimeZone: () => "Europe/Berlin",
        useTenantTimeZone: () => "Europe/Berlin",
    };
});
vi.mock("../../displays/Display", () => ({
    default: ({ values }: { values?: IValues }) => <span data-testid="display">{String(values?.title ?? "")}</span>,
}));
vi.mock("../kanban/ViewKanbanItemActions", () => ({ default: () => null }));
vi.mock("../viewFilter/ViewFilter", () => ({
    default: ({ filterAddons }: { filterAddons?: ReactNode }) => <div data-testid="filter-bar">{filterAddons}</div>,
}));
vi.mock("../../bulkOperations/ViewBulkActions", () => ({ default: () => null }));
vi.mock("../recordRail/RecordRail", () => ({
    default: ({ form, contentId, readOnly }: { form: IForm; contentId: string; readOnly?: boolean }) => <div data-testid="rail" data-form={form._hid} data-content-id={contentId} data-read-only={String(!!readOnly)} />,
}));
// The create rail shows the values it got and offers its two ends: a save and a close.
vi.mock("../recordRail/RecordRailCreate", async (importOriginal) => {
    const original = await importOriginal<typeof import("../recordRail/RecordRailCreate")>();
    return {
        ...original,
        default: ({ prefill, onCreated, onCancel }: { prefill: IValues; onCreated: (hid: string) => void; onCancel: () => void }) => <div data-testid="create-rail" data-prefill={JSON.stringify(prefill)}>
            <button type="button" onClick={() => onCreated("Content__ordermanagement__appointment.6b069f5747c374cfa3a00099")}>save new</button>
            <button type="button" onClick={onCancel}>cancel new</button>
        </div>,
    };
});
vi.mock("../recordRail/RecordRailStrip", () => ({
    default: ({ form }: { form: IForm }) => <div data-testid="strip" data-form={form._hid} />,
}));
vi.mock("herp-ui", async (importOriginal) => {
    const original = await importOriginal<typeof import("herp-ui")>();
    return {
        ...original,
        DatePicker: ({ onValueChange }: { onValueChange?: (value: string | null) => void }) =>
            <input data-testid="jump" onChange={(event) => onValueChange?.(event.target.value || null)} />,
    };
});

const zoneModule = await import("../../../utils/displayTimeZone") as unknown as { zoneTestAtom: WritableAtom<string | undefined, [string | undefined], void> & Atom<string | undefined> };
const { zoneTestAtom } = zoneModule;
const { DataContextProvider } = await import("../../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../../systemLogMessages/SystemLogMessagesContext");
const { ViewProvider, viewDataAtom, viewSelectedAtom } = await import("../ViewContext");
const { default: ViewCalendar } = await import("./ViewCalendar");

// ---------- configuration ----------

const PATH = "/content/ordermanagement/appointment";
const hid = (n: number): string => `Content__ordermanagement__appointment.6b069f5747c374cfa3a${n.toString(16).padStart(5, "0")}`;
const field = (fieldHid: string, name: string, fieldType: string, extra: Record<string, unknown> = {}): IField => ({ _hid: fieldHid, name, fieldType, optional: true, ...extra } as unknown as IField);

const STATUS = field("Field__enumeration.6b069f583489c97443338ad4", "status", "enumeration", {
    items: { planned: { label: "Planned", color: "indigo" }, confirmed: { label: "Confirmed", color: "teal" } },
});
const APPOINTMENT: IEntity = {
    _hid: "Entity.6b069f5800d0836a3c509868", type: "entity", bundle: ORDERMANAGEMENT_HID, name: "appointment", label: "Appointment",
    fields: {
        title: field("Field__string.6b069f56d27f174543671d33", "title", "string"),
        when: field("Field__dateRange.6b069f57a2f4f9393f1b8345", "when", "dateRange"),
        status: STATUS,
        kind: field("Field__enumeration.6b069f57cd635e62eaaf80d8", "kind", "enumeration"),
    },
} as unknown as IEntity;
const EDIT_FORM = { _hid: "Form.6b069f568e05d44ba1f1fc34", type: "form", name: "appointment", entity: APPOINTMENT, layouts: [] } as unknown as IForm;
const SHOW = { _hid: "Menu.6b069f56b754187bf652883c", label: "Show", action: { display: { _hid: "Display.6b069f5693b316e18857f451" } } } as unknown as IMenu;

function calendarOf(more: Record<string, unknown> = {}): IViewCalendar {
    return {
        time: { range: { field: APPOINTMENT.fields.when } },
        color: { field: STATUS },
        editForm: EDIT_FORM,
        itemActions: [SHOW],
        ...more,
    } as unknown as IViewCalendar;
}

function viewOf(calendar: IViewCalendar | Record<string, unknown>): IView {
    return {
        _hid: "View.6b069f559d0616b61f9f3a3d", type: "view", bundle: ORDERMANAGEMENT_HID, name: "agenda", label: "Agenda",
        entity: APPOINTMENT, viewType: { calendar },
    } as unknown as IView;
}

const timed = (n: number, title: string, startLocal: string, endLocal: string, more: Record<string, unknown> = {}): IValues => ({
    _hid: hid(n), _label: title, title, when: { startLocal, endLocal, timeZone: "Europe/Berlin" }, ...more,
});

// The week of Wednesday 2026-11-25 (Monday 23 to Sunday 29).
const RECORDS: IValues[] = [
    timed(1, "Standup", "2026-11-25T09:00", "2026-11-25T09:30", { status: "planned" }),
    timed(2, "Review", "2026-11-25T09:00", "2026-11-25T10:00", { status: "confirmed" }),
    timed(3, "Night job", "2026-11-24T22:00", "2026-11-25T02:00"),
    { _hid: hid(4), _label: "Tokyo call", title: "Tokyo call", when: { startLocal: "2026-11-26T18:00", endLocal: "2026-11-26T19:00", timeZone: "Asia/Tokyo" } },
    { _hid: hid(5), _label: "Holiday", title: "Holiday", when: { startLocal: "2026-11-27", endLocal: "2026-11-28", allDay: true } },
    timed(6, "Early shift", "2026-11-23T06:00", "2026-11-23T14:00", { kind: "shift" }),
];

/** The records of a live server: a PUT changes them, the next load shows the change. */
const db = new Map<string, IValues>();

function save(url: string, patch: Record<string, unknown>): { data: IValues } {
    const key = url.split("/").pop() ?? "";
    const next: IValues = { ...(db.get(key) as IValues), ...patch };
    db.set(key, next);
    return { data: next };
}

/** The PUTs to content. */
const contentPuts = (calls: ReadonlyArray<ReadonlyArray<unknown>>) => calls.filter(([url]) => String(url).includes("/content/"));

interface IServeOptions {
    /** Answer from the live records of `db` (filled with `records`). */
    live?: boolean;
    forbidden?: boolean;
    records?: ReadonlyArray<IValues>;
    /** A day whose chunks answer with more matches than one request returns. */
    crowdedDay?: string;
    /** The documents of the reference "customer". A request with `populate=customer` gets them in place of their hids. */
    customers?: Record<string, IValues>;
}

/** The record with its customer populated, like the api does for `populate=customer`. */
function withCustomer(record: IValues, context: QueryFunctionContext, customers: Record<string, IValues> | undefined): IValues {
    const populates = context.queryKey.map(String).includes("populate=customer");
    const customer = typeof record.customer === "string" ? customers?.[record.customer] : undefined;
    return populates && customer ? { ...record, customer } : record;
}

const partOf = (context: QueryFunctionContext, prefix: string): string | undefined =>
    context.queryKey.map(String).find((part) => part.startsWith(prefix))?.slice(prefix.length);

type Condition = Record<string, { $lt?: string; $gte?: string } | Array<Condition> | undefined> & { $and?: Array<Condition> };

/** The window condition of a chunk: the innermost object with "when.start". */
function windowConditionOf(condition: Condition | undefined): Condition | undefined {
    if (!condition) return undefined;
    if (condition["when.start"]) return condition;
    for (const branch of condition.$and ?? []) {
        const found = windowConditionOf(branch);
        if (found) return found;
    }
    return undefined;
}

/** True when the window condition of a chunk (start before its end, series end after its start) touches the day. */
function touches(context: QueryFunctionContext, day: string): boolean {
    const filter = JSON.parse(partOf(context, "filter=") ?? "null") as { fields?: Condition } | null;
    const window = windowConditionOf(filter?.fields);
    const end = (window?.["when.start"] as { $lt?: string } | undefined)?.$lt;
    const start = (window?.["when.seriesEnd"] as { $gte?: string } | undefined)?.$gte;
    const noon = `${day}T12:00:00.000Z`;
    return !!start && !!end && start <= noon && noon < end;
}

function serve(options: IServeOptions = {}) {
    const records = options.records ?? RECORDS;
    if (options.live) {
        db.clear();
        for (const record of records) db.set(String(record._hid), { ...record });
    }
    return servePaths(async (path, context) => {
        if (path === "/bundles") return BUNDLE_LIST;
        if (path === PATH) {
            if (options.forbidden) throw refused(403, context);
            // the background request carries the background filter on "kind"
            const background = String(partOf(context, "filter=")).includes("\"kind\"");
            const source = options.live ? [...db.values()] : [...records];
            const data = (background ? source.filter((record) => record.kind === "shift") : source)
                .map((record) => withCustomer(record, context, options.customers));
            const crowded = !!options.crowdedDay && touches(context, options.crowdedDay);
            return { data, length: crowded ? 501 : data.length };
        }
        return undefined;
    });
}

// ---------- render ----------

const probe: { selected: string[]; data: string[] } = { selected: [], data: [] };

function Probe() {
    probe.selected = useAtomValue(viewSelectedAtom);
    probe.data = (useAtomValue(viewDataAtom)?.data ?? []).map((record) => String(record._hid));
    return null;
}

function renderCalendar(view: IView, server = serve(), more: { readOnly?: boolean } = {}) {
    const store = createStore();
    const tree = () => <QueryClientProvider client={server.client}>
        <Provider store={store}>
            <SystemLogMessagesProvider>
                <DataContextProvider contextName="root">
                    <ViewProvider configuration={view} requestPath="content/ordermanagement/appointment">
                        <Probe />
                        <ViewCalendar view={view} {...more} />
                    </ViewProvider>
                </DataContextProvider>
            </SystemLogMessagesProvider>
        </Provider>
    </QueryClientProvider>;
    const rendered = render(tree());
    return { server, store, rendered, remount: () => { rendered.unmount(); return render(tree()); } };
}

const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const dayColumns = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>("[data-calendar-day]"));
const dayColumn = (day: string): HTMLElement => {
    const column = document.querySelector<HTMLElement>(`[data-calendar-day="${day}"]`);
    if (!column) throw new Error(`no column ${day}`);
    return column;
};
const entriesIn = (element: HTMLElement): HTMLElement[] => Array.from(element.querySelectorAll<HTMLElement>("[data-calendar-entry]"));
const entryOf = (title: string, within: ParentNode = document): HTMLElement => {
    const found = Array.from(within.querySelectorAll<HTMLElement>("[data-calendar-entry]")).find((entry) => entry.textContent?.includes(title));
    if (!found) throw new Error(`no entry ${title}`);
    return found;
};

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // a Wednesday, 11:00 in Berlin
    vi.setSystemTime(new Date("2026-11-25T10:00:00.000Z"));
    vi.clearAllMocks();
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    localStorage.clear();
});

// ---------- specs ----------

describe("ViewCalendar", () => {
    it("shows a hint and loads nothing without its time", async () => {
        const { server } = renderCalendar(viewOf({ settings: {} }));
        expect(screen.getByText("This calendar is not set up yet. It needs the field of its time.")).toBeTruthy();
        await settle();
        expect(server.requests.filter((request) => request.startsWith(PATH))).toEqual([]);
    });

    it("waits for the display zone before it draws or loads", async () => {
        const { store, server } = (() => {
            const result = renderCalendar(viewOf(calendarOf()));
            return result;
        })();
        act(() => store.set(zoneTestAtom, undefined));
        await settle();
        expect(document.querySelector("[data-calendar-waiting]")).toBeTruthy();
        expect(dayColumns()).toEqual([]);
        expect(server).toBeDefined();
    });

    it("shows the seven days of the week from Monday with today marked", async () => {
        renderCalendar(viewOf(calendarOf()));
        await settle();
        expect(dayColumns().map((column) => column.dataset.calendarDay)).toEqual([
            "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29",
        ]);
        expect(dayColumn("2026-11-25").hasAttribute("data-today")).toBe(true);
        expect(dayColumn("2026-11-24").hasAttribute("data-past")).toBe(true);
    });

    it("puts an entry at its local start in its day column", async () => {
        renderCalendar(viewOf(calendarOf()));
        await settle();
        const standup = entryOf("Standup", dayColumn("2026-11-25"));
        // the grid has no height in jsdom, so an hour is the minimum of 40 px: 09:00 is 360 px
        expect(standup.style.top).toBe("360px");
    });

    it("moves an entry of another zone to the display zone", async () => {
        renderCalendar(viewOf(calendarOf()));
        await settle();
        // 18:00 in Tokyo is 10:00 in Berlin
        expect(entryOf("Tokyo call", dayColumn("2026-11-26")).style.top).toBe("400px");
        expect(entryOf("Tokyo call").getAttribute("title")).toContain("Asia/Tokyo 18:00–19:00");
    });

    it("shows an all-day entry in the band above the grid", async () => {
        renderCalendar(viewOf(calendarOf()));
        await settle();
        const band = document.querySelector<HTMLElement>("[data-calendar-band]");
        if (!band) throw new Error("no band");
        expect(entryOf("Holiday", band)).toBeTruthy();
        expect(entriesIn(dayColumn("2026-11-27")).map((entry) => entry.textContent)).not.toContain("Holiday");
    });

    it("cuts an entry over midnight into a part on each day", async () => {
        renderCalendar(viewOf(calendarOf()));
        await settle();
        const before = entryOf("Night job", dayColumn("2026-11-24"));
        const after = entryOf("Night job", dayColumn("2026-11-25"));
        expect(before.hasAttribute("data-continues-after")).toBe(true);
        expect(after.hasAttribute("data-continues-before")).toBe(true);
        expect(after.style.top).toBe("0px");
    });

    it("puts two entries at the same time side by side", async () => {
        renderCalendar(viewOf(calendarOf()));
        await settle();
        const review = entryOf("Review", dayColumn("2026-11-25"));
        const standup = entryOf("Standup", dayColumn("2026-11-25"));
        expect([review.style.width, standup.style.width]).toEqual(["50%", "50%"]);
        expect(new Set([review.style.left, standup.style.left])).toEqual(new Set(["0%", "50%"]));
    });

    it("draws a background entry behind the others, not as an entry", async () => {
        renderCalendar(viewOf(calendarOf({ background: { filter: "{\"_hid\":\"\",\"fields\":{\"kind\":{\"$eq\":\"shift\"}}}" } })));
        await settle();
        const monday = dayColumn("2026-11-23");
        expect(monday.querySelector("[data-calendar-background]")?.textContent).toContain("Early shift");
        expect(entriesIn(monday)).toEqual([]);
    });

    it("shows the title template, the time in the tooltip and the colour of the status", async () => {
        renderCalendar(viewOf(calendarOf({ title: "{{context(referencedContent:/title)}}!" })));
        await settle();
        const standup = entryOf("Standup!");
        expect(standup.getAttribute("title")).toContain("09:00–09:30");
        expect(standup.style.getPropertyValue("--entry-color")).toBe("var(--herp-color-accent-indigo-fill)");
    });

    it("populates the references of the title, so a chained pill shows in the entries and in the background", async () => {
        const acme = "Content__ordermanagement__customer.6b069f5747c374cfa3a10001";
        const bolt = "Content__ordermanagement__customer.6b069f5747c374cfa3a10002";
        const customers: Record<string, IValues> = {
            [acme]: { _hid: acme, name: "Acme" },
            [bolt]: { _hid: bolt, name: "Bolt" },
        };
        const records = [
            timed(1, "Standup", "2026-11-25T09:00", "2026-11-25T09:30", { customer: acme }),
            timed(6, "Early shift", "2026-11-23T06:00", "2026-11-23T14:00", { kind: "shift", customer: bolt }),
        ];
        const background = { filter: JSON.stringify({ _hid: "", fields: { kind: { $eq: "shift" } } }) };
        const { server } = renderCalendar(
            viewOf(calendarOf({ title: "{{context(referencedContent:/customer.name)}}", background })),
            serve({ records, customers }),
        );
        await settle();
        expect(entryOf("Acme", dayColumn("2026-11-25"))).toBeTruthy();
        expect(dayColumn("2026-11-23").querySelector("[data-calendar-background]")?.textContent).toContain("Bolt");
        const loads = server.requests.filter((request) => request.startsWith(PATH + "&"));
        expect(loads.length).toBeGreaterThan(0);
        expect(loads.every((request) => request.includes("populate=customer"))).toBe(true);
    });

    it("switches to the day and remembers it", async () => {
        const { remount } = renderCalendar(viewOf(calendarOf()));
        await settle();
        fireEvent.click(screen.getByRole("button", { name: "Day" }));
        await settle();
        expect(dayColumns().map((column) => column.dataset.calendarDay)).toEqual(["2026-11-25"]);
        remount();
        await settle();
        expect(dayColumns().map((column) => column.dataset.calendarDay)).toEqual(["2026-11-25"]);
    });

    it("offers only the modes of the view", async () => {
        renderCalendar(viewOf(calendarOf({ modes: ["week", "day"] })));
        await settle();
        const group = screen.getByRole("group", { name: "Calendar mode" });
        expect(within(group).getAllByRole("button").map((button) => button.textContent)).toEqual(["Week", "Day"]);
    });

    it("offers all five modes when the view sets none", async () => {
        renderCalendar(viewOf(calendarOf()));
        await settle();
        const group = screen.getByRole("group", { name: "Calendar mode" });
        expect(within(group).getAllByRole("button").map((button) => button.textContent)).toEqual(["Month", "Week", "Work week", "Day", "Agenda"]);
    });

    it("steps a week back and forth and back to today", async () => {
        renderCalendar(viewOf(calendarOf()));
        await settle();
        fireEvent.click(screen.getByRole("button", { name: "Next week" }));
        await settle();
        expect(dayColumns()[0].dataset.calendarDay).toBe("2026-11-30");
        fireEvent.click(screen.getByRole("button", { name: "Today" }));
        await settle();
        expect(dayColumns()[0].dataset.calendarDay).toBe("2026-11-23");
    });

    it("opens a clicked entry in the record rail", async () => {
        renderCalendar(viewOf(calendarOf()));
        await settle();
        fireEvent.click(entryOf("Standup"));
        await settle();
        expect(probe.selected).toEqual([hid(1)]);
        expect(screen.getByTestId("rail").dataset.contentId).toBe(hid(1));
    });

    it("shows a quiet hint without read right", async () => {
        renderCalendar(viewOf(calendarOf()), serve({ forbidden: true }));
        await settle(100);
        expect(screen.getByText("You may not see the records of this calendar.")).toBeTruthy();
    });

    it("opens the record in a new tab on a Cmd click when the view has no item action", async () => {
        renderCalendar(viewOf(calendarOf({ itemActions: [] })));
        await settle();
        fireEvent.click(entryOf("Standup"), { metaKey: true });
        expect(navigate.goToContent).toHaveBeenCalledWith(hid(1), { target: "newTab" });
    });

    it("offers only the shown entries for \"select all on this page\", not the ones on hidden weekend days", async () => {
        const saturday = timed(7, "Saturday job", "2026-11-28T10:00", "2026-11-28T11:00");
        renderCalendar(viewOf(calendarOf({ hideWeekends: true })), serve({ records: [...RECORDS, saturday] }));
        await settle();
        expect(probe.data).toContain(hid(1));
        expect(probe.data).not.toContain(hid(7));
    });

    it("says when a day has more entries than the calendar can show", async () => {
        renderCalendar(viewOf(calendarOf()), serve({ crowdedDay: "2026-11-25" }));
        // every split chunk answers in its own round, down to the single day
        for (let round = 0; round < 10; round++) await settle(100);
        expect(screen.getByText("More entries in this time than the calendar can show. Narrow the filter.")).toBeTruthy();
    });

    describe("month", () => {
        it("shows six weeks from the week of the first day of the month", async () => {
            renderCalendar(viewOf(calendarOf({ defaultMode: "month" })));
            await settle();
            const cells = Array.from(document.querySelectorAll<HTMLElement>("[data-calendar-month-day]"));
            expect(cells).toHaveLength(42);
            expect(cells[0].dataset.calendarMonthDay).toBe("2026-10-26");
            expect(cells[41].dataset.calendarMonthDay).toBe("2026-12-06");
            expect(document.querySelector("[data-calendar-month-day=\"2026-11-02\"]")?.hasAttribute("data-outside")).toBe(false);
            expect(document.querySelector("[data-calendar-month-day=\"2026-10-30\"]")?.hasAttribute("data-outside")).toBe(true);
        });

        it("shows a timed entry as a line with its time and an all-day entry as a bar", async () => {
            renderCalendar(viewOf(calendarOf({ defaultMode: "month" })));
            await settle();
            const wednesday = document.querySelector<HTMLElement>("[data-calendar-month-day=\"2026-11-25\"]");
            if (!wednesday) throw new Error("no cell");
            expect(entryOf("Standup", wednesday).textContent).toContain("09:00");
            const bars = Array.from(document.querySelectorAll<HTMLElement>("[data-calendar-month-bar]")).map((bar) => bar.textContent ?? "");
            // an entry over midnight is a bar in the month too
            expect(bars).toEqual(expect.arrayContaining([expect.stringContaining("Holiday"), expect.stringContaining("Night job")]));
        });

        it("shows +N for a full day and lists every entry of the day in a popover", async () => {
            const busy = Array.from({ length: 6 }, (_, index) => timed(20 + index, `Busy ${index}`, `2026-11-18T${String(8 + index).padStart(2, "0")}:00`, `2026-11-18T${String(8 + index).padStart(2, "0")}:30`));
            renderCalendar(viewOf(calendarOf({ defaultMode: "month" })), serve({ records: [...RECORDS, ...busy] }));
            await settle();
            const more = screen.getByRole("button", { name: /^\+\d+ more$/ });
            fireEvent.click(more);
            await settle();
            const dialog = screen.getByRole("dialog");
            expect(within(dialog).getAllByText(/^Busy \d$/)).toHaveLength(6);
        });
    });

    describe("agenda", () => {
        it("lists only the days with entries, all-day entries first", async () => {
            renderCalendar(viewOf(calendarOf({ defaultMode: "agenda" })));
            await settle();
            const days = Array.from(document.querySelectorAll<HTMLElement>("[data-calendar-agenda-day]")).map((day) => day.dataset.calendarAgendaDay);
            expect(days).toEqual(["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27"]);
            const friday = document.querySelector<HTMLElement>("[data-calendar-agenda-day=\"2026-11-27\"]");
            expect(friday?.textContent).toContain("Holiday");
            expect(friday?.textContent).toContain("All day");
        });

        it("shows an entry over midnight on both days and an end at midnight as 24:00", async () => {
            const late = timed(30, "Late shift", "2026-11-26T20:00", "2026-11-27T00:00");
            renderCalendar(viewOf(calendarOf({ defaultMode: "agenda" })), serve({ records: [...RECORDS, late] }));
            await settle();
            const dayOf = (day: string) => document.querySelector<HTMLElement>(`[data-calendar-agenda-day="${day}"]`) ?? document.body;
            expect(entryOf("Night job", dayOf("2026-11-24")).textContent).toContain("22:00–");
            expect(entryOf("Night job", dayOf("2026-11-25")).textContent).toContain("–02:00");
            expect(entryOf("Late shift", dayOf("2026-11-26")).textContent).toContain("20:00–24:00");
        });

        it("shows the time of an entry in the display zone", async () => {
            renderCalendar(viewOf(calendarOf({ defaultMode: "agenda" })));
            await settle();
            expect(entryOf("Standup").textContent).toContain("09:00–09:30");
        });
    });

    describe("narrow", () => {
        // clientWidth lives on Element.prototype, the specs lay their own one over it on HTMLElement
        afterEach(() => {
            Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
        });

        it("opens in the agenda and switches the mode with a select", async () => {
            Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 400 });
            renderCalendar(viewOf(calendarOf()));
            await settle();
            expect(document.querySelector("[data-calendar-agenda]")).toBeTruthy();
            expect(screen.queryByRole("group", { name: "Calendar mode" })).toBeNull();
            expect(screen.getByRole("combobox", { name: "Calendar mode" })).toBeTruthy();
        });

        it("keeps a mode the person chose also when narrow", async () => {
            localStorage.setItem("calendar", JSON.stringify({ "View.6b069f559d0616b61f9f3a3d": { mode: "day" } }));
            Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 400 });
            renderCalendar(viewOf(calendarOf()));
            await settle();
            expect(dayColumns().map((column) => column.dataset.calendarDay)).toEqual(["2026-11-25"]);
        });
    });

    describe("drag", () => {
        const HOUR = 40;

        /** Fake rects: day columns 100 px wide from x 100, 24 hours of 40 px from y 0, the band above at y -60. */
        function fakeRects(): void {
            vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function rectOf(this: HTMLElement) {
                const rect = (left: number, top: number, width: number, height: number) =>
                    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
                const days = Array.from(document.querySelectorAll("[data-calendar-day]"));
                if (this.hasAttribute("data-calendar-band")) return rect(100, -60, days.length * 100, 40);
                // the scroller shows the whole day, nothing is scrolled away
                if (this.hasAttribute("data-calendar-scroller")) return rect(0, 0, 1000, 24 * HOUR);
                const column = this.closest("[data-calendar-day]");
                const left = column ? 100 + days.indexOf(column) * 100 : 0;
                if (this === column) return rect(left, 0, 100, 24 * HOUR);
                const entry = this.closest<HTMLElement>("[data-calendar-entry]");
                if (entry && column) {
                    const top = parseFloat(entry.style.top || "0");
                    const height = parseFloat(entry.style.height || "20");
                    if (this.hasAttribute("data-calendar-resize")) return rect(left, top + height - 6, 100, 6);
                    return rect(left, top, 100, height);
                }
                return rect(0, 0, 0, 0);
            });
        }

        function pointer(target: EventTarget, type: string, at: { x: number; y: number }): void {
            act(() => {
                target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0, isPrimary: true, pointerType: "mouse" }));
            });
        }

        function pressAndMove(element: Element, from: { x: number; y: number }, to: { x: number; y: number }): void {
            pointer(element, "pointerdown", from);
            pointer(document, "pointermove", { x: from.x + 10, y: from.y + 10 });
            pointer(document, "pointermove", to);
        }

        beforeEach(() => fakeRects());
        afterEach(() => vi.restoreAllMocks());

        it("moves an entry to another day and time with one PUT, and it shows there at once", async () => {
            const put = vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
            renderCalendar(viewOf(calendarOf()), serve({ live: true }));
            await settle();
            const standup = entryOf("Standup", dayColumn("2026-11-25"));
            // grabbed 10 px (15 minutes) below its top at 09:00 (360 px), dropped so it starts at 14:00 on Thursday
            pressAndMove(standup, { x: 350, y: 370 }, { x: 450, y: 14 * HOUR + 10 });
            pointer(document, "pointerup", { x: 450, y: 14 * HOUR + 10 });
            await settle();
            expect(contentPuts(put.mock.calls)).toEqual([[
                expect.stringContaining(`/content/ordermanagement/appointment/${hid(1)}`),
                { when: { startLocal: "2026-11-26T14:00", endLocal: "2026-11-26T14:30", timeZone: "Europe/Berlin" } },
            ]]);
            expect(entryOf("Standup", dayColumn("2026-11-26")).style.top).toBe(`${14 * HOUR}px`);
        });

        it("keeps the drag when the entry moved into another column and is dragged on to a third day", async () => {
            const put = vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
            renderCalendar(viewOf(calendarOf()), serve({ live: true }));
            await settle();
            const standup = entryOf("Standup", dayColumn("2026-11-25"));
            // the preview draws the entry in Thursday's column, then the pointer goes on to Friday
            pressAndMove(standup, { x: 350, y: 370 }, { x: 450, y: 14 * HOUR + 10 });
            pointer(document, "pointermove", { x: 500, y: 14 * HOUR + 10 });
            pointer(document, "pointermove", { x: 550, y: 14 * HOUR + 10 });
            pointer(document, "pointerup", { x: 550, y: 14 * HOUR + 10 });
            await settle();
            expect(contentPuts(put.mock.calls)).toEqual([[
                expect.stringContaining(hid(1)),
                { when: { startLocal: "2026-11-27T14:00", endLocal: "2026-11-27T14:30", timeZone: "Europe/Berlin" } },
            ]]);
        });

        it("resizes an entry at its bottom edge", async () => {
            const put = vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
            renderCalendar(viewOf(calendarOf()), serve({ live: true }));
            await settle();
            const review = entryOf("Review", dayColumn("2026-11-25"));
            const edge = review.querySelector("[data-calendar-resize]");
            if (!edge) throw new Error("no resize edge");
            pressAndMove(edge, { x: 350, y: 10 * HOUR - 3 }, { x: 350, y: 11 * HOUR });
            pointer(document, "pointerup", { x: 350, y: 11 * HOUR });
            await settle();
            expect(contentPuts(put.mock.calls)).toEqual([[
                expect.stringContaining(hid(2)),
                { when: { startLocal: "2026-11-25T09:00", endLocal: "2026-11-25T11:00", timeZone: "Europe/Berlin" } },
            ]]);
        });

        it("makes an entry all day when it is dropped on the band", async () => {
            const put = vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
            renderCalendar(viewOf(calendarOf()), serve({ live: true }));
            await settle();
            pressAndMove(entryOf("Standup", dayColumn("2026-11-25")), { x: 350, y: 370 }, { x: 250, y: -40 });
            pointer(document, "pointerup", { x: 250, y: -40 });
            await settle();
            expect(contentPuts(put.mock.calls)).toEqual([[
                expect.stringContaining(hid(1)),
                { when: { startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true } },
            ]]);
        });

        it("keeps the place where an entry over midnight was grabbed on its second day", async () => {
            const put = vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
            renderCalendar(viewOf(calendarOf()), serve({ live: true }));
            await settle();
            // the Wednesday part of the night job (Tue 22:00 to Wed 02:00) is grabbed at 01:00 and moved 15 minutes down
            const part = entryOf("Night job", dayColumn("2026-11-25"));
            pressAndMove(part, { x: 350, y: 1 * HOUR }, { x: 350, y: 1.25 * HOUR });
            pointer(document, "pointerup", { x: 350, y: 1.25 * HOUR });
            await settle();
            expect(contentPuts(put.mock.calls)).toEqual([[
                expect.stringContaining(hid(3)),
                { when: { startLocal: "2026-11-24T22:15", endLocal: "2026-11-25T02:15", timeZone: "Europe/Berlin" } },
            ]]);
        });

        it("moves a bar of several days by one day when it is grabbed on a later day", async () => {
            const put = vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
            const fair = { _hid: hid(40), _label: "Fair", title: "Fair", when: { startLocal: "2026-11-23", endLocal: "2026-11-26", allDay: true } };
            renderCalendar(viewOf(calendarOf()), serve({ live: true, records: [...RECORDS, fair] }));
            await settle();
            const band = document.querySelector<HTMLElement>("[data-calendar-band]");
            if (!band) throw new Error("no band");
            // grabbed over Wednesday, its last day, and moved to Thursday
            pressAndMove(entryOf("Fair", band), { x: 350, y: -40 }, { x: 450, y: -40 });
            pointer(document, "pointerup", { x: 450, y: -40 });
            await settle();
            expect(contentPuts(put.mock.calls)).toEqual([[
                expect.stringContaining(hid(40)),
                { when: { startLocal: "2026-11-24", endLocal: "2026-11-27", allDay: true } },
            ]]);
        });

        it("writes nothing for a drop where the entry already is", async () => {
            const put = vi.spyOn(axios, "put");
            renderCalendar(viewOf(calendarOf()), serve({ live: true }));
            await settle();
            pressAndMove(entryOf("Standup", dayColumn("2026-11-25")), { x: 350, y: 370 }, { x: 350, y: 370 });
            pointer(document, "pointerup", { x: 350, y: 370 });
            await settle();
            expect(contentPuts(put.mock.calls)).toEqual([]);
        });

        it("writes nothing when Esc cancels the drag", async () => {
            const put = vi.spyOn(axios, "put");
            renderCalendar(viewOf(calendarOf()), serve({ live: true }));
            await settle();
            pressAndMove(entryOf("Standup", dayColumn("2026-11-25")), { x: 350, y: 370 }, { x: 450, y: 600 });
            act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })); });
            pointer(document, "pointerup", { x: 450, y: 600 });
            await settle();
            expect(contentPuts(put.mock.calls)).toEqual([]);
            expect(entryOf("Standup", dayColumn("2026-11-25"))).toBeTruthy();
        });

        it("does not drag in a read-only calendar", async () => {
            const put = vi.spyOn(axios, "put");
            renderCalendar(viewOf(calendarOf({ editable: false })), serve({ live: true }));
            await settle();
            const standup = entryOf("Standup", dayColumn("2026-11-25"));
            expect(standup.querySelector("[data-calendar-resize]")).toBeNull();
            pressAndMove(standup, { x: 350, y: 370 }, { x: 450, y: 600 });
            pointer(document, "pointerup", { x: 450, y: 600 });
            await settle();
            expect(contentPuts(put.mock.calls)).toEqual([]);
        });

        it("does not drag or resize in the read-only preview of the designer, a click still opens the rail", async () => {
            const put = vi.spyOn(axios, "put");
            renderCalendar(viewOf(calendarOf()), serve({ live: true }), { readOnly: true });
            await settle();
            const standup = entryOf("Standup", dayColumn("2026-11-25"));
            expect(standup.querySelector("[data-calendar-resize]")).toBeNull();
            pressAndMove(standup, { x: 350, y: 370 }, { x: 450, y: 600 });
            pointer(document, "pointerup", { x: 450, y: 600 });
            await settle();
            expect(contentPuts(put.mock.calls)).toEqual([]);
            fireEvent.click(entryOf("Standup"));
            await settle();
            expect(screen.getByTestId("rail").dataset.contentId).toBe(hid(1));
            // the rail shows the record locked, the preview changes no data (decision 23)
            expect(screen.getByTestId("rail").dataset.readOnly).toBe("true");
        });

        it("takes a refused move back and says so", async () => {
            vi.spyOn(axios, "put").mockRejectedValue(Object.assign(new Error("Forbidden"), { isAxiosError: true, response: { status: 403, data: {} } }));
            renderCalendar(viewOf(calendarOf()), serve({ live: true }));
            await settle();
            pressAndMove(entryOf("Standup", dayColumn("2026-11-25")), { x: 350, y: 370 }, { x: 450, y: 14 * HOUR + 10 });
            pointer(document, "pointerup", { x: 450, y: 14 * HOUR + 10 });
            await settle(100);
            expect(entryOf("Standup", dayColumn("2026-11-25"))).toBeTruthy();
            expect(screen.getByText("You may not change this record. The entry went back to its place.")).toBeTruthy();
        });
    });

    describe("create", () => {
        const HOUR = 40;
        const ADD = { _hid: "Menu.6b069f56b754187bf6528840", label: "Add appointment", action: { link: { _hid: "Form.6b069f568e05d44ba1f1fc34", type: "form" } } } as unknown as IMenu;

        function fakeRects(): void {
            vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function rectOf(this: HTMLElement) {
                const rect = (left: number, top: number, width: number, height: number) =>
                    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
                const days = Array.from(document.querySelectorAll("[data-calendar-day]"));
                if (this.hasAttribute("data-calendar-band")) return rect(100, -60, days.length * 100, 40);
                // the scroller shows the whole day, nothing is scrolled away
                if (this.hasAttribute("data-calendar-scroller")) return rect(0, 0, 1000, 24 * HOUR);
                if (this.hasAttribute("data-calendar-day")) return rect(100 + days.indexOf(this) * 100, 0, 100, 24 * HOUR);
                const cells = Array.from(document.querySelectorAll("[data-calendar-month-day]"));
                const index = cells.indexOf(this);
                if (index >= 0) return rect((index % 7) * 100, Math.floor(index / 7) * 100, 100, 100);
                return rect(0, 0, 0, 0);
            });
        }

        function pointer(target: EventTarget, type: string, at: { x: number; y: number }): void {
            act(() => {
                target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0, isPrimary: true, pointerType: "mouse" }));
            });
        }

        const prefillOf = (): Record<string, unknown> => JSON.parse(screen.getByTestId("create-rail").dataset.prefill ?? "{}");

        beforeEach(() => fakeRects());
        afterEach(() => vi.restoreAllMocks());

        it("opens the create form in the rail with the range a person pulled open", async () => {
            renderCalendar(viewOf(calendarOf({ createAction: ADD })));
            await settle();
            const thursday = dayColumn("2026-11-26");
            pointer(thursday, "pointerdown", { x: 450, y: 10 * HOUR });
            pointer(document, "pointermove", { x: 450, y: 11 * HOUR });
            pointer(document, "pointermove", { x: 450, y: 11.5 * HOUR });
            // while it is pulled open, a draft shows where the entry will be
            expect(thursday.querySelector("[data-calendar-draft]")).toBeTruthy();
            pointer(document, "pointerup", { x: 450, y: 11.5 * HOUR });
            await settle();
            expect(prefillOf()).toEqual({ when: { startLocal: "2026-11-26T10:00", endLocal: "2026-11-26T11:30", timeZone: "Europe/Berlin" } });
        });

        it("starts an entry of the default length on a click", async () => {
            renderCalendar(viewOf(calendarOf({ createAction: ADD })));
            await settle();
            pointer(dayColumn("2026-11-26"), "pointerdown", { x: 450, y: 10 * HOUR });
            pointer(document, "pointerup", { x: 450, y: 10 * HOUR });
            await settle();
            expect(prefillOf()).toEqual({ when: { startLocal: "2026-11-26T10:00", endLocal: "2026-11-26T11:00", timeZone: "Europe/Berlin" } });
            expect(dayColumn("2026-11-26").querySelector("[data-calendar-draft]")).toBeTruthy();
        });

        it("starts an all-day entry on a click in a day of the month", async () => {
            renderCalendar(viewOf(calendarOf({ createAction: ADD, defaultMode: "month" })));
            await settle();
            const cell = document.querySelector<HTMLElement>("[data-calendar-month-day=\"2026-11-04\"]");
            if (!cell) throw new Error("no cell");
            pointer(cell, "pointerdown", { x: 250, y: 150 });
            pointer(document, "pointerup", { x: 250, y: 150 });
            await settle();
            expect(prefillOf()).toEqual({ when: { startLocal: "2026-11-04", endLocal: "2026-11-05", allDay: true } });
        });

        it("chooses the new record for the rail after the save and drops the draft", async () => {
            renderCalendar(viewOf(calendarOf({ createAction: ADD })));
            await settle();
            pointer(dayColumn("2026-11-26"), "pointerdown", { x: 450, y: 10 * HOUR });
            pointer(document, "pointerup", { x: 450, y: 10 * HOUR });
            await settle();
            fireEvent.click(screen.getByRole("button", { name: "save new" }));
            await settle();
            expect(probe.selected).toEqual(["Content__ordermanagement__appointment.6b069f5747c374cfa3a00099"]);
            expect(screen.queryByTestId("create-rail")).toBeNull();
            expect(document.querySelector("[data-calendar-draft]")).toBeNull();
        });

        it("drops the draft when the create form is closed", async () => {
            renderCalendar(viewOf(calendarOf({ createAction: ADD })));
            await settle();
            pointer(dayColumn("2026-11-26"), "pointerdown", { x: 450, y: 10 * HOUR });
            pointer(document, "pointerup", { x: 450, y: 10 * HOUR });
            await settle();
            fireEvent.click(screen.getByRole("button", { name: "cancel new" }));
            await settle();
            expect(screen.queryByTestId("create-rail")).toBeNull();
            expect(document.querySelector("[data-calendar-draft]")).toBeNull();
        });

        it("only closes the open rail on the first click into an empty slot", async () => {
            renderCalendar(viewOf(calendarOf({ createAction: ADD })));
            await settle();
            fireEvent.click(entryOf("Standup"));
            await settle();
            expect(screen.getByTestId("rail")).toBeTruthy();
            pointer(dayColumn("2026-11-26"), "pointerdown", { x: 450, y: 10 * HOUR });
            pointer(document, "pointerup", { x: 450, y: 10 * HOUR });
            await settle();
            expect(probe.selected).toEqual([]);
            expect(screen.queryByTestId("create-rail")).toBeNull();
        });

        it("ends the create when an entry is chosen", async () => {
            renderCalendar(viewOf(calendarOf({ createAction: ADD })));
            await settle();
            pointer(dayColumn("2026-11-26"), "pointerdown", { x: 450, y: 10 * HOUR });
            pointer(document, "pointerup", { x: 450, y: 10 * HOUR });
            await settle();
            fireEvent.click(entryOf("Standup"));
            await settle();
            expect(screen.queryByTestId("create-rail")).toBeNull();
            expect(document.querySelector("[data-calendar-draft]")).toBeNull();
            expect(screen.getByTestId("rail").dataset.contentId).toBe(hid(1));
        });

        it("chooses nothing after the save when the view has no edit form", async () => {
            renderCalendar(viewOf(calendarOf({ createAction: ADD, editForm: undefined })));
            await settle();
            pointer(dayColumn("2026-11-26"), "pointerdown", { x: 450, y: 10 * HOUR });
            pointer(document, "pointerup", { x: 450, y: 10 * HOUR });
            await settle();
            fireEvent.click(screen.getByRole("button", { name: "save new" }));
            await settle();
            expect(probe.selected).toEqual([]);
        });

        it("starts in the slot under the pointer, not in the next one", async () => {
            renderCalendar(viewOf(calendarOf({ createAction: ADD })));
            await settle();
            // 10:12 is in the 10:00 slot of 15 minutes
            pointer(dayColumn("2026-11-26"), "pointerdown", { x: 450, y: 10.2 * HOUR });
            pointer(document, "pointerup", { x: 450, y: 10.2 * HOUR });
            await settle();
            expect(prefillOf()).toEqual({ when: { startLocal: "2026-11-26T10:00", endLocal: "2026-11-26T11:00", timeZone: "Europe/Berlin" } });
        });

        it("creates nothing in the read-only preview of the designer", async () => {
            renderCalendar(viewOf(calendarOf({ createAction: ADD })), serve(), { readOnly: true });
            await settle();
            pointer(dayColumn("2026-11-26"), "pointerdown", { x: 450, y: 10 * HOUR });
            pointer(document, "pointermove", { x: 450, y: 11 * HOUR });
            expect(document.querySelector("[data-calendar-draft]")).toBeNull();
            pointer(document, "pointerup", { x: 450, y: 11 * HOUR });
            await settle();
            expect(screen.queryByTestId("create-rail")).toBeNull();
        });

        it("creates nothing without a create action or in a read-only calendar", async () => {
            renderCalendar(viewOf(calendarOf()));
            await settle();
            pointer(dayColumn("2026-11-26"), "pointerdown", { x: 450, y: 10 * HOUR });
            pointer(document, "pointerup", { x: 450, y: 10 * HOUR });
            await settle();
            expect(screen.queryByTestId("create-rail")).toBeNull();
            cleanup();
            renderCalendar(viewOf(calendarOf({ createAction: ADD, editable: false })));
            await settle();
            pointer(dayColumn("2026-11-26"), "pointerdown", { x: 450, y: 10 * HOUR });
            pointer(document, "pointerup", { x: 450, y: 10 * HOUR });
            await settle();
            expect(screen.queryByTestId("create-rail")).toBeNull();
        });
    });
});
