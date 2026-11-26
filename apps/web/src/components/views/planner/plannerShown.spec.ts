import type { IValues } from "herp-types";
import { describe, expect, it } from "vitest";
import { loadedRecordsOf, shownRecordsOf } from "./plannerShown";

/**
 * @file Tests the records a planner shows. The shown records lay the pending writes over the loaded
 * ones, and a card moves between the days and the backlog by its date.
 */

describe("shownRecordsOf", () => {
    const keys = { dateKey: "day", rankKey: "rank" };
    const window: IValues[] = [{ _hid: "a", day: "2026-11-23", rank: 2 }, { _hid: "b", day: "2026-11-24", rank: 1 }];
    const backlog: IValues[] = [{ _hid: "x", rank: 1 }, { _hid: "y", rank: 3 }];
    const pend = (hid: string, patch: Record<string, unknown>) => ({ id: hid, hid, patch });
    const ids = (records: ReadonlyArray<IValues>) => records.map((record) => record._hid);

    it("gives the loaded lists as they are without a pending write", () => {
        const shown = shownRecordsOf(window, backlog, [], keys, true);
        expect(shown.window).toBe(window);
        expect(shown.backlog).toBe(backlog);
    });

    it("moves a card with an emptied date into the backlog at its rank, and a dated backlog card into the window", () => {
        const shown = shownRecordsOf(window, backlog, [pend("a", { day: null, rank: 2 }), pend("x", { day: "2026-11-25" })], keys, true);
        expect(ids(shown.window)).toEqual(["b", "x"]);
        expect(ids(shown.backlog)).toEqual(["a", "y"]);
        expect(shown.window[1]).toEqual({ _hid: "x", rank: 1, day: "2026-11-25" });
    });

    it("sorts a backlog in rank order again, a card that moved in goes to its rank", () => {
        const shown = shownRecordsOf(window, backlog, [pend("a", { day: null, rank: 5 })], keys, true);
        expect(ids(shown.backlog)).toEqual(["x", "y", "a"]);
    });

    it("keeps the order of a backlog with its own sort and puts a card that moved in first", () => {
        const shown = shownRecordsOf(window, [{ _hid: "y", rank: 3 }, { _hid: "x", rank: 1 }], [pend("b", { day: "" })], keys, false);
        expect(ids(shown.backlog)).toEqual(["b", "y", "x"]);
    });

    it("shows a record that is in both lists once, as the window has it", () => {
        expect(ids(loadedRecordsOf([{ _hid: "a", day: "2026-11-23" }], [{ _hid: "a" }, { _hid: "x" }]))).toEqual(["a", "x"]);
        const shown = shownRecordsOf([{ _hid: "a", day: "2026-11-23" }], [{ _hid: "a" }], [pend("x", { rank: 1 })], keys, true);
        expect(ids(shown.window)).toEqual(["a"]);
        expect(shown.backlog).toEqual([]);
    });
});
