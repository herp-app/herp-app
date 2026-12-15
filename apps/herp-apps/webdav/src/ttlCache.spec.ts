import TtlCache from "./ttlCache.js";

/**
 * @file Specs of the short listing cache: callers at the same time share one load, a value is reused
 * for the window, and the window starts when the load is done, so a slow load is never started twice.
 */

function tick(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("TtlCache", () => {
    it("coalesces concurrent callers into a single factory run", async () => {
        const cache = new TtlCache<number>(1000);
        let calls = 0;
        const factory = async (): Promise<number> => {
            calls += 1;
            await tick(10);
            return 42;
        };

        const results = await Promise.all([
            cache.get("k", factory),
            cache.get("k", factory),
            cache.get("k", factory),
        ]);

        expect(results).toEqual([42, 42, 42]);
        expect(calls).toBe(1); // single flight
    });

    it("serves a cached value within the TTL, re-queries after it", async () => {
        const cache = new TtlCache<number>(30);
        let calls = 0;
        const factory = async (): Promise<number> => {
            calls += 1;
            return calls;
        };

        expect(await cache.get("k", factory)).toBe(1);
        expect(await cache.get("k", factory)).toBe(1); // cached
        expect(calls).toBe(1);

        await tick(45); // past the TTL
        expect(await cache.get("k", factory)).toBe(2); // re-queried
        expect(calls).toBe(2);
    });

    it("shares a load that takes longer than the window", async () => {
        const cache = new TtlCache<number>(20);
        let calls = 0;
        const factory = async (): Promise<number> => {
            calls += 1;
            await tick(60);
            return calls;
        };

        const first = cache.get("k", factory);
        await tick(35); // past the window, the load still runs
        const second = cache.get("k", factory);
        expect(await Promise.all([first, second])).toEqual([1, 1]);
        expect(calls).toBe(1);
    });

    it("starts the window when the load is done", async () => {
        const cache = new TtlCache<number>(30);
        let calls = 0;
        const factory = async (): Promise<number> => {
            calls += 1;
            await tick(50);
            return calls;
        };

        expect(await cache.get("k", factory)).toBe(1);
        expect(await cache.get("k", factory)).toBe(1); // 50 ms after the start, but just done
        expect(calls).toBe(1);

        await tick(45);
        expect(await cache.get("k", factory)).toBe(2);
    });

    it("keeps distinct keys independent", async () => {
        const cache = new TtlCache<string>(1000);
        expect(await cache.get("a", async () => "A")).toBe("A");
        expect(await cache.get("b", async () => "B")).toBe("B");
    });

    it("does not cache a rejected factory — next caller retries", async () => {
        const cache = new TtlCache<number>(1000);
        let calls = 0;
        const factory = async (): Promise<number> => {
            calls += 1;
            if (calls === 1) throw new Error("boom");
            return 7;
        };

        await expect(cache.get("k", factory)).rejects.toThrow("boom");
        expect(await cache.get("k", factory)).toBe(7); // retried, not the cached error
        expect(calls).toBe(2);
    });

    it("is a pass-through when disabled (ttl <= 0)", async () => {
        const cache = new TtlCache<number>(0);
        let calls = 0;
        const factory = async (): Promise<number> => {
            calls += 1;
            return calls;
        };
        expect(await cache.get("k", factory)).toBe(1);
        expect(await cache.get("k", factory)).toBe(2); // no caching
        expect(calls).toBe(2);
    });
});
