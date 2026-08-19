import type HerpConnect from "herp-connect";
import type { IListResponse } from "herp-types";
import {
    BACKUP_BUNDLE,
    type IBackup,
    type IBackupClient,
    type IBackupJob,
} from "./types.js";

/**
 * Thin wrapper around the herp content API for the backup collections.
 * Centralises every read/write so the route handlers never build content
 * paths or filters themselves. The connector authenticates with the
 * app's own apiKey/secret, so clients never touch the content API.
 */
export default class BackupStore {
    constructor(private _connector: HerpConnect) {}

    /**
     * A content filter as the api takes it: the conditions live under `fields`.
     *
     * Not decoration — the resolver reads `filter.fields` and ignores everything else, so a bare
     * `{ hostname: … }` is silently no filter at all and the list comes back unfiltered. With
     * `limit: 1` on top, every lookup then answered with the first record of the collection: every
     * client resolved to the same one, whatever it enrolled as.
     */
    private static filter(fields: Record<string, unknown>): string {
        return JSON.stringify({ _hid: "", fields });
    }

    private get content() {
        return this._connector.content;
    }

    // -- clients -----------------------------------------------------------

    public async findClientByIdentifier(identifier: string): Promise<IBackupClient | undefined> {
        const res = await this.content.listRaw<IBackupClient>(BACKUP_BUNDLE, "backupClient", {
            filter: BackupStore.filter({ identifier: { $eq: identifier } }),
            limit: 1,
        });
        return res.data[0];
    }

    public async findClientByHostname(hostname: string): Promise<IBackupClient | undefined> {
        const res = await this.content.listRaw<IBackupClient>(BACKUP_BUNDLE, "backupClient", {
            filter: BackupStore.filter({ hostname: { $eq: hostname } }),
            limit: 1,
        });
        return res.data[0];
    }

    public createClient(data: Partial<IBackupClient>): Promise<IBackupClient> {
        return this.content.createRaw<IBackupClient>(BACKUP_BUNDLE, "backupClient", data as Omit<IBackupClient, "_hid">);
    }

    public updateClient(id: string, data: Partial<IBackupClient>): Promise<IBackupClient> {
        return this.content.updateRaw<IBackupClient>(id, data);
    }

    // -- backups -----------------------------------------------------------

    public async listBackupsForClient(clientHid: string): Promise<IBackup[]> {
        const res: IListResponse<IBackup> = await this.content.listRaw<IBackup>(BACKUP_BUNDLE, "backup", {
            filter: BackupStore.filter({ client: { $eq: clientHid } }),
            populate: "storage",
        });
        return res.data;
    }

    public updateBackup(id: string, data: Partial<IBackup>): Promise<IBackup> {
        return this.content.updateRaw<IBackup>(id, data);
    }

    /** Every backup there is — the retention task walks them, not one client's list. */
    public async listBackups(): Promise<IBackup[]> {
        const res: IListResponse<IBackup> = await this.content.listRaw<IBackup>(BACKUP_BUNDLE, "backup", {});
        return res.data;
    }

    // -- jobs --------------------------------------------------------------

    public getJob(id: string): Promise<IBackupJob> {
        return this.content.getRaw<IBackupJob>(id);
    }

    public createJob(data: Partial<IBackupJob>): Promise<IBackupJob> {
        return this.content.createRaw<IBackupJob>(BACKUP_BUNDLE, "backupJob", data as Omit<IBackupJob, "_hid">);
    }

    public updateJob(id: string, data: Partial<IBackupJob>): Promise<IBackupJob> {
        return this.content.updateRaw<IBackupJob>(id, data);
    }

    /**
     * The job logs of one backup, newest first — what retention counts.
     *
     * Sorted here rather than by the caller because "which are the newest" is the whole question a
     * retention rule asks, and getting the order wrong deletes the wrong end.
     */
    public async listJobsForBackup(backupHid: string): Promise<IBackupJob[]> {
        const res = await this.content.listRaw<IBackupJob>(BACKUP_BUNDLE, "backupJob", {
            filter: BackupStore.filter({ backup: { $eq: backupHid } }),
            sort: JSON.stringify({ createdAt: -1 }),
        });
        return res.data;
    }

    /**
     * Retire a job log — herp's ordinary delete, so the record is flagged and drops out of every
     * list the operator sees. What it still occupies in the database is deliberately not this
     * app's business to decide.
     */
    public deleteJob(id: string): Promise<IBackupJob> {
        return this.content.deleteRaw<IBackupJob>(id);
    }

    /** Running/queued jobs whose heartbeat is older than the given cutoff. */
    public async listStaleRunningJobs(cutoffIso: string): Promise<IBackupJob[]> {
        const res = await this.content.listRaw<IBackupJob>(BACKUP_BUNDLE, "backupJob", {
            filter: BackupStore.filter({
                status: { $in: ["running", "queued"] },
                lastHeartbeatAt: { $lt: cutoffIso },
            }),
        });
        return res.data;
    }
}
