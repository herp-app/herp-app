import { describe, expect, it } from "@jest/globals";
import type BackupStore from "./BackupStore.js";
import type { IBackup, IBackupJob } from "./types.js";
import { DEFAULT_MAX_JOB_LOGS, keptJobLogs, pruneAllJobLogs, pruneJobLogs } from "./jobRetention.js";

/**
 * What a backup keeps, and what it lets go of.
 *
 * The order matters more than the count: the list comes back newest first, so an off-by-one here
 * does not keep one log too many — it deletes the newest ones and keeps the oldest.
 */
describe("job log retention", () => {

    /** `count` finished jobs, newest first, plus whatever extra jobs the test wants in front. */
    function jobs(count: number, extra: Array<Partial<IBackupJob>> = []): IBackupJob[] {
        const finished = Array.from({ length: count }, (_, index) => ({
            _hid: `Content__backup__backupJob.job${String(index).padStart(3, "0")}`,
            backup: "Content__backup__backup.b1",
            status: ["completed"],
        }));
        return [...extra, ...finished] as IBackupJob[];
    }

    function storeWith(all: IBackupJob[], backups: IBackup[] = []) {
        const deleted: string[] = [];
        const store = {
            listJobsForBackup: async () => all,
            deleteJob: async (id: string) => { deleted.push(id); return {} as IBackupJob; },
            listBackups: async () => backups,
        } as unknown as BackupStore;
        return { store, deleted };
    }

    const backup = (overrides: Partial<IBackup> = {}): IBackup => ({
        _hid: "Content__backup__backup.b1",
        name: "Mail Backup",
        ...overrides,
    } as IBackup);


    it("keeps 100 when the backup says nothing", () => {
        expect(keptJobLogs(backup())).toBe(DEFAULT_MAX_JOB_LOGS);
        expect(keptJobLogs(backup({ maxJobLogs: 0 }))).toBe(DEFAULT_MAX_JOB_LOGS);
        expect(keptJobLogs(backup({ maxJobLogs: 5 }))).toBe(5);
    });


    it("removes the oldest beyond the limit and keeps the newest", async () => {
        const { store, deleted } = storeWith(jobs(6));

        const removed = await pruneJobLogs(store, backup({ maxJobLogs: 4 }));

        expect(removed).toBe(2);
        expect(deleted).toEqual([
            "Content__backup__backupJob.job004",
            "Content__backup__backupJob.job005",
        ]);
    });


    it("removes nothing while the backup is under its limit", async () => {
        const { store, deleted } = storeWith(jobs(3));

        expect(await pruneJobLogs(store, backup({ maxJobLogs: 10 }))).toBe(0);
        expect(deleted).toEqual([]);
    });


    // A running job is the run in progress, not a log of one — taking it would delete the record
    // its own client is still reporting into.
    it("never counts or removes a job that is still running", async () => {
        const running = [
            { _hid: "Content__backup__backupJob.running", backup: "Content__backup__backup.b1", status: ["running"] },
            { _hid: "Content__backup__backupJob.queued", backup: "Content__backup__backup.b1", status: ["queued"] },
        ] as IBackupJob[];
        const { store, deleted } = storeWith(jobs(2, running));

        const removed = await pruneJobLogs(store, backup({ maxJobLogs: 1 }));

        expect(removed).toBe(1);
        expect(deleted).toEqual(["Content__backup__backupJob.job001"]);
    });


    // Retention runs off the back of a client finishing a run; a failure here must not fail that.
    it("survives a delete that will not go, and keeps going", async () => {
        const store = {
            listJobsForBackup: async () => jobs(3),
            deleteJob: async (id: string) => {
                if (id.endsWith("job001")) throw new Error("gone already");
                return {} as IBackupJob;
            },
        } as unknown as BackupStore;

        expect(await pruneJobLogs(store, backup({ maxJobLogs: 1 }))).toBe(1);
    });


    it("walks every backup for the operator's task", async () => {
        const { store, deleted } = storeWith(jobs(4), [
            backup({ maxJobLogs: 2 }),
            backup({ _hid: "Content__backup__backup.b2", name: "Files", maxJobLogs: 3 } as Partial<IBackup>),
        ]);

        const result = await pruneAllJobLogs(store);

        expect(result).toEqual({ backups: 2, removed: 3 });
        expect(deleted).toHaveLength(3);
    });
});
