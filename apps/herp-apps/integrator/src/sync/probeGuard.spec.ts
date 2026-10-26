import type { ISyncTableStatus } from "../adapterTable/AdapterTable.js";
import { describe, it, expect } from "@jest/globals";
import { PROBE_BUSY_ERROR, refuseProbeWhenBusy } from "./probeGuard.js";

function status(state: ISyncTableStatus["status"]): ISyncTableStatus {
    return { name: "articles", numberOfElements: 10, processedElements: 3, donePercentage: 30, status: state };
}

describe("refuseProbeWhenBusy", () => {
    it("refuses while the table is busy with a run this task did not start", () => {
        const refused = refuseProbeWhenBusy(status("busy"), false);
        expect(refused).toEqual({ ...status("busy"), error: PROBE_BUSY_ERROR });
        expect(refused?.error).toContain("table busy");
    });

    it("lets the in-flight guard answer when the busy run is the task's own", () => {
        expect(refuseProbeWhenBusy(status("busy"), true)).toBeUndefined();
    });

    it("lets a probe start on an idle, done, errored or unknown table", () => {
        expect(refuseProbeWhenBusy(status("idle"), false)).toBeUndefined();
        expect(refuseProbeWhenBusy(status("done"), false)).toBeUndefined();
        expect(refuseProbeWhenBusy(status("error"), false)).toBeUndefined();
        expect(refuseProbeWhenBusy(undefined, false)).toBeUndefined();
    });
});
