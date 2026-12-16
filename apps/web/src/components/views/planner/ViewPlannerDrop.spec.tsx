import type { QueryFunctionContext } from "@tanstack/react-query";
import type { DndContextProps, DragEndEvent, DragMoveEvent, DragStartEvent } from "@dnd-kit/core";
import type { IEntity, IField, IFilter, IFilterFields, IForm, IMenu, IValues, IView, IViewPlanner } from "herp-types";
import type { ReactNode } from "react";
import type { FakeSocketListener } from "../../../../test/util/contentPathServer";
import type { PlannerDragData, PlannerDropData } from "./insertionIndex";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore, useAtomValue, useSetAtom } from "jotai";
import axios from "axios";
import { BUNDLE_LIST, ORDERMANAGEMENT_HID, contentEvent, deferred, emitEvents, servePaths } from "../../../../test/util/contentPathServer";

/**
 * @file Tests a drop in the planner inside the real view provider, with a fake server whose records
 * change with the PUTs. A drop is handed to the dnd context as a synthetic drag end, and the
 * entries have fake rects (80 px high, 20 px apart), so the middle-Y rule picks the place. A drop
 * writes exactly one PUT with only the changed fields to the content path of the record. The card
 * shows on its new place at once and stays there until a load shows it. A refused PUT, a 200 that
 * still has the old value and a 404 take the card back and show an inline hint. A group drop
 * writes its cards one after another and stops at the first failure. While own writes run, the
 * live loads only mark that a load is wanted, and one load follows the last write. A view without
 * actions has no drag handle, and neither has a planner whose save path is not known yet or the
 * read-only preview of the view designer, which also writes no rank numbers. The place
 * comes from the pointer of the collision check, because the delta of dnd-kit also holds the scroll
 * of the days. A backlog with its own sort shows no insertion line. A moving insertion line does not
 * render the cards again.
 *
 * Real pointer drags (the sensor of dnd-kit, rects with columns): the whole card drags, not only its
 * grip. A drag from the backlog body onto a day writes one PUT. A plain click opens the rail and
 * starts no drag. A press on the ⋮ menu and a middle press start no drag. On touch only the grip
 * drags, the body scrolls the page. A group drags by its header, its collapse button does not. In
 * selection mode a card does not drag and a click still toggles it. While the pointer moves over the
 * days, no card renders again (only the drag overlay), because a card does not read the contexts of
 * dnd-kit.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());
const dnd = vi.hoisted(() => ({ props: undefined as DndContextProps | undefined }));
// The tab navigation, so a test sees a new tab. The titles of the displays in the order they rendered.
const nav = vi.hoisted(() => ({ go: vi.fn(), openInNewTab: vi.fn() }));
const displays = vi.hoisted(() => ({ rendered: [] as string[] }));
const translate = vi.hoisted(() => (text: string, values?: Record<string, unknown>): string =>
    Object.entries(values ?? {}).reduce((result, [key, value]) => result.replace(key, String(value)), text));

// The real dnd context, the test keeps its handlers to send a synthetic drag.
vi.mock("@dnd-kit/core", async (importOriginal) => {
    const original = await importOriginal<typeof import("@dnd-kit/core")>();
    return {
        ...original,
        DndContext: (props: DndContextProps) => {
            dnd.props = props;
            return <original.DndContext {...props} />;
        },
    };
});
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
vi.mock("../../../app/tabs/useTabNavigate", () => ({ default: () => nav }));
vi.mock("../../../utils/displayTimeZone", () => ({
    useTenantTimeZone: () => "Europe/Berlin",
    useDisplayTimeZone: () => "Europe/Berlin",
}));
vi.mock("../../displays/Display", () => ({
    default: ({ values }: { values?: IValues }) => {
        displays.rendered.push(String(values?.title ?? ""));
        return <span data-testid="display">{String(values?.title ?? "")}</span>;
    },
}));
vi.mock("../../fields/FieldDisplay", () => ({
    default: ({ value }: { value: unknown }) => <span data-testid="group-value">{String(value)}</span>,
}));
vi.mock("../kanban/ViewKanbanItemActions", () => ({
    default: ({ actions }: { actions?: IMenu[] }) => <button type="button" data-testid="item-actions">{(actions ?? []).map((action) => action.label).join(",")}</button>,
}));
vi.mock("../viewFilter/ViewFilter", () => ({
    default: ({ filterAddons }: { filterAddons?: ReactNode }) => <div data-testid="filter-bar">{filterAddons}</div>,
}));
vi.mock("../../bulkOperations/ViewBulkActions", () => ({ default: () => null }));
vi.mock("../recordRail/RecordRail", () => ({ default: ({ readOnly }: { readOnly?: boolean }) => <div data-testid="rail" data-read-only={String(!!readOnly)} /> }));
vi.mock("../recordRail/RecordRailStrip", () => ({ default: () => <div data-testid="strip" /> }));

const { DataContextProvider } = await import("../../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../../systemLogMessages/SystemLogMessagesContext");
const { ViewProvider, startViewSelectionAtom, viewSelectedAtom } = await import("../ViewContext");
const { default: ViewPlanner } = await import("./ViewPlanner");

// ---------- configuration ----------

const JOB_PATH = "/content/ordermanagement/job";
const jobHid = (n: number): string => `Content__ordermanagement__job.6179165c20b32aa362b${n.toString(16).padStart(5, "0")}`;
const field = (hid: string, name: string, fieldType: string, optional = false): IField => ({ _hid: hid, name, fieldType, optional } as unknown as IField);

const JOB: IEntity = {
    _hid: "Entity.6179165c20b32aa362bfc001", type: "entity", bundle: ORDERMANAGEMENT_HID, name: "job", label: "Job",
    fields: {
        plannedDay: field("Field__dateOnly.6179165c20b32aa362bfc101", "jobPlannedDay", "dateOnly", true),
        rank: field("Field__number.6179165c20b32aa362bfc104", "jobRank", "number"),
        pinned: field("Field__boolean.6179165c20b32aa362bfc105", "jobPinned", "boolean", true),
        machine: field("Field__string.6179165c20b32aa362bfc106", "jobMachine", "string", true),
        title: field("Field__string.6179165c20b32aa362bfc108", "jobTitle", "string", true),
    },
} as unknown as IEntity;

const EDIT_FORM = { _hid: "Form.6179165c20b32aa362bfc004", type: "form", name: "job", entity: JOB, layouts: [] } as unknown as IForm;
const CARD_DISPLAY = { _hid: "Display.6179165c20b32aa362bfc007", type: "display", name: "jobCard", layouts: [] };
const PLANNER = {
    dateField: JOB.fields.plannedDay,
    rankField: JOB.fields.rank,
    pinField: JOB.fields.pinned,
    groupField: JOB.fields.machine,
    cardDisplay: CARD_DISPLAY,
    editForm: EDIT_FORM,
} as unknown as IViewPlanner;
const VIEW = {
    _hid: "View.6179165c20b32aa362bfc010", type: "view", bundle: ORDERMANAGEMENT_HID, name: "plan", label: "Plan",
    entity: JOB, viewType: { planner: PLANNER },
} as unknown as IView;

// Monday 23: B (rank 1, pinned), A (rank 2). Wednesday 25: the group hp [F], the group epson
// [C, D, H] and E between them by rank.
const JOBS: IValues[] = [
    { _hid: jobHid(1), title: "A", plannedDay: "2026-11-23", rank: 2 },
    { _hid: jobHid(2), title: "B", plannedDay: "2026-11-23", rank: 1, pinned: true },
    { _hid: jobHid(3), title: "C", plannedDay: "2026-11-25", rank: 3, machine: "epson" },
    { _hid: jobHid(4), title: "D", plannedDay: "2026-11-25", rank: 5, machine: "epson" },
    { _hid: jobHid(5), title: "E", plannedDay: "2026-11-25", rank: 4 },
    { _hid: jobHid(6), title: "F", plannedDay: "2026-11-25", rank: 1, machine: "hp" },
    { _hid: jobHid(8), title: "H", plannedDay: "2026-11-25", rank: 6, machine: "epson" },
    // Thursday: two cards with the same rank, as two writers can leave them
    { _hid: jobHid(9), title: "P", plannedDay: "2026-11-26", rank: 5 },
    { _hid: jobHid(10), title: "Q", plannedDay: "2026-11-26", rank: 5 },
];
const BACKLOG: IValues[] = [{ _hid: jobHid(20), title: "X", rank: 1 }, { _hid: jobHid(21), title: "Y", rank: 2 }];

// ---------- fake server with records that change ----------

const db = new Map<string, IValues>();

const partOf = (context: QueryFunctionContext, prefix: string): string | undefined =>
    context.queryKey.map(String).find((part) => part.startsWith(prefix))?.slice(prefix.length);

/** The fake server. `bundles` lets the bundle list wait, so the save path is not known yet. */
function serve(bundles?: Promise<unknown>) {
    return servePaths(async (path, context) => {
        if (path === "/bundles") return bundles ?? BUNDLE_LIST;
        if (path !== JOB_PATH) return undefined;
        const records = [...db.values()];
        if (String(partOf(context, "filter=")).includes("$exists")) {
            const data = records.filter((record) => !record.plannedDay).sort((a, b) => Number(a.rank) - Number(b.rank));
            return { data, length: data.length };
        }
        const filter = JSON.parse(partOf(context, "filter=") ?? "null") as IFilter | null;
        const branches = (filter?.fields.$and ?? []) as IFilterFields[];
        const range = branches[branches.length - 1]?.plannedDay as { $gte: string; $lt: string } | undefined;
        const data = range ? records.filter((record) => typeof record.plannedDay === "string" && record.plannedDay >= range.$gte && record.plannedDay < range.$lt) : [];
        return { data, length: data.length };
    });
}

/** Saves a PUT like the api: null empties a field, the answer is the saved record. */
function save(url: string, patch: Record<string, unknown>): { data: IValues } {
    const hid = url.split("/").pop() ?? "";
    const next: IValues = { ...(db.get(hid) as IValues) };
    for (const [key, value] of Object.entries(patch)) {
        if (value === null) delete next[key];
        else next[key] = value;
    }
    db.set(hid, next);
    return { data: next };
}

/** The PUTs to content, without the posts of missing translations. */
const contentPuts = (calls: ReadonlyArray<ReadonlyArray<unknown>>) => calls.filter(([url]) => String(url).includes("/content/"));
const echo = (hid: string) => emitEvents(socket, contentEvent("update", hid, "ordermanagement", "job"));

// ---------- render ----------

const probe: { startSelection?: () => void; selected: string[] } = { selected: [] };

/** Starts the selection mode and reads the selection inside the view provider, its atoms are scoped to it. */
function Probe() {
    const start = useSetAtom(startViewSelectionAtom);
    probe.startSelection = () => start();
    probe.selected = useAtomValue(viewSelectedAtom);
    return null;
}

function renderPlanner(view: IView = VIEW, disableActions = false, bundles?: Promise<unknown>, readOnly = false) {
    const server = serve(bundles);
    render(<QueryClientProvider client={server.client}>
        <Provider store={createStore()}>
            <SystemLogMessagesProvider>
                <DataContextProvider contextName="root">
                    <ViewProvider configuration={view} requestPath="content/ordermanagement/job">
                        <Probe />
                        <ViewPlanner view={view} disableActions={disableActions} {...(readOnly ? { readOnly } : {})} />
                    </ViewProvider>
                </DataContextProvider>
            </SystemLogMessagesProvider>
        </Provider>
    </QueryClientProvider>);
    return server;
}

const dayColumn = (day: string): HTMLElement => {
    const column = document.querySelector<HTMLElement>(`[data-planner-day="${day}"]`);
    if (!column) throw new Error(`no column ${day}`);
    return column;
};
const backlogColumn = (): HTMLElement => {
    const column = document.querySelector<HTMLElement>("[data-planner-backlog]");
    if (!column) throw new Error("no backlog");
    return column;
};
const titlesIn = (element: HTMLElement): string[] => within(element).queryAllByTestId("display").map((node) => node.textContent ?? "");
const hidOf = (title: string): string => String(JOBS.concat(BACKLOG).find((job) => job.title === title)?._hid);
const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const isBacklog = (request: string): boolean => request.includes("$exists");
const jobRequests = (requests: ReadonlyArray<string>): string[] => requests.filter((request) => request.startsWith(JOB_PATH + "&"));

/**
 * Drags and drops with synthetic dnd-kit events. `pointerY` is in the fake rects of the target list:
 * entry i lies from i * 100 to i * 100 + 80.
 */
function drop(drag: PlannerDragData, target: PlannerDropData, pointerY: number): void {
    const active = { id: `drag:${drag.hids.join(",")}`, data: { current: drag }, rect: { current: { initial: null, translated: null } } };
    act(() => dnd.props?.onDragStart?.({ active, activatorEvent: new MouseEvent("pointerdown") } as unknown as DragStartEvent));
    act(() => dnd.props?.onDragEnd?.({
        active,
        over: { id: "target", data: { current: target }, rect: { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }, disabled: false },
        // the pointer went down 100 px above and moved down to the drop
        activatorEvent: { clientY: pointerY - 100 } as unknown as Event,
        delta: { x: 0, y: 100 },
        collisions: null,
    } as unknown as DragEndEvent));
}

/** Starts a drag and moves it over a target, without a drop. `pointerY` is as in drop. */
function move(drag: PlannerDragData, target: PlannerDropData, pointerY: number): void {
    const active = { id: `drag:${drag.hids.join(",")}`, data: { current: drag }, rect: { current: { initial: null, translated: null } } };
    if (!document.querySelector("[data-dragging]")) {
        act(() => dnd.props?.onDragStart?.({ active, activatorEvent: new MouseEvent("pointerdown") } as unknown as DragStartEvent));
    }
    act(() => dnd.props?.onDragMove?.({
        active,
        over: { id: "target", data: { current: target }, rect: { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }, disabled: false },
        activatorEvent: { clientY: pointerY - 100 } as unknown as Event,
        delta: { x: 0, y: 100 },
        collisions: null,
    } as unknown as DragMoveEvent));
}

/** Fake rects: an entry is 80 px high, 20 px below the entry before it in its list. */
function fakeRects(): void {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function rectOf(this: HTMLElement) {
        const list = this.parentElement?.closest("[data-planner-list]");
        const entries = list
            ? Array.from(list.querySelectorAll("[data-planner-entry]")).filter((entry) => entry.parentElement?.closest("[data-planner-list]") === list)
            : [];
        const index = Math.max(0, entries.indexOf(this));
        return { top: index * 100, bottom: index * 100 + 80, left: 0, right: 200, width: 200, height: 80, x: 0, y: index * 100, toJSON: () => ({}) } as DOMRect;
    });
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-25T10:00:00.000Z"));
    socket.clear();
    db.clear();
    for (const record of [...JOBS, ...BACKLOG]) db.set(String(record._hid), { ...record });
    dnd.props = undefined;
    displays.rendered = [];
    probe.selected = [];
    nav.go.mockClear();
    nav.openInNewTab.mockClear();
    fakeRects();
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
});

async function ready(): Promise<void> {
    await waitFor(() => expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]));
    await waitFor(() => expect(titlesIn(backlogColumn())).toEqual(["X", "Y"]));
    await settle();
}

// ---------- specs ----------

describe("planner drop", () => {
    it("writes exactly one PUT with the day, the pin and the rank between the neighbours, and the card moves at once", async () => {
        const answer = deferred<{ data: IValues }>();
        const put = vi.spyOn(axios, "put").mockImplementation((url: string, body?: unknown) => {
            const saved = save(url, body as Record<string, unknown>);
            return answer.promise.then(() => saved);
        });
        renderPlanner();
        await ready();

        // Wednesday shows hp [F] (0-80), epson [C, D, H] (100-180), E (200-280). 190 is after epson.
        drop({ type: "card", hids: [hidOf("A")] }, { type: "day", day: "2026-11-25" }, 190);
        expect(contentPuts(put.mock.calls)).toEqual([[`/api${JOB_PATH}/${hidOf("A")}`, { plannedDay: "2026-11-25", pinned: true, rank: 3.5 }]]);
        expect(titlesIn(dayColumn("2026-11-25"))).toEqual(["F", "C", "D", "H", "A", "E"]);
        expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B"]);

        await act(async () => { answer.resolve({ data: { _hid: hidOf("A") } }); });
        echo(hidOf("A"));
        await settle(100);
        expect(contentPuts(put.mock.calls)).toHaveLength(1);
        expect(titlesIn(dayColumn("2026-11-25"))).toEqual(["F", "C", "D", "H", "A", "E"]);
        expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B"]);
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("keeps the card on its new place until a load shows it, also when the answer comes late", async () => {
        const answer = deferred<{ data: IValues }>();
        vi.spyOn(axios, "put").mockImplementation((url: string, body?: unknown) => answer.promise.then(() => save(url, body as Record<string, unknown>)));
        const server = renderPlanner();
        await ready();
        const before = server.requests.length;

        drop({ type: "card", hids: [hidOf("A")] }, { type: "day", day: "2026-11-24" }, 0);
        // a live load before the answer (the echo comes first) must not take the card back
        echo(hidOf("A"));
        await settle(100);
        expect(server.requests.length).toBe(before);
        expect(titlesIn(dayColumn("2026-11-24"))).toEqual(["A"]);

        await act(async () => { answer.resolve({ data: { _hid: hidOf("A") } }); });
        await waitFor(() => expect(server.requests.length).toBeGreaterThan(before));
        await settle(100);
        expect(titlesIn(dayColumn("2026-11-24"))).toEqual(["A"]);
        expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B"]);
    });

    it("holds the live loads while own writes run and loads once after the last write", async () => {
        vi.spyOn(Math, "random").mockReturnValue(0);
        vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
        const server = renderPlanner();
        await ready();
        const first = jobRequests(server.requests);
        const before = server.requests.length;

        // the epson group to Tuesday: three writes
        drop({ type: "group", hids: [hidOf("C"), hidOf("D"), hidOf("H")], groupKey: "epson" }, { type: "day", day: "2026-11-24" }, 0);
        echo(hidOf("C"));
        echo(hidOf("D"));
        echo(hidOf("H"));
        await settle(100);
        const after = jobRequests(server.requests.slice(before));
        // one load: every window chunk and the backlog page once
        expect(after.filter(isBacklog)).toHaveLength(first.filter(isBacklog).length);
        expect(after.filter((request) => !isBacklog(request))).toHaveLength(first.filter((request) => !isBacklog(request)).length);
        // and no second load after the wait of the live load
        await settle(1200);
        expect(server.requests.length).toBe(before + after.length);
        expect(titlesIn(dayColumn("2026-11-24"))).toEqual(["C", "D", "H"]);
    });

    it("writes a group one card after another and stops at the first failure, the failed cards go back", async () => {
        const put = vi.spyOn(axios, "put")
            .mockImplementationOnce(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>))
            .mockRejectedValueOnce({ response: { status: 500, data: { message: "no" } } });
        renderPlanner();
        await ready();

        drop({ type: "group", hids: [hidOf("C"), hidOf("D"), hidOf("H")], groupKey: "epson" }, { type: "day", day: "2026-11-24" }, 0);
        expect(titlesIn(dayColumn("2026-11-24"))).toEqual(["C", "D", "H"]);
        await settle(1200);
        expect(contentPuts(put.mock.calls).map(([url, body]) => [url, body])).toEqual([
            [`/api${JOB_PATH}/${hidOf("C")}`, { plannedDay: "2026-11-24", pinned: true }],
            [`/api${JOB_PATH}/${hidOf("D")}`, { plannedDay: "2026-11-24", pinned: true }],
        ]);
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-24"))).toEqual(["C"]));
        expect(titlesIn(dayColumn("2026-11-25"))).toEqual(["F", "E", "D", "H"]);
        expect(screen.getByText("The card could not be moved. It went back to its place.")).toBeTruthy();
    });

    it("takes the card back with a hint when the api refuses the write", async () => {
        vi.spyOn(axios, "put").mockRejectedValue({ response: { status: 500, data: { message: "no" } } });
        renderPlanner();
        await ready();

        drop({ type: "card", hids: [hidOf("A")] }, { type: "day", day: "2026-11-24" }, 0);
        expect(titlesIn(dayColumn("2026-11-24"))).toEqual(["A"]);
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]));
        expect(titlesIn(dayColumn("2026-11-24"))).toEqual([]);
        expect(screen.getByText("The card could not be moved. It went back to its place.")).toBeTruthy();
    });

    it("takes the card back with a hint when the answer still has the old day, a field the person may not change", async () => {
        // the api keeps a field the person may not write and answers 200 with the old value
        vi.spyOn(axios, "put").mockImplementation(async (url: string) => ({ data: db.get(url.split("/").pop() ?? "") }));
        renderPlanner();
        await ready();

        drop({ type: "card", hids: [hidOf("A")] }, { type: "day", day: "2026-11-24" }, 0);
        await waitFor(() => expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]));
        expect(screen.getByText("You may not change this record. The card went back to its place.")).toBeTruthy();
    });

    it("takes the card back with a hint when the record is gone", async () => {
        vi.spyOn(axios, "put").mockRejectedValue({ response: { status: 404, data: { message: "gone" } } });
        renderPlanner();
        await ready();

        drop({ type: "card", hids: [hidOf("A")] }, { type: "day", day: "2026-11-24" }, 0);
        await waitFor(() => expect(screen.getByText("The record no longer exists. The card went back to its place.")).toBeTruthy());
        expect(titlesIn(dayColumn("2026-11-24"))).toEqual([]);
    });

    it("puts a card in the backlog with an empty day and a rank before the first backlog card", async () => {
        const put = vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
        renderPlanner();
        await ready();
        expect(backlogColumn().querySelector("[data-backlog-total]")?.textContent).toBe("(2)");

        drop({ type: "card", hids: [hidOf("B")] }, { type: "backlog" }, 0);
        const [[url, body]] = contentPuts(put.mock.calls) as Array<[string, Record<string, unknown>]>;
        expect(url).toBe(`/api${JOB_PATH}/${hidOf("B")}`);
        expect(body).toEqual({ plannedDay: null, pinned: false, rank: expect.any(Number) });
        expect(Number(body.rank)).toBeLessThan(1);
        expect(titlesIn(backlogColumn())).toEqual(["B", "X", "Y"]);
        expect(backlogColumn().querySelector("[data-backlog-total]")?.textContent).toBe("(3)");
        expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["A"]);
        await settle(1200);
        expect(titlesIn(backlogColumn())).toEqual(["B", "X", "Y"]);
    });

    it("puts a card over its own group among the cards of the group", async () => {
        const put = vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
        renderPlanner();
        await ready();

        // H (rank 6) to the start of its group: before C (rank 3), after the hp group (rank 1)
        drop({ type: "card", hids: [hidOf("H")], groupKey: "epson" }, { type: "group", day: "2026-11-25", groupKey: "epson" }, 0);
        expect(contentPuts(put.mock.calls)).toEqual([[`/api${JOB_PATH}/${hidOf("H")}`, { pinned: true, rank: 2 }]]);
        expect(titlesIn(dayColumn("2026-11-25"))).toEqual(["F", "H", "C", "D", "E"]);
    });

    it("finds the place with the pointer of the collision, also when the days scrolled during the drag", async () => {
        const put = vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
        renderPlanner();
        await ready();

        // The pointer is at 190 in Wednesday's list, after the epson group. The days scrolled 300 px
        // meanwhile, and dnd-kit adds that scroll to the delta of its events.
        const drag: PlannerDragData = { type: "card", hids: [hidOf("A")] };
        const active = { id: "drag", data: { current: drag }, rect: { current: { initial: null, translated: null } } };
        act(() => dnd.props?.onDragStart?.({ active, activatorEvent: new MouseEvent("pointerdown") } as unknown as DragStartEvent));
        dnd.props?.collisionDetection?.({
            active,
            collisionRect: { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 },
            droppableRects: new Map(),
            droppableContainers: [],
            pointerCoordinates: { x: 10, y: 190 },
        } as unknown as Parameters<NonNullable<DndContextProps["collisionDetection"]>>[0]);
        act(() => dnd.props?.onDragEnd?.({
            active,
            over: { id: "target", data: { current: { type: "day", day: "2026-11-25" } }, rect: { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }, disabled: false },
            activatorEvent: { clientY: 90 } as unknown as Event,
            delta: { x: 0, y: 400 },
            collisions: null,
        } as unknown as DragEndEvent));
        expect(contentPuts(put.mock.calls)).toEqual([[`/api${JOB_PATH}/${hidOf("A")}`, { plannedDay: "2026-11-25", pinned: true, rank: 3.5 }]]);
    });

    it("forgets the pointer of a drag that was cancelled", async () => {
        const put = vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
        renderPlanner();
        await ready();

        const drag: PlannerDragData = { type: "card", hids: [hidOf("E")] };
        const active = { id: "drag", data: { current: drag }, rect: { current: { initial: null, translated: null } } };
        act(() => dnd.props?.onDragStart?.({ active, activatorEvent: new MouseEvent("pointerdown") } as unknown as DragStartEvent));
        dnd.props?.collisionDetection?.({
            active,
            collisionRect: { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 },
            droppableRects: new Map(),
            droppableContainers: [],
            pointerCoordinates: { x: 10, y: 190 },
        } as unknown as Parameters<NonNullable<DndContextProps["collisionDetection"]>>[0]);
        act(() => dnd.props?.onDragCancel?.({ active, activatorEvent: null, collisions: null, delta: { x: 0, y: 0 }, over: null } as unknown as DragEndEvent));

        // the next drag has no pointer of its own yet, so its delta counts: before the hp group
        drop({ type: "card", hids: [hidOf("A")] }, { type: "day", day: "2026-11-25" }, 0);
        const [[, body]] = contentPuts(put.mock.calls) as Array<[string, Record<string, unknown>]>;
        expect(Number(body.rank)).toBeLessThan(1);
    });

    it("writes nothing for a drop on the card's own place", async () => {
        const put = vi.spyOn(axios, "put");
        renderPlanner();
        await ready();

        // A (rank 2) stays after B on Monday, and it has no pin, so the pin is written
        drop({ type: "card", hids: [hidOf("B")] }, { type: "day", day: "2026-11-23" }, 0);
        await settle(100);
        expect(contentPuts(put.mock.calls)).toEqual([]);
    });

    it("numbers a day again when the neighbours have the same rank, one write after another", async () => {
        const put = vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
        renderPlanner();
        await ready();

        // between P and Q, both rank 5: A gets 2 (its rank already), P 1 and Q 3
        drop({ type: "card", hids: [hidOf("A")] }, { type: "day", day: "2026-11-26" }, 90);
        expect(titlesIn(dayColumn("2026-11-26"))).toEqual(["P", "A", "Q"]);
        await waitFor(() => expect(contentPuts(put.mock.calls)).toHaveLength(3));
        expect(contentPuts(put.mock.calls)).toEqual([
            [`/api${JOB_PATH}/${hidOf("A")}`, { plannedDay: "2026-11-26", pinned: true }],
            [`/api${JOB_PATH}/${hidOf("P")}`, { rank: 1 }],
            [`/api${JOB_PATH}/${hidOf("Q")}`, { rank: 3 }],
        ]);
        await settle(1200);
        expect(titlesIn(dayColumn("2026-11-26"))).toEqual(["P", "A", "Q"]);
    });

    it("ranks a second drop against the first one while the first write still runs", async () => {
        const first = deferred<void>();
        const put = vi.spyOn(axios, "put")
            .mockImplementationOnce((url: string, body?: unknown) => first.promise.then(() => save(url, body as Record<string, unknown>)))
            .mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
        renderPlanner();
        await ready();

        // B goes first in the backlog (rank 0.5), then A between B and X
        drop({ type: "card", hids: [hidOf("B")] }, { type: "backlog" }, 0);
        drop({ type: "card", hids: [hidOf("A")] }, { type: "backlog" }, 90);
        expect(titlesIn(backlogColumn())).toEqual(["B", "A", "X", "Y"]);
        await act(async () => { first.resolve(); });
        await waitFor(() => expect(contentPuts(put.mock.calls)).toHaveLength(2));
        expect(contentPuts(put.mock.calls)[1]).toEqual([`/api${JOB_PATH}/${hidOf("A")}`, { plannedDay: null, rank: 0.75 }]);
    });

    it("keeps the rank of a card dropped in a backlog with its own sort", async () => {
        const put = vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
        renderPlanner({ ...VIEW, viewType: { planner: { ...PLANNER, backlog: { sort: "{\"title\":1}" } } } } as unknown as IView);
        await ready();

        drop({ type: "card", hids: [hidOf("B")] }, { type: "backlog" }, 0);
        expect(contentPuts(put.mock.calls)).toEqual([[`/api${JOB_PATH}/${hidOf("B")}`, { plannedDay: null, pinned: false }]]);
        // a card that moved in comes first
        expect(titlesIn(backlogColumn())).toEqual(["B", "X", "Y"]);
    });

    it("writes nothing for a drop in a view without actions", async () => {
        const put = vi.spyOn(axios, "put");
        renderPlanner(VIEW, true);
        await ready();

        drop({ type: "card", hids: [hidOf("A")] }, { type: "day", day: "2026-11-24" }, 0);
        await settle(100);
        expect(contentPuts(put.mock.calls)).toEqual([]);
        expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]);
    });

    it("writes nothing and has no drag handle in the read-only preview of the designer", async () => {
        const put = vi.spyOn(axios, "put");
        renderPlanner(VIEW, false, undefined, true);
        await ready();
        expect(document.querySelectorAll("[data-drag-handle]")).toHaveLength(0);

        // a drop elsewhere would write the day and the rank, also the rank numbers of other cards
        drop({ type: "card", hids: [hidOf("A")] }, { type: "day", day: "2026-11-24" }, 0);
        await settle(100);
        expect(contentPuts(put.mock.calls)).toEqual([]);
        expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]);

        // a card still opens in the rail, locked: the preview changes no data
        fireEvent.click(screen.getByText("A"));
        expect(screen.getByTestId("rail").dataset.readOnly).toBe("true");
    });

    it("has no drag handle while the save path is not known, the bundle list still loads", async () => {
        const bundles = deferred<unknown>();
        renderPlanner(VIEW, false, bundles.promise);
        await ready();
        expect(document.querySelectorAll("[data-drag-handle]")).toHaveLength(0);

        await act(async () => { bundles.resolve(BUNDLE_LIST); });
        await waitFor(() => expect(dayColumn("2026-11-23").querySelectorAll("[data-drag-handle]")).toHaveLength(2));
    });

    it("shows the insertion line in a backlog in rank order, and none in a backlog with its own sort", async () => {
        renderPlanner();
        await ready();
        move({ type: "card", hids: [hidOf("B")] }, { type: "backlog" }, 0);
        expect(backlogColumn().querySelectorAll("[data-insert-line]")).toHaveLength(1);
        cleanup();

        renderPlanner({ ...VIEW, viewType: { planner: { ...PLANNER, backlog: { sort: "{\"title\":1}" } } } } as unknown as IView);
        await ready();
        move({ type: "card", hids: [hidOf("B")] }, { type: "backlog" }, 0);
        expect(document.querySelector("[data-dragging]")).not.toBeNull();
        expect(backlogColumn().querySelectorAll("[data-insert-line]")).toHaveLength(0);
    });

    it("moves the insertion line without rendering the cards again", async () => {
        renderPlanner();
        await ready();
        move({ type: "card", hids: [hidOf("A")] }, { type: "day", day: "2026-11-25" }, 0);
        const line = () => Array.from(dayColumn("2026-11-25").querySelector("[data-planner-list]")?.children ?? []).findIndex((node) => node.hasAttribute("data-insert-line"));
        expect(line()).toBe(0);
        displays.rendered = [];

        move({ type: "card", hids: [hidOf("A")] }, { type: "day", day: "2026-11-25" }, 190);
        expect(line()).toBe(2);
        move({ type: "card", hids: [hidOf("A")] }, { type: "day", day: "2026-11-25" }, 90);
        expect(line()).toBe(1);
        // only the drag overlay shows the dragged card again
        expect(displays.rendered.filter((title) => title !== "A")).toEqual([]);
    });

    it("has a drag handle on every card and group, and none in a view without actions", async () => {
        renderPlanner();
        await ready();
        expect(dayColumn("2026-11-23").querySelectorAll("[data-drag-handle]")).toHaveLength(2);
        // F, C, D, H, E and the two group headers
        expect(dayColumn("2026-11-25").querySelectorAll("[data-drag-handle]")).toHaveLength(7);
        cleanup();

        renderPlanner(VIEW, true);
        await ready();
        expect(document.querySelectorAll("[data-drag-handle]")).toHaveLength(0);
    });
});

// ---------- real pointer drags ----------

/** A DOMRect for the fake layout. */
const rectAt = (left: number, top: number, width: number, height: number): DOMRect =>
    ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) } as DOMRect);

/**
 * Fake rects with columns, so the pointer of dnd-kit finds one target: the backlog at x 0, day i at
 * x 300 + i * 300. A column is 2000 px high. Its entries are 80 px high and 20 px apart, as in
 * fakeRects.
 */
function columnRects(): void {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function rectOf(this: HTMLElement) {
        const days = Array.from(document.querySelectorAll("[data-planner-day]"));
        const column = this.closest("[data-planner-day], [data-planner-backlog]");
        const left = column?.hasAttribute("data-planner-day") ? 300 + days.indexOf(column) * 300 : 0;
        if (!column || this === column) return rectAt(left, 0, 260, 2000);
        const list = this.parentElement?.closest("[data-planner-list]");
        const entries = list
            ? Array.from(list.querySelectorAll("[data-planner-entry]")).filter((entry) => entry.parentElement?.closest("[data-planner-list]") === list)
            : [];
        return rectAt(left, Math.max(0, entries.indexOf(this)) * 100, 200, 80);
    });
}

/** The middle of an element in the fake layout. */
function middleOf(element: Element): { x: number; y: number } {
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/** Sends a pointer event like a browser: a mouse by default, the primary pointer, the left button. */
function pointer(target: EventTarget, type: string, at: { x: number; y: number }, init: PointerEventInit = {}): void {
    act(() => {
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0, isPrimary: true, pointerType: "mouse", ...init }));
    });
}

/** Presses on `element`, moves 20 px and then to `to`. Leaves the pointer down. */
function pressAndMove(element: Element, to: { x: number; y: number }, init: PointerEventInit = {}): void {
    const from = middleOf(element);
    pointer(element, "pointerdown", from, init);
    pointer(document, "pointermove", { x: from.x + 20, y: from.y }, init);
    pointer(document, "pointermove", to, init);
}

// The card in its list, not the one under the pointer while it is dragged.
const cardOf = (title: string): HTMLElement => document.querySelector<HTMLElement>(`[data-card-hid="${hidOf(title)}"]`) as HTMLElement;
const SHOW = { _hid: "Menu.6179165c20b32aa362bfc011", label: "Show", action: { display: { _hid: "Display.6179165c20b32aa362bfc012" } } } as unknown as IMenu;

describe("planner pointer drag", () => {
    beforeEach(() => {
        columnRects();
    });

    it("drags a card by its body from the backlog to a day and writes one PUT", async () => {
        const put = vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
        renderPlanner();
        await ready();
        const tuesday = { x: middleOf(dayColumn("2026-11-24")).x, y: 500 };

        pressAndMove(screen.getByText("X"), tuesday);
        expect(cardOf("X").hasAttribute("data-dragging")).toBe(true);
        pointer(document, "pointerup", tuesday);
        await settle();

        expect(contentPuts(put.mock.calls)).toEqual([[`/api${JOB_PATH}/${hidOf("X")}`, expect.objectContaining({ plannedDay: "2026-11-24" })]]);
        expect(titlesIn(dayColumn("2026-11-24"))).toEqual(["X"]);
        expect(titlesIn(backlogColumn())).toEqual(["Y"]);
    });

    it("opens the rail on a plain click of the card and starts no drag", async () => {
        const put = vi.spyOn(axios, "put");
        renderPlanner();
        await ready();
        const title = screen.getByText("A");

        pointer(title, "pointerdown", middleOf(title));
        pointer(document, "pointermove", { x: middleOf(title).x + 2, y: middleOf(title).y });
        expect(document.querySelector("[data-dragging]")).toBeNull();
        pointer(document, "pointerup", middleOf(title));
        fireEvent.click(title);

        expect(screen.getByTestId("rail")).toBeTruthy();
        await settle();
        expect(contentPuts(put.mock.calls)).toEqual([]);
    });

    it("starts no drag from the ⋮ menu of a card or with the middle button, a middle click still opens a new tab", async () => {
        renderPlanner({ ...VIEW, viewType: { planner: { ...PLANNER, itemActions: [SHOW] } } } as unknown as IView);
        await ready();
        const tuesday = { x: middleOf(dayColumn("2026-11-24")).x, y: 500 };

        pressAndMove(within(cardOf("A")).getByTestId("item-actions"), tuesday);
        expect(document.querySelector("[data-dragging]")).toBeNull();
        pointer(document, "pointerup", tuesday);

        pressAndMove(screen.getByText("A"), tuesday, { button: 1 });
        expect(document.querySelector("[data-dragging]")).toBeNull();
        pointer(document, "pointerup", tuesday, { button: 1 });
        fireEvent(screen.getByText("A"), new MouseEvent("auxclick", { bubbles: true, button: 1 }));
        expect(nav.openInNewTab).toHaveBeenCalledTimes(1);
    });

    it("drags on touch only by the grip, a touch on the body scrolls the page", async () => {
        renderPlanner();
        await ready();
        const tuesday = { x: middleOf(dayColumn("2026-11-24")).x, y: 500 };

        pressAndMove(screen.getByText("A"), tuesday, { pointerType: "touch" });
        expect(document.querySelector("[data-dragging]")).toBeNull();
        pointer(document, "pointercancel", tuesday, { pointerType: "touch" });

        pressAndMove(cardOf("A").querySelector("[data-drag-handle]") as HTMLElement, tuesday, { pointerType: "touch" });
        expect(cardOf("A").hasAttribute("data-dragging")).toBe(true);
        pointer(document, "pointercancel", tuesday, { pointerType: "touch" });
    });

    it("drags a group by its header, not by its collapse button", async () => {
        renderPlanner();
        await ready();
        const group = dayColumn("2026-11-25").querySelector<HTMLElement>("[data-planner-group=\"epson\"]") as HTMLElement;
        const tuesday = { x: middleOf(dayColumn("2026-11-24")).x, y: 500 };

        pressAndMove(within(group).getByRole("button", { name: "Collapse group" }), tuesday);
        expect(group.hasAttribute("data-dragging")).toBe(false);
        pointer(document, "pointerup", tuesday);

        pressAndMove(within(group).getByTestId("group-value"), tuesday);
        expect(group.hasAttribute("data-dragging")).toBe(true);
        pointer(document, "pointercancel", tuesday);
    });

    it("starts no drag in selection mode, a click still toggles the card", async () => {
        const put = vi.spyOn(axios, "put").mockImplementation(async (url: string, body?: unknown) => save(url, body as Record<string, unknown>));
        renderPlanner();
        await ready();
        act(() => probe.startSelection?.());
        const tuesday = { x: middleOf(dayColumn("2026-11-24")).x, y: 500 };

        pressAndMove(screen.getByText("A"), tuesday);
        expect(document.querySelector("[data-dragging]")).toBeNull();
        pointer(document, "pointerup", tuesday);
        await settle();
        expect(contentPuts(put.mock.calls)).toEqual([]);
        expect(titlesIn(dayColumn("2026-11-23"))).toEqual(["B", "A"]);

        fireEvent.click(cardOf("A"), { detail: 1 });
        expect(probe.selected).toEqual([hidOf("A")]);
    });

    it("renders no card again while the pointer moves over the days", async () => {
        renderPlanner();
        await ready();
        const title = screen.getByText("X");
        const from = middleOf(title);
        pointer(title, "pointerdown", from);
        pointer(document, "pointermove", { x: from.x + 20, y: from.y });
        expect(cardOf("X").hasAttribute("data-dragging")).toBe(true);
        displays.rendered = [];

        for (const day of ["2026-11-24", "2026-11-25", "2026-11-23"]) {
            for (const y of [50, 150, 250]) pointer(document, "pointermove", { x: middleOf(dayColumn(day)).x, y });
        }
        // the pointer was over the days and their rows, only the drag overlay shows X again
        expect(document.querySelector("[data-planner-day=\"2026-11-23\"] [data-insert-line]")).not.toBeNull();
        expect(displays.rendered.filter((shown) => shown !== "X")).toEqual([]);
        pointer(document, "pointercancel", from);
    });
});
