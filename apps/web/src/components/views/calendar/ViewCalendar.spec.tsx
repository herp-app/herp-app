import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IEntity, IField, IForm, IMenu, IValues, IView, IViewCalendar } from "herp-types";
import type { Atom, WritableAtom } from "jotai";
import type { ReactNode } from "react";
import type { FakeSocketListener } from "../../../../test/util/contentPathServer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore, useAtomValue } from "jotai";
import { BUNDLE_LIST, ORDERMANAGEMENT_HID, refused, servePaths } from "../../../../test/util/contentPathServer";

/**
 * @file Tests the calendar view (stage F1: week, work week and day, read only) inside the real view
 * provider, with a fake server that answers by path. Guards: a calendar without its time shows a
 * hint, and nothing draws before the display zone is known. Layout: one column per day of the week
 * from the first day of the week, today marked, an entry at its local time in the display zone (a
 * Tokyo entry moves), all-day entries in the band, an entry over midnight in two parts, two entries
 * at the same time side by side, background entries behind the others. The text of an entry is its
 * title template or its label, its tooltip the time, its colour the one of its status. The mode
 * switch and the navigation change the days and are remembered. A click opens the record rail. A
 * 403 shows a quiet hint. "Today" is fixed with a fake clock (also run under LA and Auckland).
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
    default: ({ form, contentId }: { form: IForm; contentId: string }) => <div data-testid="rail" data-form={form._hid} data-content-id={contentId} />,
}));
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

interface IServeOptions {
    forbidden?: boolean;
    records?: ReadonlyArray<IValues>;
    /** A day whose chunks answer with more matches than one request returns. */
    crowdedDay?: string;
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
    return servePaths(async (path, context) => {
        if (path === "/bundles") return BUNDLE_LIST;
        if (path === PATH) {
            if (options.forbidden) throw refused(403, context);
            // the background request carries the background filter on "kind"
            const background = String(partOf(context, "filter=")).includes("\"kind\"");
            const data = background ? records.filter((record) => record.kind === "shift") : [...records];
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

function renderCalendar(view: IView, server = serve()) {
    const store = createStore();
    const tree = () => <QueryClientProvider client={server.client}>
        <Provider store={store}>
            <SystemLogMessagesProvider>
                <DataContextProvider contextName="root">
                    <ViewProvider configuration={view} requestPath="content/ordermanagement/appointment">
                        <Probe />
                        <ViewCalendar view={view} />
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

    it("offers only the modes of the view that F1 can show", async () => {
        renderCalendar(viewOf(calendarOf({ modes: ["week", "day"] })));
        await settle();
        const group = screen.getByRole("group", { name: "Calendar mode" });
        expect(within(group).getAllByRole("button").map((button) => button.textContent)).toEqual(["Week", "Day"]);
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
});
