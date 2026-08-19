import HerpApp from "herp-app";
import BackupStore from "./BackupStore.js";
import CommandQueue from "./CommandQueue.js";
import { registerClientRoutes } from "./routes/clients.js";
import { registerJobRoutes } from "./routes/jobs.js";
import { pruneAllJobLogs } from "./jobRetention.js";
import type { RouteApp } from "./http.js";
import type { IBackupServiceConfig } from "./types.js";

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// read from the working directory at startup.
const app = new HerpApp<IBackupServiceConfig>();

// A freshly installed container has only what the core wrote — connection and server — so the
// app's own block may not be there at all. Defaulted instead of dereferenced: the process has to
// come up either way, and an app that dies before its first log tells the operator nothing.
const serviceConfig = (app.configuration.get().app ?? {}) as unknown as IBackupServiceConfig;
if (!serviceConfig.enrollmentToken) {
    console.warn(
        "No enrollmentToken configured — enrollment stays closed until app.app.enrollmentToken is set"
        + " in configuration/config.json (or app__app__enrollmentToken in the environment).",
    );
}
const store = new BackupStore(app.connector);
const commands = new CommandQueue();

// Every route here is a client's: the clients run on the machines being backed up, not inside the
// core's network. They therefore live on the app's public listener — the port the manifest declares
// as ingress — while the core-facing port keeps /install and the tasks out of reach. Nothing here
// is trusted: enrollment carries the shared token, everything after it the per-client identifier.
app.publicRoutes((instance) => {
    registerClientRoutes(instance as unknown as RouteApp, store, commands, serviceConfig);
    registerJobRoutes(instance as unknown as RouteApp, store);
});

/**
 * Retention on demand: apply every backup's `maxJobLogs` right now.
 *
 * The same rules a finished run applies to its own backup, across all of them — for the case the
 * rules changed, or a backup stopped running before it ever pruned itself. Instant task: it answers
 * with what it removed.
 */
const cleanTask = app.task<{ backups: number; removed: number }>({
    name: "clean-backup-jobs",
    title: "Clean Backup Jobs",
    path: "/tasks/clean-backup-jobs",
});

cleanTask.onStart(async () => {
    const result = await pruneAllJobLogs(store);
    console.log(`Clean Backup Jobs: removed ${result.removed} job log(s) across ${result.backups} backup(s).`);
    return { data: result, done: true };
});

/**
 * Reconcile jobs whose client died mid-run: if a running/queued job has not
 * sent a heartbeat within the stale window, mark it incomplete so it does not
 * linger as "running" forever on the dashboard.
 */
const staleMinutes = serviceConfig.staleJobMinutes ?? 15;
let reconciling = false;
const reconcileStaleJobs = async () => {
    if (reconciling) return;
    reconciling = true;
    try {
        const cutoff = new Date(Date.now() - staleMinutes * 60_000).toISOString();
        const stale = await store.listStaleRunningJobs(cutoff);
        for (const job of stale) {
            await store.updateJob(job._hid.toString(), {
                status: ["incomplete"],
                reason: `No heartbeat for more than ${staleMinutes} minutes — marked incomplete by the backup app`,
                finishedAt: new Date().toISOString(),
            });
            console.log("Reconciled stale job", job._hid);
        }
    } catch (e) {
        console.warn("Stale-job reconcile failed", e);
    } finally {
        reconciling = false;
    }
};

const start = async () => {
    try {
        await app.app.start();
        console.log("Backup app started");
        setInterval(reconcileStaleJobs, 60_000);
    } catch (err) {
        console.error("Failed to start the backup app:", err);
    }
};

start();
