import { currentRequestTiming, runWithRequestTiming, timed, timedSync } from "./requestTiming.js";

describe("requestTiming", () => {

    it("accumulates timed tasks of one request into the Server-Timing header", async () => {
        const header = await new Promise<string>((resolve) => {
            runWithRequestTiming(() => {
                // The store must survive the async hops a request goes through.
                setImmediate(async () => {
                    await timed("db", () => new Promise<void>((r) => setTimeout(r, 5)));
                    await timed("db", () => Promise.resolve());
                    timedSync("build", () => undefined);
                    resolve(currentRequestTiming()!.toHeader());
                });
            });
        });

        expect(header).toMatch(/^db;dur=\d+\.\d;desc="2x", build;dur=\d+\.\d;desc="1x", total;dur=\d+\.\d$/);
        const dbDuration = Number(/db;dur=([\d.]+)/.exec(header)![1]);
        expect(dbDuration).toBeGreaterThanOrEqual(4);
    });


    it("runs untimed outside a request", async () => {
        expect(currentRequestTiming()).toBeUndefined();
        expect(await timed("db", () => Promise.resolve(42))).toBe(42);
        expect(timedSync("build", () => "built")).toBe("built");
    });


    it("records a task that throws", async () => {
        await new Promise<void>((resolve) => {
            runWithRequestTiming(async () => {
                await expect(timed("db", () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
                expect(() => timedSync("build", () => { throw new Error("sync boom"); })).toThrow("sync boom");
                expect(currentRequestTiming()!.toHeader()).toMatch(/^db;dur=[\d.]+;desc="1x", build;dur=[\d.]+;desc="1x", total;/);
                resolve();
            });
        });
    });
});
