import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IEntity, IField, IFilter, IFilterFields, IForm, IMenu, IQuery, ISchema, IValues, IView, IViewPlanner } from "herp-types";
import type { Atom, WritableAtom } from "jotai";
import type { ReactNode } from "react";
import type { FakeSocketListener } from "../../../../test/util/contentPathServer";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore, useAtomValue, useSetAtom } from "jotai";
import { BUNDLE_LIST, ORDERMANAGEMENT_HID, refused, servePaths } from "../../../../test/util/contentPathServer";
import { quietStatusesOf } from "../../../utils/quietStatuses";

/**
 * @file Tests the planner view inside the real view provider, with a fake server that answers by
 * path and day range. Guards: a planner without date field, rank field or card display, and one
 * with a required date field, show a hint and load nothing. A date field waits for the tenant zone.
 * Layout: one column per day of whole weeks, week starts, today and the past, cards in rank order,
 * groups at their smallest rank (collapsible and remembered), the pin marker, the backlog with
 * "load more" (no day skeleton while it loads more, no backlog skeleton while only the days load), one bar per capacity (red over the limit, only the sum without one, a skeleton while
 * the limits load, a filter mark while a live filter or q is active) and the hint on a day with too
 * many records. Cards on a hidden weekend show only as a count on the friday before it. A date field of a limit entity waits for the tenant zone. A limit that fails or whose
 * filter waits for good shows only the sum and an inline hint. Navigation moves and remembers the window start. A click opens the record rail,
 * "select all on this page" selects the shown cards. Errors show inline. "Today" is fixed with a
 * fake clock, the days do not depend on the zone of the process (also run under LA and Auckland).
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());
const navigate = vi.hoisted(() => ({ go: vi.fn(), openInNewTab: vi.fn() }));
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
// The tenant zone comes from an atom the spec sets.
vi.mock("../../../utils/displayTimeZone", async () => {
    const { atom, useAtomValue } = await import("jotai");
    const tenantZoneTestAtom = atom<string | undefined>("Europe/Berlin");
    return {
        tenantZoneTestAtom,
        useTenantTimeZone: () => useAtomValue(tenantZoneTestAtom),
        useDisplayTimeZone: () => "Europe/Berlin",
    };
});
// A card shows its title and a link, like a display widget of a phone number or an url.
vi.mock("../../displays/Display", () => ({
    default: ({ values }: { values?: IValues }) => <>
        <span data-testid="display">{String(values?.title ?? "")}</span>
        <a href="#call" data-testid="card-link">call</a>
    </>,
}));
vi.mock("../../fields/FieldDisplay", () => ({
    default: ({ value }: { value: unknown }) => <span data-testid="group-value">{String(value)}</span>,
}));
vi.mock("../kanban/ViewKanbanItemActions", () => ({
    default: ({ actions }: { actions?: IMenu[] }) => <span data-testid="item-actions">{(actions ?? []).map((action) => action.label).join(",")}</span>,
}));
vi.mock("../viewFilter/ViewFilter", () => ({
    default: ({ filterAddons }: { filterAddons?: ReactNode }) => <div data-testid="filter-bar">{filterAddons}</div>,
}));
vi.mock("../../bulkOperations/ViewBulkActions", () => ({ default: () => null }));
vi.mock("../recordRail/RecordRail", () => ({
    default: ({ form, contentId, itemActions, target }: { form: IForm; contentId: string; itemActions?: IMenu[]; target: HTMLElement | null }) =>
        <div data-testid="rail" data-form={form._hid} data-content-id={contentId} data-actions={(itemActions ?? []).map((action) => action.label).join(",")} data-target={target ? "yes" : "no"} />,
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

const displayTimeZoneModule = await import("../../../utils/displayTimeZone") as unknown as { tenantZoneTestAtom: WritableAtom<string | undefined, [string | undefined], void> & Atom<string | undefined> };
const { tenantZoneTestAtom } = displayTimeZoneModule;
const { DataContextProvider, useDataContextClear, useDataContextSet } = await import("../../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../../systemLogMessages/SystemLogMessagesContext");
const { ViewProvider, setViewQueryAtom, startViewSelectionAtom, viewSelectedAtom } = await import("../ViewContext");
const { default: ViewPlanner } = await import("./ViewPlanner");

// ---------- configuration ----------

const JOB_PATH = "/content/ordermanagement/job";
const CAPACITY_PATH = "/content/ordermanagement/capacityDay";
const jobHid = (n: number): string => `Content__ordermanagement__job.6179165c20b32aa362b${n.toString(16).padStart(5, "0")}`;
const capacityHid = (n: number): string => `Content__ordermanagement__capacityDay.6179165c20b32aa362c${n.toString(16).padStart(5, "0")}`;
const field = (hid: string, name: string, fieldType: string, optional = false): IField => ({ _hid: hid, name, fieldType, optional } as unknown as IField);

const JOB: IEntity = {
    _hid: "Entity.6179165c20b32aa362bfc001", type: "entity", bundle: ORDERMANAGEMENT_HID, name: "job", label: "Job",
    fields: {
        plannedDay: field("Field__dateOnly.6179165c20b32aa362bfc101", "jobPlannedDay", "dateOnly", true),
        plannedAt: field("Field__date.6179165c20b32aa362bfc102", "jobPlannedAt", "date", true),
        requiredDay: field("Field__dateOnly.6179165c20b32aa362bfc103", "jobRequiredDay", "dateOnly"),
        rank: field("Field__number.6179165c20b32aa362bfc104", "jobRank", "number"),
        pinned: field("Field__boolean.6179165c20b32aa362bfc105", "jobPinned", "boolean", true),
        machine: field("Field__string.6179165c20b32aa362bfc106", "jobMachine", "string", true),
        points: field("Field__number.6179165c20b32aa362bfc107", "jobPoints", "number", true),
        title: field("Field__string.6179165c20b32aa362bfc108", "jobTitle", "string", true),
        customer: field("Field__reference.6179165c20b32aa362bfc109", "jobCustomer", "reference", true),
    },
} as unknown as IEntity;

const CAPACITY: IEntity = {
    _hid: "Entity.6179165c20b32aa362bfc002", type: "entity", bundle: ORDERMANAGEMENT_HID, name: "capacityDay", label: "Capacity day",
    fields: {
        day: field("Field__dateOnly.6179165c20b32aa362bfc201", "capacityDate", "dateOnly"),
        points: field("Field__number.6179165c20b32aa362bfc202", "capacityPoints", "number"),
        pot: field("Field__string.6179165c20b32aa362bfc203", "capacityPot", "string"),
    },
} as unknown as IEntity;

// the same limit entity with a date field (a moment) for the day
const CAPACITY_AT: IEntity = {
    ...CAPACITY,
    fields: { ...CAPACITY.fields, at: field("Field__date.6179165c20b32aa362bfc204", "capacityAt", "date") },
} as unknown as IEntity;

const EDIT_FORM = { _hid: "Form.6179165c20b32aa362bfc004", type: "form", name: "job", entity: JOB, layouts: [] } as unknown as IForm;
const SHOW = { _hid: "Menu.6179165c20b32aa362bfc005", label: "Show", action: { display: { _hid: "Display.6179165c20b32aa362bfc006" } } } as unknown as IMenu;
const CARD_DISPLAY = { _hid: "Display.6179165c20b32aa362bfc007", type: "display", name: "jobCard", layouts: [] };
const MACHINE_TEXT = JSON.stringify({ _hid: "", fields: { pot: { $eq: "machine" } } });

function plannerOf(more: Partial<Record<keyof IViewPlanner, unknown>> = {}): IViewPlanner {
    return {
        dateField: JOB.fields.plannedDay,
        rankField: JOB.fields.rank,
        pinField: JOB.fields.pinned,
        groupField: JOB.fields.machine,
        cardDisplay: CARD_DISPLAY,
        capacities: [
            { key: "people", label: "People", sumField: JOB.fields.points, limit: { value: 100 } },
            {
                key: "machine", label: "Machine", sumField: JOB.fields.points,
                limit: { fromEntity: { entity: CAPACITY, dateField: CAPACITY.fields.day, valueField: CAPACITY.fields.points, filter: MACHINE_TEXT } },
            },
            { key: "free", label: "Free", sumField: JOB.fields.points },
        ],
        itemActions: [SHOW],
        editForm: EDIT_FORM,
        ...more,
    } as unknown as IViewPlanner;
}

function viewOf(planner: IViewPlanner | Record<string, unknown>): IView {
    return {
        _hid: "View.6179165c20b32aa362bfc010", type: "view", bundle: ORDERMANAGEMENT_HID, name: "plan", label: "Plan",
        entity: JOB, viewType: { planner },
    } as unknown as IView;
}

// ---------- fake server ----------

const JOBS: IValues[] = [
    { _hid: jobHid(1), title: "A", plannedDay: "2026-11-23", plannedAt: "2026-11-23T08:00:00.000Z", rank: 2, points: 60 },
    { _hid: jobHid(2), title: "B", plannedDay: "2026-11-23", plannedAt: "2026-11-23T09:00:00.000Z", rank: 1, points: 50, pinned: true },
    { _hid: jobHid(3), title: "C", plannedDay: "2026-11-25", rank: 3, points: 10, machine: "epson-4p" },
    { _hid: jobHid(4), title: "D", plannedDay: "2026-11-25", rank: 5, points: 20, machine: "epson-4p" },
    { _hid: jobHid(5), title: "E", plannedDay: "2026-11-25", rank: 4, points: 5 },
    { _hid: jobHid(6), title: "F", plannedDay: "2026-11-25", rank: 1, points: 1, machine: "hp" },
    // in the touched month, before the window
    { _hid: jobHid(7), title: "G", plannedDay: "2026-11-05", rank: 1, points: 999 },
];
const BACKLOG: IValues[] = [{ _hid: jobHid(20), title: "X", rank: 1 }, { _hid: jobHid(21), title: "Y", rank: 2 }];
const LIMITS: IValues[] = [
    { _hid: capacityHid(1), day: "2026-11-23", points: 80, pot: "machine" },
    { _hid: capacityHid(2), day: "2026-11-23", points: 40, pot: "machine" },
];

interface IServeOptions {
    backlogTotal?: number;
    forbidden?: ReadonlyArray<string>;
    failing?: ReadonlyArray<string>;
    /** A day whose chunks answer with more matches than one request returns. */
    crowdedDay?: string;
    /** Holds the answers of the capacity path until the test resolves them. */
    capacityGate?: Promise<void>;
    /** Holds the answers of the window until the test resolves them. */
    windowGate?: Promise<void>;
    /** Holds the first backlog page until the test resolves it. */
    backlogGate?: Promise<void>;
    /** Holds the backlog pages after the first one until the test resolves them. */
    morePagesGate?: Promise<void>;
    dateKey?: string;
    /** The records of the window, JOBS when not set. */
    jobs?: ReadonlyArray<IValues>;
}

const partOf = (context: QueryFunctionContext, prefix: string): string | undefined =>
    context.queryKey.map(String).find((part) => part.startsWith(prefix))?.slice(prefix.length);

function rangeOf(context: QueryFunctionContext, key: string): { $gte: string; $lt: string } | undefined {
    const filter = JSON.parse(partOf(context, "filter=") ?? "null") as IFilter | null;
    const branches = (filter?.fields.$and ?? []) as IFilterFields[];
    return branches[branches.length - 1]?.[key] as { $gte: string; $lt: string } | undefined;
}

function inRange(rows: ReadonlyArray<IValues>, range: { $gte: string; $lt: string } | undefined, key: string): IValues[] {
    return range ? rows.filter((row) => String(row[key]) >= range.$gte && String(row[key]) < range.$lt) : [];
}

/** The quiet statuses every request named in its meta, by path. */
const quietByPath = new Map<string, Array<number[] | undefined>>();

function serve(options: IServeOptions = {}) {
    const { backlogTotal = BACKLOG.length, forbidden = [], failing = [], crowdedDay, capacityGate, windowGate, backlogGate, morePagesGate, dateKey = "plannedDay", jobs = JOBS } = options;
    return servePaths(async (path, context) => {
        quietByPath.set(path, [...(quietByPath.get(path) ?? []), quietStatusesOf(context.meta)]);
        if (path === "/bundles") return BUNDLE_LIST;
        if (forbidden.includes(path)) throw refused(403, context);
        if (failing.includes(path)) throw refused(500, context);
        if (path === JOB_PATH) {
            if (String(partOf(context, "filter=")).includes("$exists")) {
                const skip = Number(partOf(context, "skip=") ?? 0);
                if (skip === 0 && backlogGate) await backlogGate;
                if (skip > 0 && morePagesGate) await morePagesGate;
                const all = backlogTotal === BACKLOG.length ? BACKLOG : Array.from({ length: backlogTotal }, (_, index) => ({ _hid: jobHid(0x1000 + index), title: `B${index}`, rank: index }));
                return { data: all.slice(skip, skip + 500), length: backlogTotal };
            }
            if (windowGate) await windowGate;
            const range = rangeOf(context, dateKey);
            const data = inRange(jobs, range, dateKey);
            const crowded = !!crowdedDay && !!range && crowdedDay >= range.$gte && crowdedDay < range.$lt;
            return { data, length: crowded ? 501 : data.length };
        }
        if (path === CAPACITY_PATH) {
            if (capacityGate) await capacityGate;
            const data = inRange(LIMITS, rangeOf(context, "day"), "day");
            return { data, length: data.length };
        }
        return undefined;
    });
}

/** Publishes the pot a limit filter reads, or takes it away again. */
function PlannerPot({ pot }: { pot?: string }) {
    const [setContext] = useDataContextSet("plannerPot");
    const clearContext = useDataContextClear("plannerPot");
    useEffect(() => {
        if (pot) setContext({ _hid: "", pot } as IValues, {} as ISchema);
        else clearContext();
    }, [pot, setContext, clearContext]);
    return null;
}

const contentRequests = (requests: ReadonlyArray<string>, path: string): string[] => requests.filter((request) => request.startsWith(path + "&"));

// ---------- render ----------

const probe: { setQuery?: (patch: Partial<IQuery>) => void; startSelection?: () => void; selected: string[] } = { selected: [] };

/** Reads and writes the atoms of the view inside the provider, they are scoped to it. */
function Probe() {
    probe.setQuery = useSetAtom(setViewQueryAtom);
    const start = useSetAtom(startViewSelectionAtom);
    probe.startSelection = () => start();
    probe.selected = useAtomValue(viewSelectedAtom);
    return null;
}

function renderPlanner(view: IView, server = serve()) {
    const store = createStore();
    const tree = () => <QueryClientProvider client={server.client}>
        <Provider store={store}>
            <SystemLogMessagesProvider>
                <DataContextProvider contextName="root">
                    <ViewProvider configuration={view} requestPath="content/ordermanagement/job">
                        <Probe />
                        <ViewPlanner view={view} />
                    </ViewProvider>
                </DataContextProvider>
            </SystemLogMessagesProvider>
        </Provider>
    </QueryClientProvider>;
    const rendered = render(tree());
    return { server, store, rendered, remount: () => { rendered.unmount(); return render(tree()); } };
}

const dayColumns = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>("[data-planner-day]"));
const dayColumn = (day: string): HTMLElement => {
    const column = document.querySelector<HTMLElement>(`[data-planner-day="${day}"]`);
    if (!column) throw new Error(`no column ${day}`);
    return column;
};
const titlesIn = (element: HTMLElement): string[] => within(element).queryAllByTestId("display").map((node) => node.textContent ?? "");
const bar = (day: string, label: string): HTMLElement => {
    const found = dayColumn(day).querySelector<HTMLElement>(`[data-capacity="${label}"]`);
    if (!found) throw new Error(`no bar ${label}`);
    return found;
};
const barValue = (day: string, label: string): string => bar(day, label).querySelector("[data-value]")?.textContent ?? "";
const cardOf = (title: string): HTMLElement => {
    const card = screen.getByText(title).closest<HTMLElement>("[data-card-hid]");
    if (!card) throw new Error(`no card ${title}`);
    return card;
};
const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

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
    quietByPath.clear();
});

// ---------- specs ----------

describe("ViewPlanner guards", () => {
    it("shows a hint and loads nothing without a date field, a rank field or a card display", async () => {
        for (const planner of [{}, plannerOf({ rankField: undefined }), plannerOf({ dateField: JOB.fields.points }), plannerOf({ cardDisplay: undefined }), plannerOf({ cardDisplay: CARD_DISPLAY._hid })]) {
            const { server } = renderPlanner(viewOf(planner));
            expect(screen.getByText("This planner is not set up yet. It needs a date field, a rank field and a card display.")).toBeTruthy();
            await settle();
            expect(server.requests.filter((request) => request.startsWith("/content/"))).toEqual([]);
            cleanup();
        }
    });

    it("shows a hint and loads nothing with a required date field", async () => {
        const { server } = renderPlanner(viewOf(plannerOf({ dateField: JOB.fields.requiredDay })));
        expect(screen.getByText("The date field of this planner is required. A planner needs an optional date field, so a record can go back to the backlog.")).toBeTruthy();
        await settle();
        expect(server.requests.filter((request) => request.startsWith("/content/"))).toEqual([]);
        expect(dayColumns()).toEqual([]);
    });

    it("waits with a date field until the tenant zone is known, then loads the days of that zone", async () => {
        const server = serve({ dateKey: "plannedAt" });
        const { store } = (() => {
            const created = createStore();
            created.set(tenantZoneTestAtom, undefined);
            const view = viewOf(plannerOf({ dateField: JOB.fields.plannedAt }));
            render(<QueryClientProvider client={server.client}>
                <Provider store={created}>
                    <SystemLogMessagesProvider>
                        <DataContextProvider contextName="root">
                            <ViewProvider configuration={view} requestPath="content/ordermanagement/job">
                                <ViewPlanner view={view} />
                            </ViewProvider>
                        </DataContextProvider>
                    </SystemLogMessagesProvider>
                </Provider>
            </QueryClientProvider>);
            return { store: created };
        })();
        await settle(100);
        expect(contentRequests(server.requests, JOB_PATH)).toEqual([]);
        expect(document.querySelector("[data-planner-waiting]")).toBeTruthy();
        expect(dayColumns()).toEqual([]);

        act(() => store.set(tenantZoneTestAtom, "Europe/Berlin"));
        // 08:00 and 09:00 UTC are Monday in Berlin, in rank order
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]));
        const windowRequest = contentRequests(server.requests, JOB_PATH).find((request) => !request.includes("$exists")) ?? "";
        expect(windowRequest).toMatch(/"plannedAt":\{"\$gte":"\d{4}-\d{2}-\d{2}T/);
    });
});

describe("ViewPlanner layout", () => {
    it("shows whole weeks from the start of this week, with week starts, today and the past", async () => {
        renderPlanner(viewOf(plannerOf()));
        await waitFor(() => expect(dayColumns()).toHaveLength(28));
        expect(dayColumns()[0].getAttribute("data-planner-day")).toBe("2026-11-23");
        expect(dayColumns()[27].getAttribute("data-planner-day")).toBe("2026-12-20");
        expect(dayColumns().filter((column) => column.hasAttribute("data-week-start")).map((column) => column.getAttribute("data-planner-day")))
            .toEqual(["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"]);
        expect(dayColumns().filter((column) => column.hasAttribute("data-today")).map((column) => column.getAttribute("data-planner-day"))).toEqual(["2026-11-25"]);
        expect(dayColumns().filter((column) => column.hasAttribute("data-past")).map((column) => column.getAttribute("data-planner-day"))).toEqual(["2026-11-23", "2026-11-24"]);
        expect(document.querySelector("[data-range]")?.textContent).toContain("2026");
    });

    it("shows a skeleton on every day until the cards are there", async () => {
        const gate = { open: () => undefined as void };
        const windowGate = new Promise<void>((resolve) => { gate.open = resolve; });
        renderPlanner(viewOf(plannerOf()), serve({ windowGate }));
        await waitFor(() => expect(dayColumns()).toHaveLength(28));
        expect(document.querySelectorAll("[data-day-loading]")).toHaveLength(28);
        await act(async () => { gate.open(); });
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]));
        expect(document.querySelectorAll("[data-day-loading]")).toHaveLength(0);
    });

    it("hides the weekends and shows the weeks of the range", async () => {
        renderPlanner(viewOf(plannerOf({ range: { weeks: 2, hideWeekends: true } })));
        await waitFor(() => expect(dayColumns()).toHaveLength(10));
        expect(dayColumns().map((column) => column.getAttribute("data-planner-day"))).not.toContain("2026-11-28");
    });

    it("counts the cards on a hidden weekend on the friday before it, without a card and without the sum", async () => {
        const weekend: IValues[] = [
            { _hid: jobHid(30), title: "S", plannedDay: "2026-11-28", rank: 1, points: 7 },
            { _hid: jobHid(31), title: "U", plannedDay: "2026-11-29", rank: 1, points: 8 },
            // the last weekend of the window, after the last shown day
            { _hid: jobHid(32), title: "V", plannedDay: "2026-12-06", rank: 1, points: 9 },
        ];
        renderPlanner(viewOf(plannerOf({ range: { weeks: 2, hideWeekends: true } })), serve({ jobs: [...JOBS, ...weekend] }));
        await waitFor(() => expect(dayColumn("2026-11-27").querySelector("[data-hidden-count]")?.getAttribute("data-hidden-count")).toBe("2"));
        expect(dayColumn("2026-12-04").querySelector("[data-hidden-count]")?.getAttribute("data-hidden-count")).toBe("1");
        expect(document.querySelectorAll("[data-hidden-count]")).toHaveLength(2);
        expect(screen.queryByText("S")).toBeNull();
        expect(screen.queryByText("U")).toBeNull();
        expect(screen.queryByText("V")).toBeNull();
        expect(barValue("2026-11-27", "People")).toBe("0 / 100");
    });

    it("shows the cards of a day in rank order with the pin marker, and groups at their smallest rank", async () => {
        renderPlanner(viewOf(plannerOf()));
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]));
        expect(cardOf("B").querySelector("[data-pin]")).toBeTruthy();
        expect(cardOf("A").querySelector("[data-pin]")).toBeNull();
        // a record before the window shows nowhere
        expect(screen.queryByText("G")).toBeNull();

        const today = dayColumn("2026-11-25");
        expect(titlesIn(today)).toEqual(["F", "C", "D", "E"]);
        const groups = Array.from(today.querySelectorAll<HTMLElement>("[data-planner-group]"));
        expect(groups.map((group) => group.getAttribute("data-planner-group"))).toEqual(["hp", "epson-4p"]);
        expect(within(groups[1]).getByTestId("group-value").textContent).toBe("epson-4p");
        expect(groups[1].querySelector("[data-group-count]")?.textContent).toBe("(2)");
        // the sum of the first capacity
        expect(groups[1].querySelector("[data-group-sum]")?.textContent).toBe("30");
        expect(within(cardOf("C")).getByTestId("item-actions").textContent).toBe("Show");
    });

    it("collapses a group on every day and remembers it for the view", async () => {
        const { remount } = renderPlanner(viewOf(plannerOf()));
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-25"))).toContain("C"));
        const group = dayColumn("2026-11-25").querySelector<HTMLElement>("[data-planner-group=\"epson-4p\"]");
        fireEvent.click(within(group as HTMLElement).getByRole("button", { name: "Collapse group" }));
        expect(titlesIn(dayColumn("2026-11-25"))).toEqual(["F", "E"]);
        expect(JSON.parse(localStorage.getItem("planner") ?? "{}")).toEqual({ "View.6179165c20b32aa362bfc010": { collapsed: ["epson-4p"] } });

        remount();
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-25"))).toEqual(["F", "E"]));
        const again = dayColumn("2026-11-25").querySelector<HTMLElement>("[data-planner-group=\"epson-4p\"]");
        fireEvent.click(within(again as HTMLElement).getByRole("button", { name: "Open group" }));
        expect(titlesIn(dayColumn("2026-11-25"))).toEqual(["F", "C", "D", "E"]);
    });

    it("shows the backlog with its total and loads more", async () => {
        const { server } = renderPlanner(viewOf(plannerOf()), serve({ backlogTotal: 501 }));
        const backlog = await waitFor(() => {
            const found = document.querySelector<HTMLElement>("[data-planner-backlog]");
            expect(found && titlesIn(found)).toHaveLength(500);
            return found as HTMLElement;
        });
        expect(backlog.querySelector("[data-backlog-total]")?.textContent).toBe("(501)");
        fireEvent.click(within(backlog).getByRole("button", { name: "Load more" }));
        await waitFor(() => expect(titlesIn(backlog)).toHaveLength(501));
        expect(contentRequests(server.requests, JOB_PATH).some((request) => request.includes("skip=500"))).toBe(true);
        expect(within(backlog).queryByRole("button", { name: "Load more" })).toBeNull();
    });

    it("shows a skeleton only in the backlog while only the backlog loads", async () => {
        let release = (): void => undefined;
        const backlogGate = new Promise<void>((resolve) => { release = resolve; });
        renderPlanner(viewOf(plannerOf()), serve({ backlogGate }));
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]));
        const backlog = document.querySelector<HTMLElement>("[data-planner-backlog]") as HTMLElement;
        expect(document.querySelectorAll("[data-day-loading]")).toHaveLength(0);
        expect(backlog.querySelector("[data-backlog-loading]")).not.toBeNull();

        await act(async () => { release(); });
        await waitFor(() => expect(titlesIn(backlog)).toEqual(["X", "Y"]));
        expect(backlog.querySelector("[data-backlog-loading]")).toBeNull();
    });

    it("shows no skeleton in an empty backlog while only the days load", async () => {
        let release = (): void => undefined;
        const windowGate = new Promise<void>((resolve) => { release = resolve; });
        renderPlanner(viewOf(plannerOf()), serve({ backlogTotal: 0, windowGate }));
        await waitFor(() => expect(document.querySelectorAll("[data-day-loading]")).toHaveLength(28));
        const backlog = await waitFor(() => {
            const found = document.querySelector<HTMLElement>("[data-planner-backlog]");
            expect(found?.querySelector("[data-backlog-total]")?.textContent).toBe("(0)");
            return found as HTMLElement;
        });
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(document.querySelectorAll("[data-day-loading]")).toHaveLength(28);
        expect(backlog.querySelector("[data-backlog-loading]")).toBeNull();

        await act(async () => { release(); });
        await waitFor(() => expect(document.querySelectorAll("[data-day-loading]")).toHaveLength(0));
    });

    it("shows no skeleton on the days while the backlog loads more", async () => {
        let release = (): void => undefined;
        const morePagesGate = new Promise<void>((resolve) => { release = resolve; });
        renderPlanner(viewOf(plannerOf()), serve({ backlogTotal: 501, morePagesGate }));
        const backlog = await waitFor(() => {
            const found = document.querySelector<HTMLElement>("[data-planner-backlog]");
            expect(found && titlesIn(found)).toHaveLength(500);
            return found as HTMLElement;
        });
        expect(document.querySelectorAll("[data-day-loading]")).toHaveLength(0);

        fireEvent.click(within(backlog).getByRole("button", { name: "Load more" }));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(titlesIn(backlog)).toHaveLength(500);
        expect(document.querySelectorAll("[data-day-loading]")).toHaveLength(0);
        expect(backlog.querySelector("[data-backlog-total]")?.textContent).toBe("(501)");

        await act(async () => { release(); });
        await waitFor(() => expect(titlesIn(backlog)).toHaveLength(501));
    });

    it("populates a reference group field with the cards", async () => {
        const { server } = renderPlanner(viewOf(plannerOf({ groupField: JOB.fields.customer })));
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]));
        const requests = contentRequests(server.requests, JOB_PATH);
        expect(requests.length).toBeGreaterThan(1);
        for (const request of requests) expect(request.split("&")).toContain("populate=customer");
    });

    it("populates nothing for a text group field", async () => {
        const { server } = renderPlanner(viewOf(plannerOf()));
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]));
        expect(contentRequests(server.requests, JOB_PATH).some((request) => request.includes("populate="))).toBe(false);
    });

    it("has no backlog column when the backlog is off", async () => {
        renderPlanner(viewOf(plannerOf({ backlog: { enabled: false } })));
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]));
        expect(document.querySelector("[data-planner-backlog]")).toBeNull();
    });

    it("shows a hint on a day with more records than one request returns", async () => {
        renderPlanner(viewOf(plannerOf()), serve({ crowdedDay: "2026-11-24" }));
        await waitFor(() => expect(dayColumn("2026-11-24").querySelector("[data-overflow]")).toBeTruthy());
        expect(document.querySelectorAll("[data-overflow]")).toHaveLength(1);
    });
});

describe("ViewPlanner capacities", () => {
    it("shows one bar per capacity: red over the limit, the summed limit records, only the sum without a limit", async () => {
        const gate = { open: () => undefined as void };
        const capacityGate = new Promise<void>((resolve) => { gate.open = resolve; });
        renderPlanner(viewOf(plannerOf()), serve({ capacityGate }));
        await waitFor(() => expect(barValue("2026-11-23", "People")).toBe("110 / 100"));
        expect(bar("2026-11-23", "People").hasAttribute("data-over")).toBe(true);
        // the fill stops at the end of the bar
        expect(bar("2026-11-23", "People").querySelector<HTMLElement>("[class*=barFill]")?.style.width).toBe("100%");
        expect(barValue("2026-11-23", "Free")).toBe("110");
        expect(bar("2026-11-23", "Free").querySelector("[class*=barFill]")).toBeNull();
        // the limit records are not there yet
        expect(bar("2026-11-23", "Machine").hasAttribute("data-loading")).toBe(true);

        await act(async () => { gate.open(); });
        await waitFor(() => expect(barValue("2026-11-23", "Machine")).toBe("110 / 120"));
        expect(bar("2026-11-23", "Machine").hasAttribute("data-over")).toBe(false);
        expect(bar("2026-11-23", "Machine").hasAttribute("data-loading")).toBe(false);
        // a day without a limit record shows only its sum
        expect(barValue("2026-11-24", "Machine")).toBe("0");
        expect(barValue("2026-11-24", "People")).toBe("0 / 100");
        expect(bar("2026-11-24", "People").hasAttribute("data-over")).toBe(false);
    });

    it("loads the limits with the filter of the limit, in the window of the planner", async () => {
        const { server } = renderPlanner(viewOf(plannerOf()));
        await waitFor(() => expect(barValue("2026-11-23", "Machine")).toBe("110 / 120"));
        const requests = contentRequests(server.requests, CAPACITY_PATH);
        expect(requests.length).toBeGreaterThan(0);
        for (const request of requests) expect(request).toContain("\"pot\":{\"$eq\":\"machine\"}");
    });

    it("shows only the sum when the user may not read the limit entity", async () => {
        renderPlanner(viewOf(plannerOf()), serve({ forbidden: [CAPACITY_PATH] }));
        await waitFor(() => expect(barValue("2026-11-23", "Machine")).toBe("110"));
        expect(bar("2026-11-23", "Machine").hasAttribute("data-loading")).toBe(false);
        expect(barValue("2026-11-23", "People")).toBe("110 / 100");
        // a missing right is no failure
        expect(screen.queryByText("The limits of Machine could not be loaded.")).toBeNull();
        // the 403 is expected, so it stays out of the system log and is not asked again
        expect(quietByPath.get(CAPACITY_PATH)?.every((statuses) => statuses?.includes(403))).toBe(true);
        expect(quietByPath.get(JOB_PATH)?.every((statuses) => statuses?.includes(403))).toBe(true);
    });

    it("loads the days and the limits of dateOnly fields before the tenant zone is known", async () => {
        const server = serve();
        const store = createStore();
        store.set(tenantZoneTestAtom, undefined);
        const view = viewOf(plannerOf());
        render(<QueryClientProvider client={server.client}>
            <Provider store={store}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <ViewProvider configuration={view} requestPath="content/ordermanagement/job">
                            <ViewPlanner view={view} />
                        </ViewProvider>
                    </DataContextProvider>
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>);
        await waitFor(() => expect(barValue("2026-11-23", "Machine")).toBe("110 / 120"));
        expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]);
    });

    it("marks the bars while a search text or a live filter is active", async () => {
        renderPlanner(viewOf(plannerOf()));
        await waitFor(() => expect(barValue("2026-11-23", "People")).toBe("110 / 100"));
        expect(bar("2026-11-23", "People").hasAttribute("data-filtered")).toBe(false);
        act(() => probe.setQuery?.({ q: "B" }));
        await waitFor(() => expect(bar("2026-11-23", "People").hasAttribute("data-filtered")).toBe(true));
        expect(bar("2026-11-23", "People").querySelector("[data-filter-mark]")).toBeTruthy();
        act(() => probe.setQuery?.({ q: undefined, filter: { _hid: "", fields: { title: { $eq: "B" } } } }));
        await waitFor(() => expect(bar("2026-11-23", "Machine").hasAttribute("data-filtered")).toBe(true));
        act(() => probe.setQuery?.({ filter: undefined }));
        await waitFor(() => expect(bar("2026-11-23", "Machine").hasAttribute("data-filtered")).toBe(false));
    });
    it("waits with a date field of the limit entity until the tenant zone is known, also when the days do not wait", async () => {
        const server = serve();
        const store = createStore();
        store.set(tenantZoneTestAtom, undefined);
        const machine = { key: "machine", label: "Machine", sumField: JOB.fields.points, limit: { fromEntity: { entity: CAPACITY_AT, dateField: CAPACITY_AT.fields.at, valueField: CAPACITY_AT.fields.points, filter: MACHINE_TEXT } } };
        const view = viewOf(plannerOf({ capacities: [machine] }));
        render(<QueryClientProvider client={server.client}>
            <Provider store={store}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <ViewProvider configuration={view} requestPath="content/ordermanagement/job">
                            <ViewPlanner view={view} />
                        </ViewProvider>
                    </DataContextProvider>
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>);
        // the dateOnly days load with the display zone, the limits wait
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]));
        await settle(100);
        expect(contentRequests(server.requests, CAPACITY_PATH)).toEqual([]);
        expect(bar("2026-11-23", "Machine").hasAttribute("data-loading")).toBe(true);

        act(() => store.set(tenantZoneTestAtom, "America/New_York"));
        await waitFor(() => expect(contentRequests(server.requests, CAPACITY_PATH).length).toBeGreaterThan(0));
        for (const request of contentRequests(server.requests, CAPACITY_PATH)) expect(request).toMatch(/"at":\{"\$gte":"\d{4}-\d{2}-\d{2}T/);
        await waitFor(() => expect(bar("2026-11-23", "Machine").hasAttribute("data-loading")).toBe(false));
    });

    it("ends the skeleton and says so when the filter of a limit waits for a value that does not come", async () => {
        const waiting = JSON.stringify({ _hid: "", fields: { pot: { $eq: "{{context(plannerMissing:/pot;defaultValue:Could not resolve plannerMissing:/pot )}}" } } });
        const machine = { key: "machine", label: "Machine", sumField: JOB.fields.points, limit: { fromEntity: { entity: CAPACITY, dateField: CAPACITY.fields.day, valueField: CAPACITY.fields.points, filter: waiting } } };
        const { server } = renderPlanner(viewOf(plannerOf({ capacities: [{ key: "people", label: "People", sumField: JOB.fields.points, limit: { value: 100 } }, machine] })));
        await waitFor(() => expect(barValue("2026-11-23", "People")).toBe("110 / 100"));
        expect(bar("2026-11-23", "Machine").hasAttribute("data-loading")).toBe(true);
        expect(screen.queryByText("The limits of Machine could not be loaded.")).toBeNull();
        // past the grace period of the context wait
        await waitFor(() => expect(bar("2026-11-23", "Machine").hasAttribute("data-loading")).toBe(false), { timeout: 3000 });
        expect(barValue("2026-11-23", "Machine")).toBe("110");
        expect(screen.getByText("The limits of Machine could not be loaded.")).toBeTruthy();
        expect(contentRequests(server.requests, CAPACITY_PATH)).toEqual([]);
    });

    it("drops the loaded limits when the filter of a limit later waits for good", async () => {
        const waiting = JSON.stringify({ _hid: "", fields: { pot: { $eq: "{{context(plannerPot:/pot;defaultValue:Could not resolve plannerPot:/pot )}}" } } });
        const machine = { key: "machine", label: "Machine", sumField: JOB.fields.points, limit: { fromEntity: { entity: CAPACITY, dateField: CAPACITY.fields.day, valueField: CAPACITY.fields.points, filter: waiting } } };
        const view = viewOf(plannerOf({ capacities: [machine] }));
        const server = serve();
        const store = createStore();
        const tree = (pot?: string) => <QueryClientProvider client={server.client}>
            <Provider store={store}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <PlannerPot pot={pot} />
                        <ViewProvider configuration={view} requestPath="content/ordermanagement/job">
                            <ViewPlanner view={view} />
                        </ViewProvider>
                    </DataContextProvider>
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>;
        const rendered = render(tree("machine"));
        await waitFor(() => expect(barValue("2026-11-23", "Machine")).toBe("110 / 120"));

        rendered.rerender(tree(undefined));
        await waitFor(() => expect(screen.getByText("The limits of Machine could not be loaded.")).toBeTruthy(), { timeout: 3000 });
        expect(barValue("2026-11-23", "Machine")).toBe("110");
    });

    it("says so inline when the limits could not be loaded, the bar shows only the sum", async () => {
        const server = serve({ failing: [CAPACITY_PATH] });
        // a 500 is retried, without a wait here
        server.client.setDefaultOptions({ queries: { ...server.client.getDefaultOptions().queries, retryDelay: 0 } });
        renderPlanner(viewOf(plannerOf()), server);
        await waitFor(() => expect(screen.getByText("The limits of Machine could not be loaded.")).toBeTruthy());
        expect(bar("2026-11-23", "Machine").hasAttribute("data-loading")).toBe(false);
        expect(barValue("2026-11-23", "Machine")).toBe("110");
        expect(barValue("2026-11-23", "People")).toBe("110 / 100");
    });
});

describe("ViewPlanner navigation", () => {
    it("moves the window by a week, back to today and to a date, and remembers the start", async () => {
        renderPlanner(viewOf(plannerOf()));
        await waitFor(() => expect(dayColumns()[0]?.getAttribute("data-planner-day")).toBe("2026-11-23"));

        fireEvent.click(screen.getByRole("button", { name: "Next week" }));
        await waitFor(() => expect(dayColumns()[0].getAttribute("data-planner-day")).toBe("2026-11-30"));
        expect(JSON.parse(localStorage.getItem("planner") ?? "{}")["View.6179165c20b32aa362bfc010"]).toEqual({ start: "2026-11-30" });

        fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
        fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
        await waitFor(() => expect(dayColumns()[0].getAttribute("data-planner-day")).toBe("2026-11-16"));

        fireEvent.click(screen.getByRole("button", { name: "Today" }));
        await waitFor(() => expect(dayColumns()[0].getAttribute("data-planner-day")).toBe("2026-11-23"));
        expect(JSON.parse(localStorage.getItem("planner") ?? "{}")["View.6179165c20b32aa362bfc010"]).toEqual({});

        fireEvent.change(screen.getByTestId("jump"), { target: { value: "2027-01-06" } });
        await waitFor(() => expect(dayColumns()[0].getAttribute("data-planner-day")).toBe("2027-01-04"));
    });

    it("starts at the stored start of the view", async () => {
        localStorage.setItem("planner", JSON.stringify({ "View.6179165c20b32aa362bfc010": { start: "2026-12-09" } }));
        renderPlanner(viewOf(plannerOf()));
        await waitFor(() => expect(dayColumns()[0]?.getAttribute("data-planner-day")).toBe("2026-12-07"));
        expect(document.querySelector("[data-today]")).toBeNull();
    });
});

describe("ViewPlanner rail and selection", () => {
    it("opens a clicked card in the record rail with the edit form and the item actions, and a filter change closes it", async () => {
        renderPlanner(viewOf(plannerOf()));
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]));
        expect(screen.getByTestId("strip").getAttribute("data-form")).toBe(EDIT_FORM._hid);
        expect(screen.queryByTestId("rail")).toBeNull();

        fireEvent.click(cardOf("B"), { detail: 1 });
        const rail = screen.getByTestId("rail");
        expect(rail.getAttribute("data-content-id")).toBe(jobHid(2));
        expect(rail.getAttribute("data-form")).toBe(EDIT_FORM._hid);
        expect(rail.getAttribute("data-actions")).toBe("Show");
        expect(rail.getAttribute("data-target")).toBe("yes");
        expect(cardOf("B").hasAttribute("data-selected")).toBe(true);

        fireEvent.click(cardOf("B"), { detail: 1 });
        expect(screen.queryByTestId("rail")).toBeNull();

        // a click on a link inside the card is the link's own
        fireEvent.click(within(cardOf("A")).getByTestId("card-link"), { detail: 1 });
        expect(screen.queryByTestId("rail")).toBeNull();

        fireEvent.click(cardOf("A"), { detail: 1 });
        expect(screen.getByTestId("rail").getAttribute("data-content-id")).toBe(jobHid(1));
        act(() => probe.setQuery?.({ filter: { _hid: "", fields: { title: { $eq: "A" } } } }));
        await waitFor(() => expect(screen.queryByTestId("rail")).toBeNull());
        expect(screen.getByTestId("strip")).toBeTruthy();
    });

    it("offers no selection without bulk operations or with hidden actions", async () => {
        renderPlanner(viewOf(plannerOf()));
        await waitFor(() => expect(screen.getByRole("button", { name: "Select multiple" })).toBeTruthy());
        cleanup();
        renderPlanner(viewOf(plannerOf({ settings: { disableBulkOperations: true } })));
        await waitFor(() => expect(dayColumns()).toHaveLength(28));
        expect(screen.queryByRole("button", { name: "Select multiple" })).toBeNull();
        cleanup();
        const view = viewOf(plannerOf());
        const server = serve();
        render(<QueryClientProvider client={server.client}>
            <Provider store={createStore()}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <ViewProvider configuration={view} requestPath="content/ordermanagement/job">
                            <ViewPlanner view={view} disableActions />
                        </ViewProvider>
                    </DataContextProvider>
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>);
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]));
        expect(screen.queryByRole("button", { name: "Select multiple" })).toBeNull();
        expect(screen.queryAllByTestId("item-actions")).toEqual([]);
    });

    it("has no rail without an edit form, a click opens the first item action as a page", async () => {
        // an edit form given only as a hid is not loaded, so it counts as no form
        for (const editForm of [undefined, EDIT_FORM._hid]) {
            navigate.go.mockClear();
            renderPlanner(viewOf(plannerOf({ editForm })));
            await waitFor(() => expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]));
            expect(screen.queryByTestId("strip")).toBeNull();
            fireEvent.click(cardOf("A"), { detail: 1 });
            expect(screen.queryByTestId("rail")).toBeNull();
            expect(navigate.go).toHaveBeenCalledWith(SHOW, { _hid: jobHid(1) });
            cleanup();
        }
    });

    it("selects the shown cards with 'select all on this page' and offers no 'select more'", async () => {
        renderPlanner(viewOf(plannerOf()));
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-25"))).toHaveLength(4));
        await waitFor(() => expect(titlesIn(document.querySelector("[data-planner-backlog]") as HTMLElement)).toEqual(["X", "Y"]));
        act(() => probe.startSelection?.());
        // one selected card in selection mode opens no rail
        fireEvent.click(cardOf("A"), { detail: 1 });
        expect(probe.selected).toEqual([jobHid(1)]);
        expect(screen.queryByTestId("rail")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Select all on this page" }));
        expect([...probe.selected].sort()).toEqual([1, 2, 3, 4, 5, 6, 20, 21].map(jobHid).sort());
        expect(screen.queryByRole("button", { name: /^Select \d+ more$/ })).toBeNull();
        // in selection mode a click toggles and opens no rail
        fireEvent.click(cardOf("A"), { detail: 1 });
        expect(probe.selected).not.toContain(jobHid(1));
        expect(probe.selected).toHaveLength(7);
        expect(screen.queryByTestId("rail")).toBeNull();
    });
});

describe("ViewPlanner errors", () => {
    it("says so inline when the user may not read the records", async () => {
        renderPlanner(viewOf(plannerOf()), serve({ forbidden: [JOB_PATH] }));
        await waitFor(() => expect(screen.getByText("You may not see the records of this planner.")).toBeTruthy());
    });

    it("says so inline when the records could not be loaded", async () => {
        const server = serve({ failing: [JOB_PATH] });
        // a 500 is retried, without a wait here
        server.client.setDefaultOptions({ queries: { ...server.client.getDefaultOptions().queries, retryDelay: 0 } });
        renderPlanner(viewOf(plannerOf()), server);
        await waitFor(() => expect(screen.getByText("The records could not be loaded.")).toBeTruthy());
    });
});
