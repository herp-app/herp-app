import { describe, expect, it } from "@jest/globals";
import { createTurnStore } from "./turnStore.js";
import { streamTurn } from "./turnStream.js";

/**
 * @file Specs of the turn stream's loop apart from HTTP: it stops writing as soon as the client is
 * gone, and it never writes a last frame to a client that left.
 */

const ANNA = "Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa";

function startedTurn() {
    const store = createTurnStore({ batchMs: 0 });
    const turn = store.start({ caller: ANNA, tenant: undefined, question: "Hi", history: [] });
    if ("refused" in turn) throw new Error("the turn did not start");
    return { store, turn };
}

describe("streamTurn", () => {

    it("stops when the client is gone and writes nothing more", async () => {
        const { store, turn } = startedTurn();
        const written: string[] = [];
        let open = true;

        const stream = streamTurn({
            store,
            turn,
            after: 0,
            write: (frame) => { written.push(frame); },
            isOpen: () => open,
            keepAliveMs: 20,
            reconnectMs: 10_000,
        });
        await new Promise((resolve) => setTimeout(resolve, 30));
        open = false;
        store.append(turn, { type: "text", text: "late" });
        await stream;

        expect(written[0]).toBe(": open\n\n");
        expect(written.join("")).not.toContain("late");
        expect(written.join("")).not.toContain("event:");
    });

    it("writes nothing at all for a client that left before the stream began", async () => {
        const { store, turn } = startedTurn();
        const written: string[] = [];

        await streamTurn({ store, turn, after: 0, write: (frame) => { written.push(frame); }, isOpen: () => false, keepAliveMs: 20, reconnectMs: 10_000 });

        expect(written).toEqual([]);
    });
});
