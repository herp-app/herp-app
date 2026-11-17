import { mapWithConcurrency } from "./concurrency.js";

describe("mapWithConcurrency", () => {

    it("keeps input order and never exceeds the limit", async () => {
        let running = 0;
        let peak = 0;
        const results = await mapWithConcurrency([30, 5, 20, 1, 10], 2, async (delay, index) => {
            running++;
            peak = Math.max(peak, running);
            await new Promise((resolve) => setTimeout(resolve, delay));
            running--;
            return `${index}:${delay}`;
        });

        expect(results).toEqual(["0:30", "1:5", "2:20", "3:1", "4:10"]);
        expect(peak).toBe(2);
    });


    it("handles an empty list and a limit below one", async () => {
        expect(await mapWithConcurrency([], 4, async (x: number) => x)).toEqual([]);
        expect(await mapWithConcurrency([1, 2], 0, async (x) => x * 2)).toEqual([2, 4]);
    });


    it("rejects with the first failing task", async () => {
        await expect(mapWithConcurrency([1, 2, 3], 3, async (x) => {
            if (x === 2) { throw new Error("two"); }
            return x;
        })).rejects.toThrow("two");
    });
});
