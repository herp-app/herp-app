import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IEntity, IFilter, IFilterFields, IQuery, ISchema, IValues, IView, IViewPlannerBacklog } from "herp-types";
import type { FakeSocketListener } from "../../../../test/util/contentPathServer";
import type { IPlannerDateWindow } from "./plannerQuery";
import type { IPlannerRecords, IPlannerRecordsInput } from "./usePlannerRecords";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore, useSetAtom } from "jotai";
import { ORDERMANAGEMENT_HID, contentEvent, deferred, emitEvents, refused, servePaths } from "../../../../test/util/contentPathServer";

/**
 * @file Tests how a planner loads its records inside the real view provider. The window loads in
 * chunks sorted by the rank, never by the sort of the view. The backlog asks for a missing date only
 * ($exists: false, never $eq: null), as its own $and branch next to the view filter, sorted by
 * backlog.sort. Nothing loads without a date window (the zone is not known yet). A new q keeps the
 * old cards and the old backlog total until the backlog answers, not until the window answers.
 * A new request path drops the held total. The window and the backlog tell their loading apart,
 * in both directions. An update of a shown card (in the window or in the backlog)
 * loads once, a new record loads after the wait. A live load goes through the arrival gate of the
 * planner, which holds it while own drops are written. Nothing is sent while the filter waits for a
 * context value. A stalled wait shows nothing. A 403 is quiet.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());
vi.mock("../../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});
vi.mock("../../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));

const { DataContextProvider, useDataContextClear, useDataContextSet } = await import("../../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../../systemLogMessages/SystemLogMessagesContext");
const { ViewProvider, setViewQueryAtom } = await import("../ViewContext");
const { plannerDateWindowOf } = await import("./plannerQuery");
const { usePlannerRecords } = await import("./usePlannerRecords");

const JOB_PATH = "/content/ordermanagement/job";
const jobHid = (n: number): string => `Content__ordermanagement__job.6179165c20b32aa362b${n.toString(16).padStart(5, "0")}`;

const JOB: IEntity = {
    _hid: "Entity.6179165c20b32aa362bfc001", type: "entity", bundle: ORDERMANAGEMENT_HID, name: "job", label: "Job",
    fields: {
        plannedDay: { _hid: "Field__dateOnly.6179165c20b32aa362bfc101", name: "jobPlannedDay", fieldType: "dateOnly", optional: true },
        rank: { _hid: "Field__number.6179165c20b32aa362bfc102", name: "jobRank", fieldType: "number" },
        status: { _hid: "Field__string.6179165c20b32aa362bfc103", name: "jobStatus", fieldType: "string" },
    },
} as unknown as IEntity;

const OPEN_TEXT = JSON.stringify({ _hid: "", fields: { status: { $eq: "open" } } });
const VIEW: IView = {
    _hid: "View.6179165c20b32aa362bfc010", type: "view", bundle: ORDERMANAGEMENT_HID, name: "plan", label: "Plan",
    entity: JOB, viewType: { planner: {} }, defaultFilter: OPEN_TEXT, defaultSort: "{\"status\":-1}",
} as unknown as IView;

const SETUP = { keys: { dateKey: "plannedDay", rankKey: "rank" }, dateFieldType: "dateOnly" as const, dateOptional: true };
const DATE_WINDOW: IPlannerDateWindow = plannerDateWindowOf({ key: "plannedDay", fieldType: "dateOnly", firstDay: "2026-11-23", endDay: "2026-12-21", zone: "Europe/Berlin" });

const JOBS: IValues[] = [
    { _hid: jobHid(1), plannedDay: "2026-11-23", rank: 1 },
    { _hid: jobHid(2), plannedDay: "2026-11-24", rank: 2 },
];
const BACKLOG: IValues[] = [{ _hid: jobHid(9), rank: 5 }];

const partsOf = (request: string): string[] => request.split("&");
const filterOf = (request: string): IFilter | undefined => {
    const part = partsOf(request).find((item) => item.startsWith("filter="));
    return part ? JSON.parse(part.slice("filter=".length)) as IFilter : undefined;
};
const isBacklog = (request: string): boolean => request.includes("$exists");
const windowRequests = (requests: ReadonlyArray<string>): string[] => requests.filter((request) => request.startsWith(JOB_PATH + "&") && !isBacklog(request));
const backlogRequests = (requests: ReadonlyArray<string>): string[] => requests.filter((request) => request.startsWith(JOB_PATH + "&") && isBacklog(request));

type Answer = (context: QueryFunctionContext, backlog: boolean) => unknown;

function serve(answer?: Answer) {
    return servePaths((path, context) => {
        if (path !== JOB_PATH) return undefined;
        const backlog = context.queryKey.some((part) => String(part).includes("$exists"));
        if (answer) return answer(context, backlog);
        if (backlog) return { data: BACKLOG, length: BACKLOG.length };
        const branches = (JSON.parse(String(context.queryKey.find((part) => String(part).startsWith("filter="))).slice(7)) as IFilter).fields.$and as IFilterFields[];
        const range = branches[branches.length - 1].plannedDay as { $gte: string; $lt: string };
        const data = JOBS.filter((job) => String(job.plannedDay) >= range.$gte && String(job.plannedDay) < range.$lt);
        return { data, length: data.length };
    });
}

interface IProbe {
    seen: IPlannerRecords[];
    setQuery?: (patch: Partial<IQuery>) => void;
}

function Probe(props: { probe: IProbe; dateWindow?: IPlannerDateWindow; backlog?: IViewPlannerBacklog; populate?: string[]; arrivalGate?: IPlannerRecordsInput["arrivalGate"] }) {
    const { probe, dateWindow, backlog, populate, arrivalGate } = props;
    probe.setQuery = useSetAtom(setViewQueryAtom);
    probe.seen.push(usePlannerRecords({ setup: SETUP, dateWindow, backlog, populate, arrivalGate }));
    return null;
}

function renderRecords(server: ReturnType<typeof serve>, props: Omit<Parameters<typeof Probe>[0], "probe"> = { dateWindow: DATE_WINDOW }, query?: Partial<IQuery>) {
    const probe: IProbe = { seen: [] };
    const store = createStore();
    const tree = (next: Omit<Parameters<typeof Probe>[0], "probe">) => <QueryClientProvider client={server.client}>
        <Provider store={store}>
            <SystemLogMessagesProvider>
                <DataContextProvider contextName="root">
                    <ViewProvider configuration={VIEW} requestPath="content/ordermanagement/job" query={query}>
                        <Probe probe={probe} {...next} />
                    </ViewProvider>
                </DataContextProvider>
            </SystemLogMessagesProvider>
        </Provider>
    </QueryClientProvider>;
    const rendered = render(tree(props));
    return { probe, last: () => probe.seen[probe.seen.length - 1], rerender: (next: Omit<Parameters<typeof Probe>[0], "probe">) => rendered.rerender(tree(next)) };
}

const hids = (records: ReadonlyArray<IValues>): string[] => records.map((record) => String(record._hid));

const USER_HID = "Content__system__users.65f000000000000000000001";
const MINE_TEXT = JSON.stringify({ _hid: "", fields: { createdBy: { $eq: "{{context(currentUser:/currentUser;defaultValue:Could not resolve currentUser:/currentUser )}}" } } });

/** Publishes the current user, or takes it away again. */
function CurrentUser({ hid }: { hid?: string }) {
    const [setContext] = useDataContextSet("currentUser");
    const clearContext = useDataContextClear("currentUser");
    useEffect(() => {
        if (hid) setContext({ _hid: hid, currentUser: hid } as IValues, {} as ISchema);
        else clearContext();
    }, [hid, setContext, clearContext]);
    return null;
}
const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
});

describe("usePlannerRecords", () => {
    it("loads the window sorted by the rank, also when the view has its own sort", async () => {
        const server = serve();
        const { last } = renderRecords(server, { dateWindow: DATE_WINDOW }, { sort: { status: 1 } });
        await waitFor(() => expect(hids(last().window)).toEqual([jobHid(1), jobHid(2)]));
        const requests = windowRequests(server.requests);
        expect(requests.length).toBeGreaterThan(0);
        for (const request of requests) {
            expect(partsOf(request)).toContain("sort={\"rank\":1}");
            expect(request).not.toContain("status\":-1");
        }
        // the view filter and the day range of the chunk, both under $and
        const filter = filterOf(requests[0]);
        expect(filter?.fields.status).toEqual({ $eq: "open" });
        const branches = filter?.fields.$and as IFilterFields[];
        expect(branches[branches.length - 1]).toEqual({ plannedDay: { $gte: "2026-10-31", $lt: "2026-12-02" } });
        expect(last().windowLoading).toBe(false);
        expect(last().backlogLoading).toBe(false);
    });

    it("asks the backlog only for a missing date, as its own $and branch, sorted by backlog.sort", async () => {
        const server = serve();
        const { last } = renderRecords(server, { dateWindow: DATE_WINDOW, backlog: { sort: "{\"dueDate\":1}" } });
        await waitFor(() => expect(hids(last().backlog)).toEqual([jobHid(9)]));
        const [request] = backlogRequests(server.requests);
        expect(filterOf(request)).toEqual({ _hid: "", fields: { status: { $eq: "open" }, $and: [{ plannedDay: { $exists: false } }] } });
        expect(request).not.toContain("$eq\":null");
        expect(partsOf(request)).toContain("sort={\"dueDate\":1}");
        expect(last().backlogByRank).toBe(false);
        expect(last().backlogEnabled).toBe(true);
    });

    it("sorts the backlog by the rank without backlog.sort", async () => {
        const server = serve();
        const { last } = renderRecords(server);
        await waitFor(() => expect(backlogRequests(server.requests)).toHaveLength(1));
        expect(partsOf(backlogRequests(server.requests)[0])).toContain("sort={\"rank\":1}");
        expect(last().backlogByRank).toBe(true);
    });

    it("sends no backlog request when the backlog is off", async () => {
        const server = serve();
        const { last } = renderRecords(server, { dateWindow: DATE_WINDOW, backlog: { enabled: false } });
        await waitFor(() => expect(hids(last().window)).toHaveLength(2));
        await settle();
        expect(backlogRequests(server.requests)).toEqual([]);
        expect(last().backlogEnabled).toBe(false);
        expect(last().backlog).toEqual([]);
    });

    it("sends nothing without a date window", async () => {
        const server = serve();
        const { last, rerender } = renderRecords(server, {});
        await settle(100);
        expect(server.requests.filter((request) => request.startsWith(JOB_PATH))).toEqual([]);
        expect(last().window).toEqual([]);
        expect(last().windowLoading).toBe(true);
        expect(last().backlogLoading).toBe(true);

        rerender({ dateWindow: DATE_WINDOW });
        await waitFor(() => expect(hids(last().window)).toHaveLength(2));
    });

    it("populates the given keys in the window and in the backlog", async () => {
        const server = serve();
        renderRecords(server, { dateWindow: DATE_WINDOW, populate: ["machine"] });
        await waitFor(() => expect(backlogRequests(server.requests)).toHaveLength(1));
        expect(windowRequests(server.requests).every((request) => partsOf(request).includes("populate=machine"))).toBe(true);
        expect(partsOf(backlogRequests(server.requests)[0])).toContain("populate=machine");
    });

    it("keeps the old cards while a new q loads", async () => {
        const answers = { held: false, gate: deferred<void>() };
        const server = serve((context, backlog) => {
            const data = backlog ? BACKLOG : JOBS;
            if (!answers.held || !context.queryKey.some((part) => String(part).startsWith("q="))) return { data, length: data.length };
            return answers.gate.promise.then(() => ({ data: [data[0]], length: 1 }));
        });
        const { probe, last } = renderRecords(server);
        await waitFor(() => expect(hids(last().window)).toHaveLength(2));
        await waitFor(() => expect(hids(last().backlog)).toHaveLength(1));

        answers.held = true;
        act(() => probe.setQuery?.({ q: "epson" }));
        await waitFor(() => expect(server.requests.some((request) => request.includes("q=epson"))).toBe(true));
        await settle();
        expect(last().windowLoading).toBe(true);
        expect(last().backlogLoading).toBe(true);
        expect(hids(last().window)).toEqual([jobHid(1), jobHid(2)]);
        expect(hids(last().backlog)).toEqual([jobHid(9)]);

        await act(async () => { answers.gate.resolve(); });
        await waitFor(() => expect(hids(last().window)).toEqual([jobHid(1)]));
        expect(last().windowLoading).toBe(false);
        expect(last().backlogLoading).toBe(false);
    });

    it("keeps the old backlog total with the old cards while a new q loads", async () => {
        const answers = { held: false, gate: deferred<void>() };
        const server = serve((context, backlog) => {
            const data = backlog ? BACKLOG : JOBS;
            const total = backlog ? 7 : data.length;
            // only the backlog answer of the new q is held, the window answers at once
            if (!answers.held || !backlog || !context.queryKey.some((part) => String(part).startsWith("q="))) return { data, length: total };
            return answers.gate.promise.then(() => ({ data, length: 3 }));
        });
        const { probe, last } = renderRecords(server);
        await waitFor(() => expect(last().backlogTotal).toBe(7));

        answers.held = true;
        act(() => probe.setQuery?.({ q: "epson" }));
        await waitFor(() => expect(backlogRequests(server.requests).some((request) => request.includes("q=epson"))).toBe(true));
        await settle();
        expect(last().backlogLoading).toBe(true);
        expect(hids(last().backlog)).toEqual([jobHid(9)]);
        expect(probe.seen.filter((seen) => seen.backlog.length > 0).map((seen) => seen.backlogTotal)).not.toContain(0);
        expect(last().backlogTotal).toBe(7);

        await act(async () => { answers.gate.resolve(); });
        await waitFor(() => expect(last().backlogTotal).toBe(3));
        expect(last().backlogLoading).toBe(false);
    });

    it("tells the loading of the window and of the backlog apart", async () => {
        const gate = deferred<void>();
        const server = serve((_context, backlog) => (backlog
            ? gate.promise.then(() => ({ data: BACKLOG, length: BACKLOG.length }))
            : { data: JOBS, length: JOBS.length }));
        const { last } = renderRecords(server);
        await waitFor(() => expect(hids(last().window)).toHaveLength(2));
        await settle();
        expect(last().windowLoading).toBe(false);
        expect(last().backlogLoading).toBe(true);

        await act(async () => { gate.resolve(); });
        await waitFor(() => expect(hids(last().backlog)).toEqual([jobHid(9)]));
        expect(last().backlogLoading).toBe(false);
        expect(last().windowLoading).toBe(false);
    });

    it("does not count the backlog as loading while only the window loads", async () => {
        const gate = deferred<void>();
        const server = serve((_context, backlog) => (backlog
            ? { data: BACKLOG, length: BACKLOG.length }
            : gate.promise.then(() => ({ data: JOBS, length: JOBS.length }))));
        const { last } = renderRecords(server);
        await waitFor(() => expect(hids(last().backlog)).toEqual([jobHid(9)]));
        await settle();
        expect(last().windowLoading).toBe(true);
        expect(last().backlogLoading).toBe(false);

        await act(async () => { gate.resolve(); });
        await waitFor(() => expect(last().windowLoading).toBe(false));
    });

    it("shows the new backlog total when the backlog answers a new q before the window", async () => {
        const answers = { held: false, gate: deferred<void>() };
        const server = serve((context, backlog) => {
            const data = backlog ? BACKLOG : JOBS;
            const isNew = context.queryKey.some((part) => String(part).startsWith("q="));
            // only the window answer of the new q is held, the backlog answers at once
            if (backlog) return { data, length: answers.held && isNew ? 3 : 7 };
            if (!answers.held || !isNew) return { data, length: data.length };
            return answers.gate.promise.then(() => ({ data, length: data.length }));
        });
        const { probe, last } = renderRecords(server);
        await waitFor(() => expect(last().backlogTotal).toBe(7));

        answers.held = true;
        act(() => probe.setQuery?.({ q: "epson" }));
        await waitFor(() => expect(last().backlogTotal).toBe(3));
        expect(last().windowLoading).toBe(true);

        await act(async () => { answers.gate.resolve(); });
        await waitFor(() => expect(last().windowLoading).toBe(false));
    });

    it("drops the held backlog total when the request path changes", async () => {
        const MACHINE_PATH = "/content/ordermanagement/machine";
        const gate = deferred<void>();
        const server = servePaths((path) => {
            if (path === JOB_PATH) return { data: BACKLOG, length: 7 };
            if (path === MACHINE_PATH) return gate.promise.then(() => ({ data: [], length: 0 }));
            return undefined;
        });
        const probe: IProbe = { seen: [] };
        const store = createStore();
        const tree = (requestPath: string) => <QueryClientProvider client={server.client}>
            <Provider store={store}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <ViewProvider configuration={VIEW} requestPath={requestPath}>
                            <Probe probe={probe} dateWindow={DATE_WINDOW} />
                        </ViewProvider>
                    </DataContextProvider>
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>;
        const rendered = render(tree("content/ordermanagement/job"));
        const last = () => probe.seen[probe.seen.length - 1];
        await waitFor(() => expect(last().backlogTotal).toBe(7));

        // the other entity loads, its cards and its total are not there yet
        rendered.rerender(tree("content/ordermanagement/machine"));
        await waitFor(() => expect(server.requests.some((request) => request.startsWith(MACHINE_PATH + "&"))).toBe(true));
        await settle();
        expect(last().backlogLoading).toBe(true);
        expect(last().backlog).toEqual([]);
        expect(last().backlogTotal).toBe(0);

        await act(async () => { gate.resolve(); });
        await waitFor(() => expect(last().backlogLoading).toBe(false));
    });

    it("never counts a backlog that is off as loading", async () => {
        const server = serve();
        const { probe, last } = renderRecords(server, { dateWindow: DATE_WINDOW, backlog: { enabled: false } });
        await waitFor(() => expect(hids(last().window)).toHaveLength(2));
        expect(probe.seen[0].windowLoading).toBe(true);
        expect(probe.seen.map((seen) => seen.backlogLoading)).not.toContain(true);
        expect(last().windowLoading).toBe(false);
    });

    it("loads once at once on an update of a shown card, and after the wait on a new record", async () => {
        vi.spyOn(Math, "random").mockReturnValue(0);
        const server = serve();
        const { last } = renderRecords(server);
        await waitFor(() => expect(hids(last().window)).toHaveLength(2));
        await waitFor(() => expect(hids(last().backlog)).toHaveLength(1));
        await settle();
        const before = server.requests.length;

        emitEvents(socket, contentEvent("update", jobHid(1), "ordermanagement", "job"));
        await waitFor(() => expect(server.requests.length).toBeGreaterThan(before));
        await settle(50);
        const afterUpdate = server.requests.length;
        // window chunks and the backlog page loaded once
        expect(backlogRequests(server.requests.slice(before))).toHaveLength(1);
        // no second load after the wait
        await settle(1200);
        expect(server.requests.length).toBe(afterUpdate);

        emitEvents(socket, contentEvent("create", jobHid(20), "ordermanagement", "job"));
        await settle(50);
        expect(server.requests.length).toBe(afterUpdate);
        await settle(1200);
        expect(backlogRequests(server.requests.slice(afterUpdate))).toHaveLength(1);
        expect(windowRequests(server.requests.slice(afterUpdate)).length).toBeGreaterThan(0);
    });

    it("loads once at once on an update of a shown backlog card", async () => {
        vi.spyOn(Math, "random").mockReturnValue(0);
        const server = serve();
        const { last } = renderRecords(server);
        await waitFor(() => expect(hids(last().window)).toHaveLength(2));
        await waitFor(() => expect(hids(last().backlog)).toHaveLength(1));
        await settle();
        const before = server.requests.length;

        emitEvents(socket, contentEvent("update", jobHid(9), "ordermanagement", "job"));
        await settle(50);
        expect(backlogRequests(server.requests.slice(before))).toHaveLength(1);
        const afterUpdate = server.requests.length;
        // no second load after the wait
        await settle(1200);
        expect(server.requests.length).toBe(afterUpdate);
    });

    it("lets a live load go through the arrival gate, which can hold it", async () => {
        vi.spyOn(Math, "random").mockReturnValue(0);
        const server = serve();
        const held: Array<() => Promise<void>> = [];
        const arrivalGate = { through: async (load: () => Promise<void>) => { held.push(load); } };
        const { last } = renderRecords(server, { dateWindow: DATE_WINDOW, arrivalGate });
        await waitFor(() => expect(hids(last().window)).toHaveLength(2));
        await waitFor(() => expect(hids(last().backlog)).toHaveLength(1));
        await settle();
        const before = server.requests.length;

        emitEvents(socket, contentEvent("update", jobHid(1), "ordermanagement", "job"));
        await settle(50);
        expect(held).toHaveLength(1);
        expect(server.requests.length).toBe(before);

        await act(async () => { await held[0](); });
        expect(backlogRequests(server.requests.slice(before))).toHaveLength(1);
        expect(windowRequests(server.requests.slice(before)).length).toBeGreaterThan(0);
    });

    it("sends nothing for a new window while the filter waits for a context value", async () => {
        const server = serve();
        const probe: IProbe = { seen: [] };
        const view = { ...VIEW, defaultFilter: MINE_TEXT } as IView;
        const store = createStore();
        const nextWindow = plannerDateWindowOf({ key: "plannedDay", fieldType: "dateOnly", firstDay: "2028-06-05", endDay: "2028-07-03", zone: "Europe/Berlin" });
        const tree = (user: string | undefined, dateWindow: IPlannerDateWindow) => <QueryClientProvider client={server.client}>
            <Provider store={store}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <CurrentUser hid={user} />
                        <ViewProvider configuration={view} requestPath="content/ordermanagement/job">
                            <Probe probe={probe} dateWindow={dateWindow} />
                        </ViewProvider>
                    </DataContextProvider>
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>;
        const rendered = render(tree(USER_HID, DATE_WINDOW));
        const last = () => probe.seen[probe.seen.length - 1];
        await waitFor(() => expect(hids(last().window)).toHaveLength(2));
        await settle();

        // the user goes away, so the filter waits, then the window moves to June 2028
        rendered.rerender(tree(undefined, DATE_WINDOW));
        await settle(50);
        rendered.rerender(tree(undefined, nextWindow));
        await settle(300);
        const june = (requests: ReadonlyArray<string>) => windowRequests(requests).filter((request) => request.includes("2028-"));
        expect(june(server.requests)).toEqual([]);

        rendered.rerender(tree(USER_HID, nextWindow));
        await waitFor(() => expect(june(server.requests).length).toBeGreaterThan(0));
    });

    it("loads after the wait on an update of a record it does not show, the update may move it into the window", async () => {
        vi.spyOn(Math, "random").mockReturnValue(0);
        const server = serve();
        const { last } = renderRecords(server);
        await waitFor(() => expect(hids(last().backlog)).toHaveLength(1));
        await settle();
        const before = server.requests.length;
        emitEvents(socket, contentEvent("update", jobHid(30), "ordermanagement", "job"));
        await settle(50);
        expect(server.requests.length).toBe(before);
        await settle(1200);
        expect(windowRequests(server.requests.slice(before)).length).toBeGreaterThan(0);
        expect(backlogRequests(server.requests.slice(before))).toHaveLength(1);
    });

    it("shows no cards while the wait for a context value is stalled", async () => {
        const server = serve();
        const probe: IProbe = { seen: [] };
        const view = { ...VIEW, defaultFilter: MINE_TEXT } as IView;
        const store = createStore();
        const tree = (user?: string) => <QueryClientProvider client={server.client}>
            <Provider store={store}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <CurrentUser hid={user} />
                        <ViewProvider configuration={view} requestPath="content/ordermanagement/job">
                            <Probe probe={probe} dateWindow={DATE_WINDOW} />
                        </ViewProvider>
                    </DataContextProvider>
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>;
        const rendered = render(tree(USER_HID));
        const last = () => probe.seen[probe.seen.length - 1];
        await waitFor(() => expect(hids(last().window)).toHaveLength(2));
        await waitFor(() => expect(hids(last().backlog)).toHaveLength(1));

        rendered.rerender(tree(undefined));
        // blocked, but not stalled yet: the old cards stay
        await settle(100);
        expect(hids(last().window)).toHaveLength(2);
        await waitFor(() => expect(last().stalled).toBe(true), { timeout: 3000 });
        expect(last().window).toEqual([]);
        expect(last().backlog).toEqual([]);
        expect(last().windowLoading).toBe(false);
        expect(last().backlogLoading).toBe(false);
    });

    it("gives the error of the backlog when only the backlog fails", async () => {
        const server = serve((context, backlog) => {
            if (backlog) throw refused(403, context);
            return { data: JOBS, length: JOBS.length };
        });
        const { last } = renderRecords(server);
        await waitFor(() => expect(last().error?.response?.status).toBe(403));
        expect(hids(last().window)).toHaveLength(2);
        expect(last().windowLoading).toBe(false);
        expect(last().backlogLoading).toBe(false);
    });

    it("gives a quiet 403 as the error and does not count as loading", async () => {
        const server = servePaths((path, context) => {
            if (path === JOB_PATH) throw refused(403, context);
            return undefined;
        });
        const { last } = renderRecords(server);
        await waitFor(() => expect(last().error?.response?.status).toBe(403));
        expect(last().windowLoading).toBe(false);
        expect(last().backlogLoading).toBe(false);
        expect(last().window).toEqual([]);
    });
});
