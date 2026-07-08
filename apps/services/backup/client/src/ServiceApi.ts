import axios, { AxiosInstance } from "axios";
import https from "node:https";
import Config, { CLIENT_VERSION } from "./config";
import { IBackup, IClientCommand, IHeartbeat, JobStatus } from "./types";

/**
 * Typed client for the herp backup service. The client never touches the herp
 * content API: it authenticates against the service with the per-client
 * identifier and the service mediates everything else.
 */
export default class ServiceApi {
    private _http: AxiosInstance;

    constructor() {
        this._http = axios.create({
            baseURL: Config.serviceUrl,
            timeout: 30_000,
            // Backup services are often reached over self-signed TLS on the LAN.
            httpsAgent: new https.Agent({ rejectUnauthorized: false }),
        });
    }

    private authHeaders(): Record<string, string> {
        const identifier = Config.identifier;
        if (!identifier) throw new Error("Client is not enrolled yet");
        return { "x-client-id": identifier };
    }

    /** Bootstrap. Returns the persisted identity. Throws on failure so the caller can retry. */
    public async enroll(): Promise<{ clientId: string; identifier: string }> {
        const res = await this._http.post<{ clientId: string; identifier: string }>(
            "/backup/clients/enroll",
            { hostname: Config.hostname, name: Config.clientName, version: CLIENT_VERSION },
            { headers: { "x-enroll-token": Config.enrollmentToken } },
        );
        return res.data;
    }

    public async getBackups(): Promise<IBackup[]> {
        const res = await this._http.get<{ data: IBackup[]; length: number }>("/backup/clients/me/backups", {
            headers: this.authHeaders(),
        });
        return res.data.data;
    }

    public async getCommands(): Promise<IClientCommand[]> {
        const res = await this._http.get<{ commands: IClientCommand[] }>("/backup/clients/me/commands", {
            headers: this.authHeaders(),
        });
        return res.data.commands ?? [];
    }

    public async createJob(backup: string, stepTotal: number): Promise<string> {
        const res = await this._http.post<{ jobId: string }>(
            "/backup/jobs",
            { backup, stepTotal },
            { headers: this.authHeaders() },
        );
        return res.data.jobId;
    }

    public async appendLog(jobId: string, chunk: string): Promise<void> {
        await this._http.post(`/backup/jobs/${jobId}/logs`, { chunk }, { headers: this.authHeaders() });
    }

    public async heartbeat(jobId: string, data: IHeartbeat): Promise<void> {
        await this._http.post(`/backup/jobs/${jobId}/heartbeat`, data, { headers: this.authHeaders() });
    }

    public async finalize(jobId: string, status: JobStatus, reason?: string): Promise<void> {
        await this._http.patch(`/backup/jobs/${jobId}`, { status, reason }, { headers: this.authHeaders() });
    }
}
