import { describe, expect, it } from "@jest/globals";
import { createStore } from "jotai";
import { createTurnKeeper, turnKeeperAtom } from "./turnKeeper.js";

/**
 * @file Specs of the turn keeper: it goes on reading a running turn after its chat left the screen,
 * reads each turn once, stops when a chat takes the turn back and forgets a turn whose reading
 * ended. One keeper serves every chat of the page.
 */

const TURN = "0b0e7c5e-3f0a-4c0e-9d57-0d6c1f1f2a10";
const OTHER = "7d1b6f0a-52a4-4b53-8f2e-6a55f0f6b9a1";

/** A read that ends when the test says so, or fails when its signal fires. */
function reader() {
    const signals: AbortSignal[] = [];
    const ends: Array<{ resolve(): void; reject(error: Error): void }> = [];
    const read = (signal: AbortSignal) => new Promise<void>((resolve, reject) => {
        signals.push(signal);
        ends.push({ resolve, reject });
    });
    return { read, signals, ends };
}

/** Lets the keeper notice that a read ended. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("createTurnKeeper", () => {

    it("reads a turn it is given, with a signal that has not fired", () => {
        const keeper = createTurnKeeper();
        const { read, signals } = reader();

        keeper.keep(TURN, read);

        expect(signals).toHaveLength(1);
        expect(signals[0].aborted).toBe(false);
        expect(keeper.keeps(TURN)).toBe(true);
        expect(keeper.keeps(OTHER)).toBe(false);
    });

    it("reads a turn once, however often it is given", () => {
        const keeper = createTurnKeeper();
        const { read, signals } = reader();

        keeper.keep(TURN, read);
        keeper.keep(TURN, read);
        keeper.keep(OTHER, read);

        expect(signals).toHaveLength(2);
    });

    it("stops reading when a chat takes the turn back", () => {
        const keeper = createTurnKeeper();
        const { read, signals } = reader();
        keeper.keep(TURN, read);
        keeper.keep(OTHER, read);

        keeper.release(TURN);

        expect(signals[0].aborted).toBe(true);
        expect(signals[1].aborted).toBe(false);
        expect(keeper.keeps(TURN)).toBe(false);
        expect(keeper.keeps(OTHER)).toBe(true);
        // Nothing to take back is no error.
        expect(() => keeper.release(TURN)).not.toThrow();
    });

    it("forgets a turn whose reading ended, well or not, and can keep it again", async () => {
        const keeper = createTurnKeeper();
        const { read, signals, ends } = reader();
        keeper.keep(TURN, read);
        keeper.keep(OTHER, read);

        ends[0].resolve();
        ends[1].reject(new Error("Failed to fetch"));
        await settle();

        expect(keeper.keeps(TURN)).toBe(false);
        expect(keeper.keeps(OTHER)).toBe(false);
        keeper.keep(TURN, read);
        expect(signals).toHaveLength(3);
    });

    it("keeps a turn that was given again while its first reading still ends", async () => {
        const keeper = createTurnKeeper();
        const { read, ends } = reader();
        keeper.keep(TURN, read);
        keeper.release(TURN);
        keeper.keep(TURN, read);

        ends[0].reject(new Error("aborted"));
        await settle();

        expect(keeper.keeps(TURN)).toBe(true);
    });

    it("survives a read that throws at once", async () => {
        const keeper = createTurnKeeper();

        expect(() => keeper.keep(TURN, () => { throw new Error("no api"); })).not.toThrow();
        await settle();
        expect(keeper.keeps(TURN)).toBe(false);
    });
});

describe("turnKeeperAtom", () => {

    it("gives every store the same keeper, so a turn outlives the chat that started it", () => {
        expect(createStore().get(turnKeeperAtom)).toBe(createStore().get(turnKeeperAtom));
    });
});
