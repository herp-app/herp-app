import Notifier from "./notifier.js";
import type HerpApi from "./herpApi.js";
import type { IPrincipalCredentials } from "./types.js";

/**
 * @file Specs of the notifier: which failures reach the bell and the system log, the throttle and
 * the per-minute ceiling, and new settings taken while the app runs.
 */

const CREDS: IPrincipalCredentials = { keyId: "660d1a0fefbaa42b368316dc", secret: "s" };
const noopLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

/** Fake HerpApi recording the two feedback channels. */
function fakeApi() {
    const bell: Array<{ message: string; severity?: string }> = [];
    const log: Array<{ message: string; variant: string }> = [];
    const api = {
        notifyUser: async (_c: IPrincipalCredentials, input: { message: string; severity?: string }) => {
            bell.push(input);
        },
        systemLog: async (_c: IPrincipalCredentials, input: { message: string; variant: string }) => {
            log.push(input);
        },
    } as unknown as HerpApi;
    return { api, bell, log };
}

/** Flush the fire-and-forget delivery microtasks. */
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const misconfig = { method: "PUT", path: "Kunden/ACME/Druckdateien/x.pdf", status: 400, reason: 'must be an array for field [customerFiles]' };

describe("Notifier", () => {
    it("takes new settings while it runs", async () => {
        const { api, bell, log } = fakeApi();
        const notifier = new Notifier(api, noopLog);

        notifier.configure({ enabled: false });
        notifier.report(CREDS, misconfig);
        await flush();
        expect(bell).toHaveLength(0);

        notifier.configure({ log: false });
        notifier.report(CREDS, misconfig);
        await flush();
        expect(bell).toHaveLength(1);
        expect(log).toHaveLength(0);
    });

    it("fires the bell AND the admin log for a warning+/error case", async () => {
        const { api, bell, log } = fakeApi();
        new Notifier(api, noopLog).report(CREDS, misconfig);
        await flush();
        expect(bell).toHaveLength(1);
        expect(bell[0].severity).toBe("error");
        expect(bell[0].message).toContain("Druckdateien");
        expect(log).toHaveLength(1);
        expect(log[0].variant).toBe("error");
    });

    it("fires only the bell (not the admin log) for an info case", async () => {
        const { api, bell, log } = fakeApi();
        new Notifier(api, noopLog).report(CREDS, {
            method: "PUT", path: "…/Positionsbild/new.jpg", status: 403,
            reason: "“Positionsbild” holds a single file — replace “foto.jpg” instead",
        });
        await flush();
        expect(bell).toHaveLength(1);
        expect(bell[0].severity).toBe("info");
        expect(log).toHaveLength(0); // info is user-only, not an admin concern
    });

    it("throttles an identical (user, code, path) burst to one", async () => {
        const { api, bell } = fakeApi();
        const notifier = new Notifier(api, noopLog);
        for (let i = 0; i < 5; i += 1) notifier.report(CREDS, misconfig); // Finder retries
        await flush();
        expect(bell).toHaveLength(1);
    });

    it("enforces the per-minute ceiling across distinct events", async () => {
        const { api, bell } = fakeApi();
        const notifier = new Notifier(api, noopLog, { maxPerMinute: 2 });
        // Three DISTINCT paths so dedup doesn't collapse them.
        for (const n of [1, 2, 3]) {
            notifier.report(CREDS, { ...misconfig, path: `Kunden/ACME/Druckdateien/f${n}.pdf` });
        }
        await flush();
        expect(bell).toHaveLength(2); // third is over the ceiling
    });

    it("suppresses info at the bell when minSeverity is 'warning'", async () => {
        const { api, bell } = fakeApi();
        new Notifier(api, noopLog, { minSeverity: "warning" }).report(CREDS, {
            method: "PUT", path: "…/Positionsbild/new.jpg", status: 403, reason: "holds a single file — replace instead",
        });
        await flush();
        expect(bell).toHaveLength(0);
    });

    it("does nothing for a 404 (noise)", async () => {
        const { api, bell, log } = fakeApi();
        new Notifier(api, noopLog).report(CREDS, { method: "PROPFIND", path: "Kunden/ACME/Contents", status: 404, reason: "not found" });
        await flush();
        expect(bell).toHaveLength(0);
        expect(log).toHaveLength(0);
    });

    it("does nothing when disabled", async () => {
        const { api, bell } = fakeApi();
        new Notifier(api, noopLog, { enabled: false }).report(CREDS, misconfig);
        await flush();
        expect(bell).toHaveLength(0);
    });

    it("swallows a delivery error (never throws into the request path)", async () => {
        const throwing = {
            notifyUser: async () => { throw new Error("herp down"); },
            systemLog: async () => { throw new Error("herp down"); },
        } as unknown as HerpApi;
        expect(() => new Notifier(throwing, noopLog).report(CREDS, misconfig)).not.toThrow();
        await flush(); // the rejected deliveries settle silently
    });
});
