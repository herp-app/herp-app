import type { ICronJob } from "./CronService.js";
import CronService from "./CronService.js";

/** Shape of the private registry entry — accessed for injection only (see
 *  below), mirroring the internal IRegisteredJob. */
interface IRegisteredJobAccess extends ICronJob {
    running: boolean;
    lastError?: string;
    nextRun?: Date | null;
}

function jobsOf(app: CronService): Map<string, IRegisteredJobAccess> {
    return (app as unknown as { _jobs: Map<string, IRegisteredJobAccess> })._jobs;
}

describe("CronService (schedule validation + boot resilience)", () => {

    afterEach(() => {
        const app = CronService.getInstance();
        app.stop();
        app.unregister("spec:good");
        app.unregister("spec:bad");
    });

    it("register() throws on an invalid cron expression, even before start()", () => {
        expect(() => CronService.getInstance().register({
            name: "spec:bad",
            schedule: "not a cron",
            handler: () => undefined,
        })).toThrow();
        // The bad job never entered the registry.
        expect(jobsOf(CronService.getInstance()).has("spec:bad")).toBe(false);
    });

    it("unregister() disarms and removes a job", () => {
        const app = CronService.getInstance();
        app.register({ name: "spec:good", schedule: "0 3 * * *", handler: () => undefined });
        expect(jobsOf(app).has("spec:good")).toBe(true);
        app.unregister("spec:good");
        expect(jobsOf(app).has("spec:good")).toBe(false);
    });

    it("start() arms the remaining jobs when one registered job has a broken schedule", () => {
        const app = CronService.getInstance();
        app.register({ name: "spec:good", schedule: "0 3 * * *", handler: () => undefined });
        // Inject a broken job directly — register() refuses it since the
        // eager validation; this pins the defense-in-depth for any future
        // registrar that bypasses register().
        jobsOf(app).set("spec:bad", {
            name: "spec:bad",
            schedule: "not a cron",
            handler: () => undefined,
            running: false,
        });

        // One bad job must neither crash the boot nor disarm the others.
        expect(() => app.start()).not.toThrow();
        expect(jobsOf(app).get("spec:good")?.nextRun).toBeTruthy();
        expect(jobsOf(app).get("spec:bad")?.lastError).toBeTruthy();
    });
});
