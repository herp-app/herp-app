import * as Fs from "node:fs";
import * as Os from "node:os";
import * as Path from "node:path";

/** Bumped on meaningful client changes; reported to the service on enroll. */
export const CLIENT_VERSION = "2.0.0";

interface PersistedState {
    identifier?: string;
    clientId?: string;
}

function envNumber(name: string, fallback: number): number {
    const raw = process.env[name];
    const value = raw ? Number(raw) : NaN;
    return Number.isFinite(value) ? value : fallback;
}

/**
 * Near-zero-config: the only required inputs are the service URL and the shared
 * enrollment token. Everything else (which backups, schedules, storage creds)
 * comes from the service. The per-client identifier received on enrollment is
 * persisted to a small state file in the mounted configuration volume so a
 * restart re-attaches without re-enrolling.
 */
class Configuration {
    public serviceUrl = "";
    public enrollmentToken = "";
    public clientName = "";
    public hostname = "";
    public isDocker = false;
    /** Per-step timeout (kills a hung docker/dump/rclone step). */
    public stepTimeoutMs = 0;
    /** Whole-job timeout guard. */
    public jobTimeoutMs = 0;

    private _statePath = "";
    private _state: PersistedState = {};

    public load(): void {
        this.serviceUrl = (process.env.BACKUP_SERVICE_URL ?? "").replace(/\/$/, "");
        this.enrollmentToken = process.env.BACKUP_ENROLLMENT_TOKEN ?? "";
        this.hostname = process.env.BACKUP_HOSTNAME || Os.hostname();
        this.clientName = process.env.BACKUP_CLIENT_NAME || this.hostname;
        this.isDocker = (process.env.BACKUP_ENV ?? "docker") === "docker";
        this.stepTimeoutMs = envNumber("BACKUP_STEP_TIMEOUT_MIN", 180) * 60_000;
        this.jobTimeoutMs = envNumber("BACKUP_JOB_TIMEOUT_MIN", 360) * 60_000;

        this._statePath = process.env.BACKUP_STATE_PATH || Path.join(__dirname, "../configuration/state.json");

        if (!this.serviceUrl) throw new Error("BACKUP_SERVICE_URL is required");
        if (!this.enrollmentToken) throw new Error("BACKUP_ENROLLMENT_TOKEN is required");

        this._loadState();
    }

    private _loadState(): void {
        try {
            if (Fs.existsSync(this._statePath)) {
                this._state = JSON.parse(Fs.readFileSync(this._statePath, "utf8"));
            }
        } catch (e) {
            console.warn("Could not read state file, starting fresh", e);
            this._state = {};
        }
    }

    public get identifier(): string | undefined {
        return this._state.identifier;
    }

    public get clientId(): string | undefined {
        return this._state.clientId;
    }

    public setIdentity(identifier: string, clientId: string): void {
        this._state = { identifier, clientId };
        try {
            Fs.mkdirSync(Path.dirname(this._statePath), { recursive: true });
            Fs.writeFileSync(this._statePath, JSON.stringify(this._state, null, 4));
        } catch (e) {
            console.error("Failed to persist client identity to", this._statePath, e);
        }
    }
}

const Config = new Configuration();
export default Config;
