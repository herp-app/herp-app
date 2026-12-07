import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IEntity, IFilter, IFilterFields, IQuery, IValues, IView } from "herp-types";
import type { FakeSocketListener } from "../../../../test/util/contentPathServer";
import type { ICalendarRecords } from "./useCalendarRecords";
import type { ICalendarTime } from "./calendarTypes";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore, useSetAtom } from "jotai";
import { BUNDLE_LIST, ORDERMANAGEMENT_HID, deferred, refused, servePaths } from "../../../../test/util/contentPathServer";

/**
 * @file Tests how a calendar loads its records inside the real view provider. The entries load with
 * the query of the view. A background filter loads a second time, as its own `$and` branch next to
 * the view filter, so an `$or` of the background never joins an `$or` of the view. A background
 * filter without a condition (no JSON, empty fields, or only empty values) is off: no background
 * request and no background entries. The records and the background hids always come from the same
 * answered state: until the background answered for the current keys, the hook keeps loading and
 * keeps the last pair, so a background entry is never handed out as a normal entry. A 403 is quiet.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());
vi.mock("../../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});
vi.mock("../../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));

const { DataContextProvider } = await import("../../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../../systemLogMessages/SystemLogMessagesContext");
const { ViewProvider, setViewQueryAtom } = await import("../ViewContext");
const { useCalendarRecords } = await import("./useCalendarRecords");

const PATH = "/content/ordermanagement/appointment";
const hid = (n: number): string => `Content__ordermanagement__appointment.6b069f5747c374cfa3a${n.toString(16).padStart(5, "0")}`;

const APPOINTMENT: IEntity = {
    _hid: "Entity.6b069f5800d0836a3c509868", type: "entity", bundle: ORDERMANAGEMENT_HID, name: "appointment", label: "Appointment",
    fields: {
        when: { _hid: "Field__dateRange.6b069f57a2f4f9393f1b8345", name: "when", fieldType: "dateRange", optional: true },
        status: { _hid: "Field__enumeration.6b069f583489c97443338ad4", name: "status", fieldType: "enumeration", optional: true },
        kind: { _hid: "Field__enumeration.6b069f57cd635e62eaaf80d8", name: "kind", fieldType: "enumeration", optional: true },
    },
} as unknown as IEntity;

const VIEW_OR = { $or: [{ status: { $eq: "planned" } }, { status: { $eq: "confirmed" } }] };
const BACKGROUND_OR = { $or: [{ kind: { $eq: "shift" } }, { kind: { $eq: "break" } }] };
const SHIFT_TEXT = JSON.stringify({ _hid: "", fields: { kind: { $eq: "shift" } } });

function viewOf(defaultFilter?: string): IView {
    return {
        _hid: "View.6b069f559d0616b61f9f3a3d", type: "view", bundle: ORDERMANAGEMENT_HID, name: "agenda", label: "Agenda",
        entity: APPOINTMENT, viewType: { calendar: {} }, ...(defaultFilter ? { defaultFilter } : {}),
    } as unknown as IView;
}

const TIME: ICalendarTime = { kind: "range", key: "when" };
const DAYS = { firstDay: "2026-11-23", endDay: "2026-11-30" };

const RECORDS: IValues[] = [
    { _hid: hid(1), status: "planned" },
    { _hid: hid(2), status: "confirmed" },
    { _hid: hid(6), kind: "shift" },
];

const partOf = (context: QueryFunctionContext, prefix: string): string | undefined =>
    context.queryKey.map(String).find((part) => part.startsWith(prefix))?.slice(prefix.length);
const filterOf = (request: string): IFilter | undefined => {
    const part = request.split("&").find((item) => item.startsWith("filter="));
    return part ? JSON.parse(part.slice("filter=".length)) as IFilter : undefined;
};
const contentOf = (requests: ReadonlyArray<string>): string[] => requests.filter((request) => request.startsWith(PATH + "&"));
const isBackgroundRequest = (request: string): boolean => request.includes("\"kind\"");

type Answer = (context: QueryFunctionContext, background: boolean) => unknown;

/** Answers the main request with every record and the background request (a filter on "kind") with the shifts. */
function serve(answer?: Answer) {
    return servePaths((path, context) => {
        if (path === "/bundles") return BUNDLE_LIST;
        if (path !== PATH) return undefined;
        const background = String(partOf(context, "filter=")).includes("\"kind\"");
        if (answer) return answer(context, background);
        const data = background ? RECORDS.filter((record) => record.kind === "shift") : RECORDS;
        return { data, length: data.length };
    });
}

interface IProbe {
    seen: ICalendarRecords[];
    setQuery?: (patch: Partial<IQuery>) => void;
}

function Probe({ probe, backgroundFilter }: { probe: IProbe; backgroundFilter?: string }) {
    probe.setQuery = useSetAtom(setViewQueryAtom);
    probe.seen.push(useCalendarRecords({ time: TIME, days: DAYS, displayZone: "Europe/Berlin", backgroundFilter }));
    return null;
}

function renderRecords(server: ReturnType<typeof serve>, backgroundFilter?: string, view: IView = viewOf()) {
    const probe: IProbe = { seen: [] };
    const store = createStore();
    render(<QueryClientProvider client={server.client}>
        <Provider store={store}>
            <SystemLogMessagesProvider>
                <DataContextProvider contextName="root">
                    <ViewProvider configuration={view} requestPath="content/ordermanagement/appointment">
                        <Probe probe={probe} backgroundFilter={backgroundFilter} />
                    </ViewProvider>
                </DataContextProvider>
            </SystemLogMessagesProvider>
        </Provider>
    </QueryClientProvider>);
    return { probe, last: () => probe.seen[probe.seen.length - 1] };
}

const hids = (records: ReadonlyArray<IValues>): string[] => records.map((record) => String(record._hid));
const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

/** A shift record handed out without its hid in backgroundHids, so it would draw as a normal entry. */
const shiftAsEntry = (seen: ICalendarRecords): boolean =>
    seen.records.some((record) => record.kind === "shift" && !seen.backgroundHids.has(String(record._hid)));

afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
});

describe("useCalendarRecords", () => {
    it("loads the entries and marks the records of the background answer", async () => {
        const server = serve();
        const { last } = renderRecords(server, SHIFT_TEXT);
        await waitFor(() => expect(last().loading).toBe(false));
        expect(hids(last().records)).toEqual([hid(1), hid(2), hid(6)]);
        expect([...last().backgroundHids]).toEqual([hid(6)]);
        expect(last().error).toBeUndefined();
    });

    it("loads no background without a background filter", async () => {
        const server = serve();
        const { probe, last } = renderRecords(server);
        await waitFor(() => expect(last().loading).toBe(false));
        expect(hids(last().records)).toEqual([hid(1), hid(2), hid(6)]);
        expect(last().backgroundHids.size).toBe(0);
        expect(contentOf(server.requests).filter(isBackgroundRequest)).toEqual([]);
        expect(probe.seen.some((seen) => seen.backgroundHids.size > 0)).toBe(false);
    });

    it("puts the background filter as its own $and branch, so its $or does not join the $or of the view", async () => {
        const server = serve();
        const view = viewOf(JSON.stringify({ _hid: "", fields: VIEW_OR }));
        const { last } = renderRecords(server, JSON.stringify({ _hid: "", fields: BACKGROUND_OR }), view);
        await waitFor(() => expect(last().loading).toBe(false));
        const background = contentOf(server.requests).filter(isBackgroundRequest);
        expect(background.length).toBeGreaterThan(0);
        const filter = filterOf(background[0]);
        // the $or of the view stays as it is, the background is the first $and branch, the range the last
        expect(filter?.fields.$or).toEqual(VIEW_OR.$or);
        const branches = filter?.fields.$and as IFilterFields[];
        expect(branches[0]).toEqual(BACKGROUND_OR);
        expect(branches).toHaveLength(2);
    });

    it.each([
        ["text that is not JSON", "not json"],
        ["a filter with empty fields", "{\"_hid\":\"\",\"fields\":{}}"],
        ["a filter whose conditions are all dropped as empty", JSON.stringify({ _hid: "", fields: { kind: { $eq: "" } } })],
    ])("treats %s as no background", async (_name, backgroundFilter) => {
        const server = serve();
        const { probe, last } = renderRecords(server, backgroundFilter);
        await waitFor(() => expect(last().loading).toBe(false));
        await settle();
        expect(hids(last().records)).toEqual([hid(1), hid(2), hid(6)]);
        expect(last().backgroundHids.size).toBe(0);
        expect(probe.seen.some((seen) => seen.backgroundHids.size > 0)).toBe(false);
        // every request is a request of the entries, only the range is under $and
        for (const request of contentOf(server.requests)) {
            expect(filterOf(request)?.fields.$and).toHaveLength(1);
        }
    });

    it("hands out no records before the background answered on the first load", async () => {
        const gate = deferred<void>();
        const server = serve((_context, background) => (background
            ? gate.promise.then(() => ({ data: [RECORDS[2]], length: 1 }))
            : { data: RECORDS, length: RECORDS.length }));
        const { probe, last } = renderRecords(server, SHIFT_TEXT);
        await waitFor(() => expect(contentOf(server.requests).filter(isBackgroundRequest).length).toBeGreaterThan(0));
        await settle(100);
        expect(last().loading).toBe(true);
        expect(last().records).toEqual([]);
        expect(probe.seen.some(shiftAsEntry)).toBe(false);

        await act(async () => { gate.resolve(); });
        await waitFor(() => expect(last().loading).toBe(false));
        expect(hids(last().records)).toEqual([hid(1), hid(2), hid(6)]);
        expect([...last().backgroundHids]).toEqual([hid(6)]);
        expect(probe.seen.some(shiftAsEntry)).toBe(false);
    });

    it("keeps the last records and background hids together while the background of a new q loads", async () => {
        const answers = { held: false, gate: deferred<void>() };
        const NEW_SHIFT: IValues = { _hid: hid(7), kind: "shift" };
        const server = serve((context, background) => {
            const isNew = !!partOf(context, "q=");
            const data = isNew ? [RECORDS[0], NEW_SHIFT] : RECORDS;
            const answer = background ? data.filter((record) => record.kind === "shift") : data;
            if (!answers.held || !background || !isNew) return { data: answer, length: answer.length };
            return answers.gate.promise.then(() => ({ data: answer, length: answer.length }));
        });
        const { probe, last } = renderRecords(server, SHIFT_TEXT);
        await waitFor(() => expect(last().loading).toBe(false));
        expect([...last().backgroundHids]).toEqual([hid(6)]);

        answers.held = true;
        act(() => probe.setQuery?.({ q: "late" }));
        await waitFor(() => expect(contentOf(server.requests).some((request) => isBackgroundRequest(request) && request.includes("q=late"))).toBe(true));
        await settle(100);
        // the entries of the new q answered, the background did not: the old pair stays
        expect(last().loading).toBe(true);
        expect(hids(last().records)).toEqual([hid(1), hid(2), hid(6)]);
        expect([...last().backgroundHids]).toEqual([hid(6)]);
        expect(probe.seen.some(shiftAsEntry)).toBe(false);

        await act(async () => { answers.gate.resolve(); });
        await waitFor(() => expect(last().loading).toBe(false));
        expect(hids(last().records)).toEqual([hid(1), hid(7)]);
        expect([...last().backgroundHids]).toEqual([hid(7)]);
        expect(probe.seen.some(shiftAsEntry)).toBe(false);
    });

    it("gives a quiet 403 as the error and does not count as loading", async () => {
        const server = servePaths((path, context) => {
            if (path === "/bundles") return BUNDLE_LIST;
            if (path === PATH) throw refused(403, context);
            return undefined;
        });
        const { last } = renderRecords(server, SHIFT_TEXT);
        await waitFor(() => expect(last().error?.response?.status).toBe(403));
        await waitFor(() => expect(last().loading).toBe(false));
        expect(last().records).toEqual([]);
    });
});
