import type { IValues } from "herp-types";
import type { FakeSocketListener } from "../../../../test/util/contentPathServer";
import type { IPlannedWrite } from "./plannerDrop";
import type { IPlannerArrivalGate, IPlannerWrites } from "./usePlannerWrites";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import axios from "axios";
import { contentEvent, deferred, emitEvents } from "../../../../test/util/contentPathServer";

/**
 * @file Tests how a planner writes a drop. Every write is one PUT of only the changed fields to the
 * content path of the record. The writes show at once (pending) and stay until a load after the
 * answer. The writes of a drop go one after another and stop at the first failure. A failure takes
 * back the failed write, the writes after it and every drop that waits, and says why: refused (a
 * 403, a 200 whose answer still has the old value or has no record), missing (404) or failed. A drop
 * that comes during the load after the writes is sent after that load and gets its own load. A
 * write stays until a load that started after its answer, also when the records change before. While own writes
 * run, a live load only marks that it is wanted. After the last write the planner waits for the
 * echo events of its writes (at most a short time) and loads once. The shown records lay the
 * pending writes over the loaded ones, and a card moves between the days and the backlog by its date.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());
vi.mock("../../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});

const { loadedRecordsOf, shownRecordsOf, useArrivalGate, usePlannerWrites } = await import("./usePlannerWrites");

const PATH = "content/ordermanagement/job";
const jobHid = (n: number): string => `Content__ordermanagement__job.6179165c20b32aa362b${n.toString(16).padStart(5, "0")}`;
const urlOf = (hid: string): string => `/api/${PATH}/${hid}`;

interface IProbe {
    writes?: IPlannerWrites;
    gate?: IPlannerArrivalGate;
}

function Probe({ probe, load, loaded, echoWaitMs }: { probe: IProbe; load: () => Promise<void>; loaded: ReadonlyArray<IValues>; echoWaitMs?: number }) {
    const gate = useArrivalGate();
    probe.gate = gate;
    probe.writes = usePlannerWrites({ contentPath: PATH, gate, load, loaded, echoWaitMs });
    return null;
}

const NOTHING: IValues[] = [];

function renderWrites(load: () => Promise<void>, loaded: ReadonlyArray<IValues> = NOTHING, echoWaitMs = 40) {
    const probe: IProbe = {};
    const tree = (records: ReadonlyArray<IValues>) => <Probe probe={probe} load={load} loaded={records} echoWaitMs={echoWaitMs} />;
    const rendered = render(tree(loaded));
    return { probe, rerender: (records: ReadonlyArray<IValues>) => rendered.rerender(tree(records)) };
}

const writeOf = (n: number, patch: Record<string, unknown>): IPlannedWrite => ({ hid: jobHid(n), patch });
const answer = (n: number, values: Record<string, unknown>) => ({ data: { _hid: jobHid(n), ...values } });
const echo = (n: number) => emitEvents(socket, contentEvent("update", jobHid(n), "ordermanagement", "job"));
const settle = (ms = 20) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const status = (code: number) => ({ response: { status: code, data: { message: "no" } } });

/** An answer of the api the test gives or refuses by hand. */
function reply<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (reason: unknown) => void } {
    let resolve: (value: T) => void = () => undefined;
    let reject: (reason: unknown) => void = () => undefined;
    const promise = new Promise<T>((settleWith, failWith) => {
        resolve = settleWith;
        reject = failWith;
    });
    return { promise, resolve, reject };
}

beforeEach(() => {
    socket.clear();
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe("usePlannerWrites", () => {
    it("sends one PUT with the changed fields, shows it at once and keeps it until a load after the answer", async () => {
        const reply = deferred<{ data: IValues }>();
        const put = vi.spyOn(axios, "put").mockReturnValue(reply.promise);
        const load = vi.fn(async () => undefined);
        const { probe } = renderWrites(load);
        const patch = { plannedDay: "2026-11-24", rank: 1.5, pinned: true };

        act(() => probe.writes?.write([writeOf(1, patch)]));
        expect(put.mock.calls).toEqual([[urlOf(jobHid(1)), patch]]);
        expect(probe.writes?.pending.map((write) => [write.hid, write.patch, write.acknowledgedAt])).toEqual([[jobHid(1), patch, undefined]]);
        expect(probe.writes?.busy).toBe(true);

        await act(async () => { reply.resolve(answer(1, patch)); });
        expect(probe.writes?.pending[0].acknowledgedAt).toEqual(expect.any(Number));
        echo(1);
        await settle();
        expect(load).toHaveBeenCalledTimes(1);
        expect(probe.writes?.pending).toEqual([]);
        expect(probe.writes?.busy).toBe(false);
        expect(probe.writes?.failure).toBeUndefined();
    });

    it("takes a failed write back and says it failed", async () => {
        vi.spyOn(axios, "put").mockRejectedValue(status(500));
        const load = vi.fn(async () => undefined);
        const { probe } = renderWrites(load);

        act(() => probe.writes?.write([writeOf(1, { plannedDay: "2026-11-24" })]));
        expect(probe.writes?.pending).toHaveLength(1);
        await settle(80);
        expect(probe.writes?.pending).toEqual([]);
        expect(probe.writes?.failure).toBe("failed");
        expect(load).toHaveBeenCalledTimes(1);
    });

    it("takes a write back when the answer still has the old value, a field the person may not change", async () => {
        vi.spyOn(axios, "put").mockResolvedValue(answer(1, { plannedDay: "2026-11-20", rank: 1.5, pinned: true }));
        const { probe } = renderWrites(vi.fn(async () => undefined));

        act(() => probe.writes?.write([writeOf(1, { plannedDay: "2026-11-24", rank: 1.5, pinned: true })]));
        await settle(80);
        expect(probe.writes?.pending).toEqual([]);
        expect(probe.writes?.failure).toBe("denied");
    });

    it("counts an answer as the written value for an emptied field, a false pin and the same moment in other text", async () => {
        vi.spyOn(axios, "put")
            .mockResolvedValueOnce(answer(1, { rank: 3 }))
            .mockResolvedValueOnce(answer(2, { plannedAt: "2026-11-24T08:00:00Z" }));
        const { probe } = renderWrites(vi.fn(async () => undefined));

        act(() => probe.writes?.write([
            writeOf(1, { plannedDay: null, pinned: false, rank: 3 }),
            writeOf(2, { plannedAt: "2026-11-24T08:00:00.000Z" }),
        ]));
        await settle(80);
        expect(probe.writes?.failure).toBeUndefined();
    });

    it("says refused on a 403 and missing on a 404", async () => {
        const put = vi.spyOn(axios, "put").mockRejectedValueOnce(status(403));
        const { probe } = renderWrites(vi.fn(async () => undefined));
        act(() => probe.writes?.write([writeOf(1, { rank: 1 })]));
        await settle(80);
        expect(probe.writes?.failure).toBe("denied");

        put.mockRejectedValueOnce(status(404));
        act(() => probe.writes?.write([writeOf(2, { rank: 1 })]));
        // a new drop clears the hint of the last one
        expect(probe.writes?.failure).toBeUndefined();
        await settle(80);
        expect(probe.writes?.failure).toBe("missing");

        act(() => probe.writes?.dismissFailure());
        expect(probe.writes?.failure).toBeUndefined();
    });

    it("sends the writes of a drop one after another and stops at the first failure", async () => {
        const replies = [reply<{ data: IValues }>(), reply<{ data: IValues }>(), reply<{ data: IValues }>()];
        const put = vi.spyOn(axios, "put")
            .mockReturnValueOnce(replies[0].promise)
            .mockReturnValueOnce(replies[1].promise)
            .mockReturnValueOnce(replies[2].promise);
        const load = vi.fn(async () => undefined);
        const { probe } = renderWrites(load);

        act(() => probe.writes?.write([writeOf(1, { rank: 1 }), writeOf(2, { rank: 2 }), writeOf(3, { rank: 3 })]));
        expect(put).toHaveBeenCalledTimes(1);
        expect(probe.writes?.pending).toHaveLength(3);

        await act(async () => { replies[0].resolve(answer(1, { rank: 1 })); });
        expect(put).toHaveBeenCalledTimes(2);
        expect(put.mock.calls[1][0]).toBe(urlOf(jobHid(2)));

        await act(async () => { replies[1].reject(status(500)); });
        await settle(80);
        expect(put).toHaveBeenCalledTimes(2);
        // the answered first write waits for the load, the failed and the unsent one are gone
        expect(probe.writes?.failure).toBe("failed");
        expect(load).toHaveBeenCalledTimes(1);
        expect(probe.writes?.pending).toEqual([]);
    });

    it("keeps an answered write of a failed drop until the load, and drops the failed ones at once", async () => {
        const gateOfLoad = deferred<void>();
        vi.spyOn(axios, "put")
            .mockResolvedValueOnce(answer(1, { rank: 1 }))
            .mockRejectedValueOnce(status(500));
        const { probe } = renderWrites(() => gateOfLoad.promise);

        act(() => probe.writes?.write([writeOf(1, { rank: 1 }), writeOf(2, { rank: 2 }), writeOf(3, { rank: 3 })]));
        await settle(80);
        expect(probe.writes?.pending.map((write) => write.hid)).toEqual([jobHid(1)]);
        await act(async () => { gateOfLoad.resolve(); });
        await settle();
        expect(probe.writes?.pending).toEqual([]);
    });

    it("holds live loads while own writes run and loads once after the last write", async () => {
        const reply = deferred<{ data: IValues }>();
        vi.spyOn(axios, "put").mockReturnValue(reply.promise);
        const load = vi.fn(async () => undefined);
        const { probe } = renderWrites(load);

        act(() => probe.writes?.write([writeOf(1, { rank: 2 })]));
        // the echo of the write comes before the answer, and the arrival asks for a load
        echo(1);
        await act(async () => { await probe.gate?.through(load); });
        await act(async () => { await probe.gate?.through(load); });
        expect(load).not.toHaveBeenCalled();

        await act(async () => { reply.resolve(answer(1, { rank: 2 })); });
        await settle();
        expect(load).toHaveBeenCalledTimes(1);

        // no write runs, a live load goes through
        await act(async () => { await probe.gate?.through(load); });
        expect(load).toHaveBeenCalledTimes(2);
    });

    it("waits for the echo of its write before it loads, so a late echo gives no second load", async () => {
        vi.spyOn(axios, "put").mockResolvedValue(answer(1, { rank: 2 }));
        const load = vi.fn(async () => undefined);
        const { probe } = renderWrites(load, NOTHING, 5000);

        act(() => probe.writes?.write([writeOf(1, { rank: 2 })]));
        await settle(50);
        expect(load).not.toHaveBeenCalled();
        echo(1);
        // the arrival hears the echo too
        await act(async () => { await probe.gate?.through(load); });
        await settle();
        expect(load).toHaveBeenCalledTimes(1);
    });

    it("loads after the short wait when no echo comes", async () => {
        vi.spyOn(axios, "put").mockResolvedValue(answer(1, { rank: 2 }));
        const load = vi.fn(async () => undefined);
        const { probe } = renderWrites(load, NOTHING, 60);

        act(() => probe.writes?.write([writeOf(1, { rank: 2 })]));
        await settle(30);
        expect(load).not.toHaveBeenCalled();
        await settle(80);
        expect(load).toHaveBeenCalledTimes(1);
    });

    it("loads once more when a live load was wanted during its own load", async () => {
        vi.spyOn(axios, "put").mockResolvedValue(answer(1, { rank: 2 }));
        const firstLoad = deferred<void>();
        const load = vi.fn().mockReturnValueOnce(firstLoad.promise).mockResolvedValue(undefined);
        const { probe } = renderWrites(load as unknown as () => Promise<void>);

        act(() => probe.writes?.write([writeOf(1, { rank: 2 })]));
        await settle(80);
        expect(load).toHaveBeenCalledTimes(1);
        // another person saves a record while the planner loads
        await act(async () => { await probe.gate?.through(load as unknown as () => Promise<void>); });
        expect(load).toHaveBeenCalledTimes(1);
        await act(async () => { firstLoad.resolve(); });
        await settle();
        expect(load).toHaveBeenCalledTimes(2);
    });

    it("sends a drop that comes while another runs after it, and loads once for both", async () => {
        const reply = deferred<{ data: IValues }>();
        const put = vi.spyOn(axios, "put").mockReturnValueOnce(reply.promise).mockResolvedValueOnce(answer(2, { rank: 4 }));
        const load = vi.fn(async () => undefined);
        const { probe } = renderWrites(load);

        act(() => probe.writes?.write([writeOf(1, { rank: 2 })]));
        act(() => probe.writes?.write([writeOf(2, { rank: 4 })]));
        expect(put).toHaveBeenCalledTimes(1);
        expect(probe.writes?.pending).toHaveLength(2);

        await act(async () => { reply.resolve(answer(1, { rank: 2 })); });
        await settle(80);
        expect(put.mock.calls.map(([url]) => url)).toEqual([urlOf(jobHid(1)), urlOf(jobHid(2))]);
        expect(load).toHaveBeenCalledTimes(1);
        expect(probe.writes?.pending).toEqual([]);
    });

    it("drops the waiting drops too when a write fails", async () => {
        const first = reply<{ data: IValues }>();
        const put = vi.spyOn(axios, "put").mockReturnValueOnce(first.promise);
        const { probe } = renderWrites(vi.fn(async () => undefined));

        act(() => probe.writes?.write([writeOf(1, { rank: 2 })]));
        act(() => probe.writes?.write([writeOf(2, { rank: 4 })]));
        await act(async () => { first.reject(status(500)); });
        await settle(80);
        expect(put).toHaveBeenCalledTimes(1);
        expect(probe.writes?.pending).toEqual([]);
    });

    it("ends an answered write as soon as a load shows its values", async () => {
        vi.spyOn(axios, "put").mockResolvedValue(answer(1, { rank: 2 }));
        const neverLoads = deferred<void>();
        const { probe, rerender } = renderWrites(() => neverLoads.promise, [{ _hid: jobHid(1), rank: 1 }]);

        act(() => probe.writes?.write([writeOf(1, { rank: 2 })]));
        await settle(80);
        expect(probe.writes?.pending).toHaveLength(1);
        rerender([{ _hid: jobHid(1), rank: 2 }]);
        expect(probe.writes?.pending).toEqual([]);
    });

    it("sends a drop that comes during the wait for the echoes before it loads, and loads once", async () => {
        vi.spyOn(axios, "put").mockResolvedValueOnce(answer(1, { rank: 2 })).mockResolvedValueOnce(answer(2, { rank: 4 }));
        const load = vi.fn(async () => undefined);
        const { probe } = renderWrites(load, NOTHING, 5000);

        act(() => probe.writes?.write([writeOf(1, { rank: 2 })]));
        await settle(30);
        act(() => probe.writes?.write([writeOf(2, { rank: 4 })]));
        await settle(30);
        echo(1);
        await settle(30);
        expect(load).not.toHaveBeenCalled();
        echo(2);
        await settle(30);
        expect(load).toHaveBeenCalledTimes(1);
    });

    it("sends a drop that comes while the load after the writes runs, and loads again for it", async () => {
        const put = vi.spyOn(axios, "put").mockResolvedValueOnce(answer(1, { rank: 2 })).mockResolvedValueOnce(answer(2, { rank: 4 }));
        const firstLoad = deferred<void>();
        const load = vi.fn<() => Promise<void>>().mockReturnValueOnce(firstLoad.promise).mockResolvedValue(undefined);
        const { probe } = renderWrites(load);

        act(() => probe.writes?.write([writeOf(1, { rank: 2 })]));
        echo(1);
        await settle(30);
        expect(load).toHaveBeenCalledTimes(1);
        act(() => probe.writes?.write([writeOf(2, { rank: 4 })]));
        expect(put).toHaveBeenCalledTimes(1);

        await act(async () => { firstLoad.resolve(); });
        echo(2);
        await settle(80);
        expect(put.mock.calls.map(([url]) => url)).toEqual([urlOf(jobHid(1)), urlOf(jobHid(2))]);
        expect(load).toHaveBeenCalledTimes(2);
        expect(probe.writes?.pending).toEqual([]);
        expect(probe.writes?.busy).toBe(false);
    });

    it("keeps a later drop on its place while its own load runs, also when the records change in between", async () => {
        vi.spyOn(axios, "put").mockResolvedValueOnce(answer(1, { rank: 2 })).mockResolvedValueOnce(answer(2, { rank: 4 }));
        const secondLoad = deferred<void>();
        const load = vi.fn<() => Promise<void>>().mockResolvedValueOnce(undefined).mockReturnValueOnce(secondLoad.promise);
        const { probe, rerender } = renderWrites(load, [{ _hid: jobHid(1), rank: 1 }, { _hid: jobHid(2), rank: 1 }]);

        // the first drop ends with its load
        act(() => probe.writes?.write([writeOf(1, { rank: 2 })]));
        echo(1);
        await settle(30);
        expect(load).toHaveBeenCalledTimes(1);
        expect(probe.writes?.pending).toEqual([]);

        // the second drop is answered, and its load has not answered yet
        act(() => probe.writes?.write([writeOf(2, { rank: 4 })]));
        echo(2);
        await settle(30);
        expect(load).toHaveBeenCalledTimes(2);
        expect(probe.writes?.pending.map((write) => write.hid)).toEqual([jobHid(2)]);
        // another record changes, the loaded records do not show the drop yet
        rerender([{ _hid: jobHid(1), rank: 2, title: "changed" }, { _hid: jobHid(2), rank: 1 }]);
        expect(probe.writes?.pending.map((write) => write.hid)).toEqual([jobHid(2)]);

        await act(async () => { secondLoad.resolve(); });
        await settle();
        expect(probe.writes?.pending).toEqual([]);
    });

    it("says refused when the api answers 200 without the record", async () => {
        vi.spyOn(axios, "put").mockResolvedValue({ data: "" });
        const { probe } = renderWrites(vi.fn(async () => undefined));
        act(() => probe.writes?.write([writeOf(1, { rank: 2 })]));
        await settle(80);
        expect(probe.writes?.failure).toBe("denied");
        expect(probe.writes?.pending).toEqual([]);
    });

    it("does not count an echo it heard before the drop", async () => {
        vi.spyOn(axios, "put").mockResolvedValue(answer(1, { rank: 2 }));
        const load = vi.fn(async () => undefined);
        const { probe } = renderWrites(load, NOTHING, 5000);
        // another person saved the record a moment ago
        echo(1);

        act(() => probe.writes?.write([writeOf(1, { rank: 2 })]));
        await settle(50);
        expect(load).not.toHaveBeenCalled();
        echo(1);
        await settle(30);
        expect(load).toHaveBeenCalledTimes(1);
    });

    it("starts every drop with no echo heard, also after a drop that heard more echoes than it wrote", async () => {
        vi.spyOn(axios, "put").mockResolvedValue(answer(1, { rank: 2 }));
        const load = vi.fn(async () => undefined);
        const { probe } = renderWrites(load, NOTHING, 5000);

        act(() => probe.writes?.write([writeOf(1, { rank: 2 })]));
        echo(1);
        echo(1);
        await settle(50);
        expect(load).toHaveBeenCalledTimes(1);

        act(() => probe.writes?.write([writeOf(1, { rank: 2 })]));
        await settle(50);
        expect(load).toHaveBeenCalledTimes(1);
        echo(1);
        await settle(30);
        expect(load).toHaveBeenCalledTimes(2);
    });

    it("says refused when a false pin comes back true", async () => {
        vi.spyOn(axios, "put").mockResolvedValue(answer(1, { pinned: true }));
        const { probe } = renderWrites(vi.fn(async () => undefined));
        act(() => probe.writes?.write([writeOf(1, { pinned: false })]));
        await settle(80);
        expect(probe.writes?.failure).toBe("denied");
    });

    it("sends nothing for an empty drop", () => {
        const put = vi.spyOn(axios, "put");
        const load = vi.fn(async () => undefined);
        const { probe } = renderWrites(load);
        act(() => probe.writes?.write([]));
        expect(put).not.toHaveBeenCalled();
        expect(probe.writes?.busy).toBe(false);
    });
});

describe("shownRecordsOf", () => {
    const keys = { dateKey: "day", rankKey: "rank" };
    const window: IValues[] = [{ _hid: "a", day: "2026-11-23", rank: 2 }, { _hid: "b", day: "2026-11-24", rank: 1 }];
    const backlog: IValues[] = [{ _hid: "x", rank: 1 }, { _hid: "y", rank: 3 }];
    const pend = (hid: string, patch: Record<string, unknown>) => ({ id: hid, hid, patch });
    const ids = (records: ReadonlyArray<IValues>) => records.map((record) => record._hid);

    it("gives the loaded lists as they are without a pending write", () => {
        const shown = shownRecordsOf(window, backlog, [], keys, true);
        expect(shown.window).toBe(window);
        expect(shown.backlog).toBe(backlog);
    });

    it("moves a card with an emptied date into the backlog at its rank, and a dated backlog card into the window", () => {
        const shown = shownRecordsOf(window, backlog, [pend("a", { day: null, rank: 2 }), pend("x", { day: "2026-11-25" })], keys, true);
        expect(ids(shown.window)).toEqual(["b", "x"]);
        expect(ids(shown.backlog)).toEqual(["a", "y"]);
        expect(shown.window[1]).toEqual({ _hid: "x", rank: 1, day: "2026-11-25" });
    });

    it("sorts a backlog in rank order again, a card that moved in goes to its rank", () => {
        const shown = shownRecordsOf(window, backlog, [pend("a", { day: null, rank: 5 })], keys, true);
        expect(ids(shown.backlog)).toEqual(["x", "y", "a"]);
    });

    it("keeps the order of a backlog with its own sort and puts a card that moved in first", () => {
        const shown = shownRecordsOf(window, [{ _hid: "y", rank: 3 }, { _hid: "x", rank: 1 }], [pend("b", { day: "" })], keys, false);
        expect(ids(shown.backlog)).toEqual(["b", "y", "x"]);
    });

    it("shows a record that is in both lists once, as the window has it", () => {
        expect(ids(loadedRecordsOf([{ _hid: "a", day: "2026-11-23" }], [{ _hid: "a" }, { _hid: "x" }]))).toEqual(["a", "x"]);
        const shown = shownRecordsOf([{ _hid: "a", day: "2026-11-23" }], [{ _hid: "a" }], [pend("x", { rank: 1 })], keys, true);
        expect(ids(shown.window)).toEqual(["a"]);
        expect(shown.backlog).toEqual([]);
    });
});
