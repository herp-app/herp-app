import { describe, it, expect } from "@jest/globals";
import ChangeRuns from "./changeRuns.js";

/**
 * @file Specs of ChangeRuns: the change events of one record run one after another, a second event
 * of the same row that comes in before its run started is dropped, and one that comes in while the
 * row runs brings exactly one more run.
 */

/** A promise and the function that settles it, to hold a run open. */
function gate(): { wait: Promise<void>; open: () => void } {
    let open = () => {};
    const wait = new Promise<void>((resolve) => { open = resolve; });
    return { wait, open };
}

describe("ChangeRuns", () => {
    it("runs the tasks of one record one after another", async () => {
        const runs = new ChangeRuns();
        const log: string[] = [];
        const first = gate();
        const a = runs.schedule("invoice:1", "BRRC:1", async () => { log.push("a start"); await first.wait; log.push("a end"); });
        const b = runs.schedule("invoice:1", "BRRCX:1", async () => { log.push("b"); });
        await Promise.resolve();
        expect(log).toEqual(["a start"]);
        first.open();
        await Promise.all([a, b]);
        expect(log).toEqual(["a start", "a end", "b"]);
    });

    it("drops an event of a row whose run has not started yet", async () => {
        const runs = new ChangeRuns();
        const first = gate();
        let count = 0;
        const running = runs.schedule("invoice:1", "BRRC:1", async () => { await first.wait; });
        const queued = runs.schedule("invoice:1", "BRRC:2", async () => { count += 1; });
        const dropped = runs.schedule("invoice:1", "BRRC:2", async () => { count += 1; });
        expect(dropped).toBeUndefined();
        first.open();
        await Promise.all([running, queued]);
        expect(count).toBe(1);
    });

    it("runs a row once more when it changed while it ran", async () => {
        const runs = new ChangeRuns();
        const first = gate();
        const seen: string[] = [];
        let value = "first";
        const one = runs.schedule("invoice:1", "BRRC:1", async () => { await first.wait; seen.push(value); });
        // Started: the next events of the row bring one more run, which reads the newest state.
        await Promise.resolve();
        await Promise.resolve();
        value = "second";
        const two = runs.schedule("invoice:1", "BRRC:1", async () => { seen.push(value); });
        value = "third";
        const three = runs.schedule("invoice:1", "BRRC:1", async () => { seen.push(value); });
        expect(three).toBeUndefined();
        first.open();
        await Promise.all([one, two]);
        expect(seen).toEqual(["third", "third"]);
    });

    it("runs different records side by side", async () => {
        const runs = new ChangeRuns();
        const first = gate();
        const log: string[] = [];
        const a = runs.schedule("invoice:1", "BRRC:1", async () => { await first.wait; log.push("1"); });
        const b = runs.schedule("invoice:2", "BRRC:2", async () => { log.push("2"); });
        await b;
        expect(log).toEqual(["2"]);
        first.open();
        await a;
        expect(log).toEqual(["2", "1"]);
    });

    it("keeps running a record after a failed run", async () => {
        const runs = new ChangeRuns();
        const failed = runs.schedule("invoice:1", "BRRC:1", async () => { throw new Error("herp down"); });
        let ran = false;
        const next = runs.schedule("invoice:1", "BRRCX:1", async () => { ran = true; });
        await expect(failed).rejects.toThrow("herp down");
        await next;
        expect(ran).toBe(true);
    });
});
