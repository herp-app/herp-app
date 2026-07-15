import ServiceApi from "./ServiceApi";
import { IHeartbeat, JobStatus } from "./types";

/**
 * A single backup run as seen by the client. Wraps the service job endpoints;
 * reporting failures are logged but never thrown so a transient network hiccup
 * cannot abort an otherwise healthy backup.
 */
export default class BackupJob {
    private _jobId?: string;

    constructor(private _api: ServiceApi) {}

    public get id(): string | undefined {
        return this._jobId;
    }

    public async create(backupHid: string, stepTotal: number): Promise<void> {
        this._jobId = await this._api.createJob(backupHid, stepTotal);
        console.log("Created backup job", this._jobId);
    }

    public async log(message: string): Promise<void> {
        if (!this._jobId) return;
        try {
            await this._api.appendLog(this._jobId, message);
        } catch (e) {
            console.warn("Failed to append job log", e instanceof Error ? e.message : e);
        }
    }

    public async heartbeat(data: IHeartbeat): Promise<void> {
        if (!this._jobId) return;
        try {
            await this._api.heartbeat(this._jobId, data);
        } catch (e) {
            console.warn("Failed to send heartbeat", e instanceof Error ? e.message : e);
        }
    }

    public async finalize(status: JobStatus, reason?: string): Promise<void> {
        if (!this._jobId) return;
        try {
            await this._api.finalize(this._jobId, status, reason);
            console.log("Finalized job", this._jobId, "as", status);
        } catch (e) {
            console.warn("Failed to finalize job", e instanceof Error ? e.message : e);
        }
    }
}
