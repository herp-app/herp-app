import { memoizePerKey } from "./memoizePerKey.js";

describe("memoizePerKey", () => {

    it("computes once per key and shares the result", async () => {
        const memo = new WeakMap<object, Promise<number>>();
        const key = {};
        let calls = 0;
        const compute = async () => ++calls;

        const [first, second] = await Promise.all([
            memoizePerKey(memo, key, compute, 0),
            memoizePerKey(memo, key, compute, 0),
        ]);

        expect(first).toBe(1);
        expect(second).toBe(1);
        expect(await memoizePerKey(memo, {}, compute, 0)).toBe(2);
    });

    it("answers the fallback for a failure and computes again on the next call", async () => {
        const memo = new WeakMap<object, Promise<string>>();
        const key = {};
        const outcomes = [() => Promise.reject(new Error("unavailable")), () => Promise.resolve("loaded")];

        expect(await memoizePerKey(memo, key, () => outcomes[0](), "none")).toBe("none");
        expect(await memoizePerKey(memo, key, () => outcomes[1](), "none")).toBe("loaded");
    });

    it("treats a computation that throws at once like a failure", async () => {
        const memo = new WeakMap<object, Promise<boolean>>();
        const key = {};

        expect(await memoizePerKey(memo, key, () => { throw new Error("broken"); }, false)).toBe(false);
        expect(await memoizePerKey(memo, key, async () => true, false)).toBe(true);
    });
});
