import type { IValues } from "herp-types";

/** Content path segment for the backup bundle (e.g. /content/backup/backupJob). */
export const BACKUP_BUNDLE = "backup";

export type JobStatus = "running" | "completed" | "failed" | "queued" | "incomplete";
export type ClientStatus = "online" | "offline" | "enrolling";

/** Per-service configuration (the `service` block of config.json#service.service). */
export interface IBackupServiceConfig {
    /** Shared secret a client must present on enroll. */
    enrollmentToken: string;
    /** Minutes without a heartbeat after which a running job is marked incomplete. */
    staleJobMinutes?: number;
}

export interface IBackupClient extends IValues {
    name?: string;
    hostname?: string;
    identifier?: string;
    version?: string;
    status?: ClientStatus[];
    lastSeenAt?: string;
    enrolledAt?: string;
}

export interface IBackupFiles {
    filePathClient: string;
    filePathServer: string;
}

export interface IBackupCommand {
    command: string;
}

export interface IBackupMongoDb {
    host: string;
    port: number;
    user?: string;
    pass?: string;
    backupName: string;
    path: string;
    collection?: string;
    tag: string;
}

export interface IBackupMySqlDb {
    host: string;
    port: number;
    user?: string;
    password?: string;
    backupName: string;
    path: string;
    tag: string;
}

export interface IStorage extends IValues {
    title: string;
    swappable: boolean;
    storageType: {
        smb?: { host: string; user: string; pass: string };
        s3?: { endpoint: string; accessKeyId: string; secretAccessKey: string };
    };
}

export interface IBackup extends IValues {
    name: string;
    client: string;
    storage: string | IStorage;
    backupSchedule: {
        minutes: string[];
        hours: string[];
        days: string[];
        months: string[];
        weekdays: string[];
    };
    pipeline: Array<{
        fileBackup?: IBackupFiles;
        command?: IBackupCommand;
        mongoDb?: IBackupMongoDb;
        mysqlDb?: IBackupMySqlDb;
    }>;
    lastJob?: string;
    lastRunAt?: string;
    nextRunAt?: string;
}

export interface IBackupJob extends IValues {
    backup: string;
    status: JobStatus[];
    logs?: string;
    startedAt?: string;
    finishedAt?: string;
    durationMs?: number;
    currentStep?: string;
    stepIndex?: number;
    stepTotal?: number;
    percentage?: number;
    lastHeartbeatAt?: string;
    reason?: string;
}

/** A control instruction the service hands to a client when it polls. */
export interface IClientCommand {
    type: "run" | "cancel";
    /** Backup hid to run (type: run). */
    backup?: string;
    /** Job hid to cancel (type: cancel). */
    jobId?: string;
}
