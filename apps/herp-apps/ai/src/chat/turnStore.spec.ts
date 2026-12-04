import { describe, expect, it } from "@jest/globals";
import type { ITurn } from "./turnStore.js";
import { ENDED_KEPT_MS, MAX_READERS_PER_TURN, MAX_RUNNING_PER_USER, createTurnStore } from "./turnStore.js";

/**
 * @file Specs of the turn store: turns bound to their caller, three running turns per user, the event
 * log with offsets and waiting readers, the byte limit per turn, stop, dropping a turn a minute after
 * its end, the count of readers per turn, and what the store still knows of a dropped turn: how it
 * ended.
 */

const ANNA = "Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa";
const BEN = "Content__system__users.bbbbbbbbbbbbbbbbbbbbbbbb";

function setup(options: { maxBytes?: number; maxEnded?: number } = {}) {
    let now = 1_000;
    const store = createTurnStore({ now: () => now, batchMs: 5, ...options });
    const start = (caller = ANNA, question = "Hi"): ITurn => {
        const turn = store.start({ caller, tenant: "t1", question, history: [] });
        if ("refused" in turn) throw new Error(`refused: ${turn.refused}`);
        return turn;
    };
    return { store, start, pass: (ms: number) => { now += ms; } };
}

describe("createTurnStore", () => {

    it("starts a turn with an id, its caller, tenant, question and earlier messages", () => {
        const { store } = setup();
        const turn = store.start({ caller: ANNA, tenant: "t1", question: "And now?", history: [{ role: "user", text: "Hi" }, { role: "assistant", text: "Hello" }] });

        if ("refused" in turn) throw new Error("refused");
        expect(turn.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
        expect(turn).toMatchObject({ caller: ANNA, tenant: "t1", question: "And now?", history: [{ role: "user", text: "Hi" }, { role: "assistant", text: "Hello" }] });
        expect(turn).not.toHaveProperty("conversation");
        expect(turn.signal.aborted).toBe(false);
    });

    it("gives a turn only to its caller", () => {
        const { store, start } = setup();
        const turn = start();

        expect(store.get(turn.id, ANNA)).toBe(turn);
        expect(store.get(turn.id, BEN)).toBeUndefined();
        expect(store.get("unknown", ANNA)).toBeUndefined();
    });

    it("runs three turns of a user at once and refuses the fourth, not of another user", () => {
        const { store, start } = setup();
        start(ANNA, "one");
        start(ANNA, "two");
        start(ANNA, "three");

        expect(MAX_RUNNING_PER_USER).toBe(3);
        expect(store.start({ caller: ANNA, tenant: "t1", question: "x", history: [] })).toEqual({ refused: "limit" });
        expect("refused" in store.start({ caller: BEN, tenant: "t1", question: "x", history: [] })).toBe(false);
    });

    it("lets a user start again once a turn is done", () => {
        const { store, start } = setup();
        const turn = start();
        start();
        start();
        store.append(turn, { type: "done", state: "done" });

        expect(store.isDone(turn)).toBe(true);
        expect("refused" in store.start({ caller: ANNA, tenant: "t1", question: "next", history: [] })).toBe(false);
    });

    it("numbers the events and reads them from an offset", async () => {
        const { store, start } = setup();
        const turn = start();
        store.append(turn, { type: "text", text: "a" });
        store.append(turn, { type: "text", text: "b" });

        await expect(store.read(turn, 0, 0)).resolves.toEqual({
            events: [{ seq: 0, type: "text", text: "a" }, { seq: 1, type: "text", text: "b" }], next: 2, done: false,
        });
        await expect(store.read(turn, 1, 0)).resolves.toEqual({ events: [{ seq: 1, type: "text", text: "b" }], next: 2, done: false });
        await expect(store.read(turn, 2, 0)).resolves.toEqual({ events: [], next: 2, done: false });
        await expect(store.read(turn, 99, 0)).resolves.toEqual({ events: [], next: 2, done: false });
    });

    it("holds a read until an event comes, and batches what follows shortly", async () => {
        const { store, start } = setup();
        const turn = start();
        const read = store.read(turn, 0, 2_000);

        store.append(turn, { type: "text", text: "a" });
        store.append(turn, { type: "text", text: "b" });

        await expect(read).resolves.toEqual({
            events: [{ seq: 0, type: "text", text: "a" }, { seq: 1, type: "text", text: "b" }], next: 2, done: false,
        });
    });

    it("answers an empty read after the wait", async () => {
        const { store, start } = setup();
        const turn = start();
        const started = Date.now();

        await expect(store.read(turn, 0, 40)).resolves.toEqual({ events: [], next: 0, done: false });
        expect(Date.now() - started).toBeGreaterThanOrEqual(35);
    });

    it("answers a read of a finished turn at once and says done", async () => {
        const { store, start } = setup();
        const turn = start();
        store.append(turn, { type: "done", state: "stopped" });

        await expect(store.read(turn, 0, 2_000)).resolves.toEqual({ events: [{ seq: 0, type: "done", state: "stopped" }], next: 1, done: true });
        await expect(store.read(turn, 1, 2_000)).resolves.toEqual({ events: [], next: 1, done: true });
    });

    it("wakes a waiting read when the turn ends", async () => {
        const { store, start } = setup();
        const turn = start();
        const read = store.read(turn, 0, 2_000);

        store.append(turn, { type: "done", state: "done" });

        await expect(read).resolves.toMatchObject({ next: 1, done: true });
    });

    it("takes no event after the end", () => {
        const { store, start } = setup();
        const turn = start();
        store.append(turn, { type: "done", state: "done" });

        expect(store.append(turn, { type: "text", text: "late" })).toBe(false);
    });

    it("refuses text over the byte limit of a turn, but always takes the error and the end", async () => {
        const { store, start } = setup({ maxBytes: 100 });
        const turn = start();

        expect(store.append(turn, { type: "text", text: "x".repeat(50) })).toBe(true);
        expect(store.append(turn, { type: "text", text: "y".repeat(80) })).toBe(false);
        expect(store.append(turn, { type: "error", message: "too long" })).toBe(true);
        expect(store.append(turn, { type: "done", state: "error" })).toBe(true);
        await expect(store.read(turn, 0, 0)).resolves.toMatchObject({ next: 3, done: true });
    });

    it("stops a turn through its signal", () => {
        const { store, start } = setup();
        const turn = start();

        store.stop(turn);

        expect(turn.signal.aborted).toBe(true);
    });

    it("drops a turn 60 seconds after its end, not before and not while it runs", () => {
        const { store, start, pass } = setup();
        const done = start();
        const running = start();
        store.append(done, { type: "done", state: "done" });

        pass(59_000);
        expect(store.get(done.id, ANNA)).toBe(done);
        pass(1_000);
        expect(store.get(done.id, ANNA)).toBeUndefined();
        expect(store.get(running.id, ANNA)).toBe(running);
    });

    it("lets four readers into a turn and refuses the fifth until one leaves", () => {
        const { store, start } = setup();
        const turn = start();
        const leave = Array.from({ length: MAX_READERS_PER_TURN }, () => store.enter(turn));

        expect(MAX_READERS_PER_TURN).toBe(4);
        expect(leave.every((left) => typeof left === "function")).toBe(true);
        expect(store.enter(turn)).toBeUndefined();

        leave[0]?.();
        // Leaving twice frees one place only.
        leave[0]?.();
        expect(typeof store.enter(turn)).toBe("function");
        expect(store.enter(turn)).toBeUndefined();
    });

    it("counts the readers of each turn on their own", () => {
        const { store, start } = setup();
        const first = start();
        const second = start();
        for (let i = 0; i < MAX_READERS_PER_TURN; i++) store.enter(first);

        expect(store.enter(first)).toBeUndefined();
        expect(typeof store.enter(second)).toBe("function");
    });

    it("knows of a dropped turn how it ended, for its caller only", () => {
        const { store, start, pass } = setup();
        const stopped = start();
        const failed = start();
        store.append(stopped, { type: "done", state: "stopped" });
        store.append(failed, { type: "done", state: "error" });

        // While the turn is there its events tell the end.
        expect(store.ended(stopped.id, ANNA)).toBeUndefined();
        pass(60_000);
        expect(store.get(stopped.id, ANNA)).toBeUndefined();
        expect(store.ended(stopped.id, ANNA)).toEqual({ state: "stopped" });
        expect(store.ended(failed.id, ANNA)).toEqual({ state: "error" });
        expect(store.ended(stopped.id, BEN)).toBeUndefined();
        expect(store.ended("unknown", ANNA)).toBeUndefined();
    });

    it("forgets a dropped turn an hour after its end", () => {
        const { store, start, pass } = setup();
        const turn = start();
        store.append(turn, { type: "done", state: "done" });

        pass(ENDED_KEPT_MS - 1);
        expect(store.ended(turn.id, ANNA)).toEqual({ state: "done" });
        pass(1);
        expect(store.ended(turn.id, ANNA)).toBeUndefined();
    });

    it("keeps at most a set number of dropped turns, the newest", () => {
        const { store, start, pass } = setup({ maxEnded: 2 });
        const ids: string[] = [];
        for (let n = 1; n <= 3; n++) {
            const turn = start();
            store.append(turn, { type: "done", state: "done" });
            ids.push(turn.id);
            pass(1_000);
        }
        pass(60_000);

        expect(store.ended(ids[0], ANNA)).toBeUndefined();
        expect(store.ended(ids[1], ANNA)).toBeDefined();
        expect(store.ended(ids[2], ANNA)).toBeDefined();
    });

    it("keeps nothing between two stores", () => {
        const first = setup();
        const second = setup();
        const turn = first.start();

        expect(second.store.get(turn.id, ANNA)).toBeUndefined();
    });
});
