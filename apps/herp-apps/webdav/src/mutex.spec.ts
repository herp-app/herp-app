import KeyedMutex from "./mutex.js";

/** A deterministic async gap that yields to the microtask/timer queue. */
function tick(ms = 0): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("KeyedMutex", () => {
    it("serialises same-key tasks — no interleaving", async () => {
        const mutex = new KeyedMutex();
        const events: Array<string> = [];

        const critical = async (id: string): Promise<void> => {
            events.push(`${id}:start`);
            await tick(5); // window in which a naive impl would interleave
            events.push(`${id}:end`);
        };

        await Promise.all([
            mutex.runExclusive("k", () => critical("A")),
            mutex.runExclusive("k", () => critical("B")),
            mutex.runExclusive("k", () => critical("C")),
        ]);

        // Each start is immediately followed by its own end.
        expect(events).toEqual(["A:start", "A:end", "B:start", "B:end", "C:start", "C:end"]);
    });

    it("reproduces + prevents a lost update on a shared array", async () => {
        const mutex = new KeyedMutex();
        let store: Array<string> = [];

        // Read-modify-write with an await gap — the classic race.
        const append = async (value: string): Promise<void> => {
            const current = [...store];
            await tick(3);
            store = [...current, value];
        };

        await Promise.all([
            mutex.runExclusive("rec:field", () => append("X")),
            mutex.runExclusive("rec:field", () => append("Y")),
            mutex.runExclusive("rec:field", () => append("Z")),
        ]);

        expect(store.sort()).toEqual(["X", "Y", "Z"]);
    });

    it("runs different keys concurrently", async () => {
        const mutex = new KeyedMutex();
        const order: Array<string> = [];

        await Promise.all([
            mutex.runExclusive("a", async () => {
                order.push("a:start");
                await tick(10);
                order.push("a:end");
            }),
            mutex.runExclusive("b", async () => {
                order.push("b:start");
                await tick(1);
                order.push("b:end");
            }),
        ]);

        // b (fast, different key) finishes before a — they did not serialise.
        expect(order).toEqual(["a:start", "b:start", "b:end", "a:end"]);
    });

    it("keeps the queue alive when a task throws", async () => {
        const mutex = new KeyedMutex();
        const ran: Array<string> = [];

        const first = mutex.runExclusive("k", async () => {
            ran.push("first");
            throw new Error("boom");
        });
        const second = mutex.runExclusive("k", async () => {
            ran.push("second");
        });

        await expect(first).rejects.toThrow("boom");
        await second;
        expect(ran).toEqual(["first", "second"]);
    });

    it("does not leak keys after settling", async () => {
        const mutex = new KeyedMutex();
        await mutex.runExclusive("one", async () => undefined);
        await mutex.runExclusive("two", async () => undefined);
        // Internal map should be empty once nothing is queued.
        expect((mutex as unknown as { _tails: Map<string, unknown> })._tails.size).toBe(0);
    });
});
