import { jest } from "@jest/globals";
import type { PreparedFieldValues } from "../schemas/ISchema.js";
import type { ICounterDraw } from "./CounterService.js";

/**
 * @file Tests of writeWithCounters: a failed write gives its counter numbers back, a write refused
 * because a counter-filled value is taken draws again (up to three attempts) and keeps the taken
 * numbers consumed.
 */

const release = jest.fn<(draw: ICounterDraw) => Promise<boolean>>();

jest.unstable_mockModule("./CounterService.js", () => ({
    default: { getInstance: () => ({ release }) },
}));

const { writeWithCounters } = await import("./writeWithCounters.js");
const { default: UniqueViolationError } = await import("../systemLogMessages/UniqueViolationError.js");
const { default: SystemLogMessageService } = await import("../systemLogMessages/SystemLogMessageService.js");

describe("writeWithCounters", () => {
    let drawn = 0;
    /** A preparation pass whose `sku` drew the next value of `productSku`. */
    const prepare = async (): Promise<PreparedFieldValues> => {
        drawn += 1;
        const draw: ICounterDraw = { name: "productSku", value: drawn, periodKey: null };
        return new Map([["sku", { values: {}, indices: { productSku: drawn }, counterDraws: [draw] }]]);
    };
    const taken = (fields: Array<string>) => new UniqueViolationError({ collection: "masterdata__productVariant", fields });

    beforeEach(() => {
        drawn = 0;
        release.mockReset();
        release.mockResolvedValue(true);
        jest.spyOn(SystemLogMessageService.getInstance(), "log")
            .mockImplementation((entry) => ({ id: "test", category: "data", ...entry }) as ReturnType<ReturnType<typeof SystemLogMessageService.getInstance>["log"]>);
    });

    it("gives the numbers back when the write fails", async () => {
        await expect(writeWithCounters("variants", prepare, async () => { throw new Error("database down"); }))
            .rejects.toThrow("database down");

        expect(release).toHaveBeenCalledWith({ name: "productSku", value: 1, periodKey: null });
    });

    it("draws again when the counter-filled value is taken, keeping the taken number consumed", async () => {
        const write = jest.fn<(prepared: PreparedFieldValues) => Promise<string>>()
            .mockRejectedValueOnce(taken(["sku"]))
            .mockResolvedValueOnce("stored");

        expect(await writeWithCounters("variants", prepare, write)).toBe("stored");
        expect(write).toHaveBeenCalledTimes(2);
        expect(release).not.toHaveBeenCalled();
    });

    it("gives up after three taken values", async () => {
        await expect(writeWithCounters("variants", prepare, async () => { throw taken(["sku"]); }))
            .rejects.toBeInstanceOf(UniqueViolationError);

        expect(drawn).toBe(3);
        expect(release).not.toHaveBeenCalled();
    });

    it("treats a taken value of another field as a plain failure", async () => {
        await expect(writeWithCounters("variants", prepare, async () => { throw taken(["averpSku"]); }))
            .rejects.toBeInstanceOf(UniqueViolationError);

        expect(drawn).toBe(1);
        expect(release).toHaveBeenCalledTimes(1);
    });
});
