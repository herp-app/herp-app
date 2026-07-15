import { camelCase } from "lodash";
import BackupJob from "./BackupJob";
import ServiceApi from "./ServiceApi";
import Config from "./config";
import command from "./fn/backupRoutines/command";
import files from "./fn/backupRoutines/files";
import mongodb from "./fn/backupRoutines/mongodb";
import mysql from "./fn/backupRoutines/mysql";
import { IBackup } from "./types";
import { isStorageReachable } from "./utils/reachable";

interface ActiveRun {
    controller: AbortController;
    job: BackupJob;
    done: Promise<void>;
}

/**
 * Owns execution of backups: one run per backup at a time (concurrency lock),
 * abort-on-first-failure pipelines, per-step heartbeats, per-step and per-job
 * timeouts, and cooperative cancellation for run-now/cancel commands and
 * graceful shutdown.
 */
export default class BackupRunner {
    private _active = new Map<string, ActiveRun>();

    constructor(private _api: ServiceApi) {}

    public isRunning(backupHid: string): boolean {
        return this._active.has(backupHid);
    }

    /** Run a backup unless one is already running for it (lock) or storage is unreachable. */
    public async run(backup: IBackup): Promise<void> {
        if (this._active.has(backup._hid)) {
            console.log(`Backup ${backup.name} is already running — skipping this trigger`);
            return;
        }

        if (backup.storage.swappable && !(await isStorageReachable(backup.storage))) {
            console.log(`Storage for ${backup.name} not reachable — no backup job created`);
            return;
        }

        const controller = new AbortController();
        const job = new BackupJob(this._api);
        const done = this._execute(backup, job, controller);
        this._active.set(backup._hid, { controller, job, done });
        try {
            await done;
        } finally {
            this._active.delete(backup._hid);
        }
    }

    private async _execute(backup: IBackup, job: BackupJob, controller: AbortController): Promise<void> {
        const total = backup.pipeline.length;
        const stepProps = { signal: controller.signal };
        const stepTimeout = Config.stepTimeoutMs;

        let jobTimer: NodeJS.Timeout | undefined;
        if (Config.jobTimeoutMs > 0) {
            jobTimer = setTimeout(() => controller.abort(), Config.jobTimeoutMs);
        }

        try {
            await job.create(backup._hid, total);

            let index = 0;
            for (const pipe of backup.pipeline) {
                if (controller.signal.aborted) throw new Error("aborted");
                index++;

                const stepName = (Object.keys(pipe) as Array<keyof typeof pipe>).find((k) => pipe[k]) ?? "step";
                await job.heartbeat({
                    currentStep: `#${index} ${String(stepName)}`,
                    stepIndex: index,
                    stepTotal: total,
                    percentage: Math.round(((index - 1) / total) * 100),
                });
                await job.log(`Starting pipeline #${index} (${String(stepName)})`);

                const backupName = camelCase(backup.name) + "-" + index;
                const props = { ...stepProps, timeoutMs: stepTimeout };

                if (pipe.command) await command({ command: pipe.command, job, ...props });
                if (pipe.fileBackup) await files({ fileBackup: pipe.fileBackup, backup, job, backupName, ...props });
                if (pipe.mongoDb) await mongodb({ mongoBackup: pipe.mongoDb, job, backupName, ...props });
                if (pipe.mysqlDb) await mysql({ mysqlBackup: pipe.mysqlDb, job, backupName, ...props });
            }

            await job.heartbeat({ stepIndex: total, stepTotal: total, percentage: 100 });
            await job.finalize("completed");
        } catch (e) {
            const reason = e instanceof Error ? e.message : String(e);
            if (controller.signal.aborted) {
                await job.finalize("incomplete", `Interrupted: ${reason}`);
            } else {
                await job.finalize("failed", reason);
            }
        } finally {
            if (jobTimer) clearTimeout(jobTimer);
        }
    }

    /** Abort a specific running job by its job id (cancel command). */
    public cancelJob(jobId: string): void {
        for (const run of this._active.values()) {
            if (run.job.id === jobId) {
                run.controller.abort();
                return;
            }
        }
    }

    /** Abort every running backup and wait for them to finalize (graceful shutdown). */
    public async abortAll(): Promise<void> {
        const runs = [...this._active.values()];
        for (const run of runs) run.controller.abort();
        await Promise.allSettled(runs.map((r) => r.done));
    }
}
