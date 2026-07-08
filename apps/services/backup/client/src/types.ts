export type JobStatus = "running" | "completed" | "failed" | "queued" | "incomplete";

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

export interface IStorage {
    title: string;
    swappable: boolean;
    storageType: {
        smb?: { host: string; user: string; pass: string };
        s3?: { endpoint: string; accessKeyId: string; secretAccessKey: string };
    };
}

export interface IBackup {
    _hid: string;
    name: string;
    client: string;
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
    storage: IStorage;
}

/** Control instruction handed to the client by the service. */
export interface IClientCommand {
    type: "run" | "cancel";
    backup?: string;
    jobId?: string;
}

export interface IHeartbeat {
    currentStep?: string;
    stepIndex?: number;
    stepTotal?: number;
    percentage?: number;
}
