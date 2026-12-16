import type EventLog from "./EventLog.js";
import TestSetup from "../../../test/TestSetup.js";
import EventLogService from "./EventLogService.js";
import { emitContentEvent } from "./emitContentEvent.js";
import { runWithJobCause } from "../utils/jobCause.js";

/**
 * @file Specs of the content bus emitter: a write made while a workflow job runs carries that job
 * and its priority as the cause of the change, so the workflows it starts can run in the
 * background like the job. A write outside of a job carries no cause.
 */

describe("emitContentEvent", () => {

    const test = new TestSetup();

    beforeAll(async () => { await test.beforeAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); });
    afterAll(async () => { await test.afterAll(); });

    /** The data of the content event a write emits. */
    function dataOf(write: () => void): Record<string, unknown> | undefined {
        let data: Record<string, unknown> | undefined;
        const listener = (event: EventLog) => { data = event.values.payload?.data as Record<string, unknown> | undefined; };
        EventLogService.getInstance().on(["content", "spec"], ["update"], listener);
        try {
            write();
        } finally {
            EventLogService.getInstance().off(listener);
        }
        return data;
    }

    const write = () => emitContentEvent({
        action: "update",
        bundle: "spec",
        entity: "orders",
        hid: "Content__spec__orders.6b2200000000000000000b01",
        before: { _hid: "Content__spec__orders.6b2200000000000000000b01", amount: 1 },
        after: { _hid: "Content__spec__orders.6b2200000000000000000b01", amount: 2 },
        actor: "Content__system__users.60225da27a5b7d4bff0bf776",
    });

    it("names the running job and its priority as the cause of a write it makes", async () => {
        const data = await runWithJobCause({ job: "WorkflowJob.6b2200000000000000000001", background: true }, async () => dataOf(write));
        expect(data?.cause).toEqual({ job: "WorkflowJob.6b2200000000000000000001", background: true });
    });

    it("names no cause for a write outside of a job", () => {
        const data = dataOf(write);
        expect(data).toBeDefined();
        expect(data).not.toHaveProperty("cause");
    });
});
