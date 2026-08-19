import type BackupStore from "./BackupStore.js";
import type { IBackup } from "./types.js";

/**
 * @file How many job logs a backup keeps, and what happens to the rest.
 *
 * A finished job is a log, not a document: it carries the whole output of a run. Left alone, a
 * backup that runs hourly turns the dashboard into thousands of them. So each backup states how
 * many it keeps (`maxJobLogs`, 100 unless the operator says otherwise), and when a run finishes the
 * older ones are deleted — herp's ordinary delete, so they disappear from every list.
 *
 * Only *finished* jobs are counted and removed. A running one is not a log yet — it is the run in
 * progress, and deleting it would take the job its own client is still reporting into.
 */

/** What a backup keeps when it says nothing: enough history to see a pattern, not a database. */
export const DEFAULT_MAX_JOB_LOGS = 100;

const TERMINAL = ["completed", "failed", "incomplete"];

const isFinished = (status: unknown): boolean =>
    (Array.isArray(status) ? status : [status]).some((entry) => TERMINAL.includes(String(entry)));

/** The limit for this backup: what it says, or the default. Zero and below mean "the default". */
export function keptJobLogs(backup: Pick<IBackup, "maxJobLogs">): number {
    const configured = Number(backup.maxJobLogs);
    return Number.isFinite(configured) && configured > 0 ? Math.floor(configured) : DEFAULT_MAX_JOB_LOGS;
}

/**
 * Bring one backup down to its limit. Returns how many logs were removed.
 *
 * Never throws: retention runs off the back of a client finishing a run, and a job that was
 * reported must not be failed by the housekeeping that follows it.
 */
export async function pruneJobLogs(store: BackupStore, backup: IBackup): Promise<number> {
    const keep = keptJobLogs(backup);

    try {
        const jobs = await store.listJobsForBackup(backup._hid.toString());
        const finished = jobs.filter((job) => isFinished(job.status));
        const removable = finished.slice(keep);

        let removed = 0;
        for (const job of removable) {
            try {
                await store.deleteJob(job._hid.toString());
                removed++;
            } catch (e) {
                // One that will not go must not stop the others — the next run tries again.
                console.warn(`Could not delete job log ${job._hid}`, e instanceof Error ? e.message : e);
            }
        }

        if (removed) {
            console.log(`Deleted ${removed} job log(s) of "${backup.name}" — keeping ${keep}.`);
        }
        return removed;
    } catch (e) {
        console.warn(`Job-log retention for "${backup.name}" failed`, e instanceof Error ? e.message : e);
        return 0;
    }
}

/** The same rules across every backup — what the operator's "Clean Backup Jobs" task runs. */
export async function pruneAllJobLogs(store: BackupStore): Promise<{ backups: number; removed: number }> {
    const backups = await store.listBackups();

    let removed = 0;
    for (const backup of backups) {
        removed += await pruneJobLogs(store, backup);
    }

    return { backups: backups.length, removed };
}
