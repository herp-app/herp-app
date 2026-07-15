import * as cron from "node-cron";
import BackupRunner from "./BackupRunner";
import ServiceApi from "./ServiceApi";
import { IBackup } from "./types";

/**
 * Keeps the local cron schedule in sync with the backup definitions delivered
 * by the service. Scheduling stays client-side (works behind NAT); the service
 * only owns the definitions and an out-of-band run-now/cancel channel.
 */
export default class Scheduler {
    private _tasks: cron.ScheduledTask[] = [];
    private _backups = new Map<string, IBackup>();

    constructor(private _api: ServiceApi, private _runner: BackupRunner) {}

    public getBackup(hid: string): IBackup | undefined {
        return this._backups.get(hid);
    }

    /** Re-fetch definitions and rebuild the cron schedule. */
    public async refetch(): Promise<void> {
        try {
            const backups = await this._api.getBackups();
            console.log(`Fetched ${backups.length} backups:`, backups.map((b) => b.name).join(", "));

            for (const task of this._tasks) task.stop();
            this._tasks = [];
            this._backups.clear();

            for (const backup of backups) {
                this._backups.set(backup._hid, backup);
                const expression = [
                    backup.backupSchedule.minutes.join(","),
                    backup.backupSchedule.hours.join(","),
                    backup.backupSchedule.days.join(","),
                    backup.backupSchedule.months.join(","),
                    backup.backupSchedule.weekdays.join(","),
                ].join(" ");

                if (!cron.validate(expression)) {
                    console.warn(`Invalid cron expression for ${backup.name}: "${expression}" — skipped`);
                    continue;
                }

                const task = cron.schedule(expression, () => {
                    void this._runner.run(backup);
                });
                this._tasks.push(task);
            }
        } catch (e) {
            console.warn("Refetching backups failed", e instanceof Error ? e.message : e);
        }
    }
}
