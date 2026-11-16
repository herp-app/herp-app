import * as Fs from 'node:fs';
import * as Path from 'node:path';
import type { SystemLogVariant } from 'herp-types';
import type { CloudErrorCode } from 'herp-types/cloud';
import { getCloudConfig, getServerConfigs } from '../../serverconfig/index.js';
import CronService from '../cron/CronService.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';

/** @file The herp Cloud audit log: one JSON line per tunnelled request or transfer in a daily file, pruned after the retention days. */

/**
 * How an envelope ended: its route answered, whatever the status; the tunnel refused it with a code,
 * before the inject or, in the REST stack's envelope guard, in place of the route; no answer within
 * the time limit; an answer too large to carry back; or a failure on this side.
 */
export type CloudAuditOutcome = 'answered' | `refused:${CloudErrorCode}` | 'timeout' | 'too-large' | 'failed';

/**
 * One line of the tunnel audit: who asked what, and how it ended. Never the query, a header, the
 * body or the secret: the path names the route and the record, and that is all the audit keeps.
 */
export interface ICloudAuditEntry {
    at: string;
    /** The relay's correlation id. */
    id: string;
    /** The central service the envelope came from; absent for a consumer's request. */
    via?: string;
    method?: string;
    /** The path without the query, cut at `CLOUD_AUDIT_MAX_PATH_LENGTH` characters. */
    path?: string;
    /** The api key the request was made with; not secret. */
    keyId?: string;
    /** The caller, only for an answer below 400 (see `record`). */
    userHid?: string;
    /** The status that travelled back. */
    status: number;
    /** From the envelope's arrival to its ack; for a transfer, to its end. */
    ms: number;
    outcome: CloudAuditOutcome;
    /** A transfer's request body bytes that reached the core. */
    bytesIn?: number;
    /** A transfer's answer body bytes that left the core. */
    bytesOut?: number;
}

export interface ICloudAuditLogOptions {
    /** The folder of the daily files; the server's `logDir` when not given, read at every write. */
    logDir?: string;
    /** Days a daily file is kept; `cloud.auditRetentionDays` when not given, read at every pruning. */
    retentionDays?: () => number;
    /** The local clock in milliseconds. */
    now?: () => number;
    /** Where lifecycle events go; the system log when not given. */
    log?: (message: string, variant: SystemLogVariant) => void;
    /** Lines waiting for their write beyond which new ones are dropped; `CLOUD_AUDIT_MAX_QUEUED_LINES` unless given. */
    maxQueuedLines?: number;
}

/** The daily job that keeps the audit within its retention while no request writes a line. */
export const CLOUD_AUDIT_RETENTION_JOB = 'cloud:audit-retention';

/**
 * The most of a path a line keeps. Every route the tunnel reaches has a far shorter one; a longer
 * path comes from an envelope that is refused, and its full length would only cost disk space.
 */
export const CLOUD_AUDIT_MAX_PATH_LENGTH = 256;

/**
 * Lines that may wait for their write. A relay flooding the core with envelopes it refuses at once
 * would otherwise grow the queue, and the process's memory, as fast as it sends; beyond this the
 * lines are dropped and counted, and the count is reported once the audit keeps up again.
 */
export const CLOUD_AUDIT_MAX_QUEUED_LINES = 10_000;

const FILE_PREFIX = 'cloud-tunnel-';
const FILE_PATTERN = /^cloud-tunnel-(\d{4}-\d{2}-\d{2})\.log$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The audit of herp Cloud traffic: one JSON line per tunnelled request in a daily file,
 * `<logDir>/cloud-tunnel-YYYY-MM-DD.log` (UTC days), kept `cloud.auditRetentionDays` days. The files
 * stand beside the server log but apart from it: one line per request is far too much for the log
 * viewer, and the retention differs. The connection's own events (paired, connected, stopped) go to
 * the system log instead (`lifecycle`), where an operator looks first.
 *
 * Writes are appended off the event loop, one after another, the way SystemLogMessageService writes;
 * `flush` awaits them. At most `CLOUD_AUDIT_MAX_QUEUED_LINES` wait at once, and a line keeps the first
 * `CLOUD_AUDIT_MAX_PATH_LENGTH` characters of its path, so a flood of envelopes bounds both the
 * memory and the disk space the audit takes.
 */
class CloudAuditLog {
    private static instance: CloudAuditLog;

    private readonly _logDir?: string;
    private readonly _retentionDays: () => number;
    private readonly _now: () => number;
    private readonly _log: (message: string, variant: SystemLogVariant) => void;
    private readonly _maxQueuedLines: number;
    private _writeQueue: Promise<void> = Promise.resolve();
    private _prunedDay?: string;
    /** Lines appended to the queue whose write has not finished. */
    private _queuedLines = 0;
    /** Lines dropped since the audit last kept up. */
    private _droppedLines = 0;

    public static getInstance(): CloudAuditLog {
        if (!CloudAuditLog.instance) {
            CloudAuditLog.instance = new CloudAuditLog();
        }
        return CloudAuditLog.instance;
    }

    constructor(options: ICloudAuditLogOptions = {}) {
        this._logDir = options.logDir;
        this._retentionDays = options.retentionDays ?? (() => getCloudConfig().auditRetentionDays);
        this._now = options.now ?? Date.now;
        this._log = options.log ?? ((message, variant) => {
            SystemLogMessageService.getInstance().log({ message, variant, source: 'server', category: 'administration', readableOnUi: false });
        });
        this._maxQueuedLines = options.maxQueuedLines ?? CLOUD_AUDIT_MAX_QUEUED_LINES;
    }

    /**
     * Registers the daily pruning, at boot of the serving process: the first line of a day prunes
     * too, but a tunnel that stays quiet for weeks writes none, and the retention is a promise about
     * what is kept.
     */
    public init(): void {
        CronService.getInstance().register({
            name: CLOUD_AUDIT_RETENTION_JOB,
            schedule: '40 3 * * *', // daily at 03:40
            runOnInit: true,
            handler: () => this.prune(),
        });
    }

    /** The folder the daily files lie in. */
    public get logDir(): string {
        return Path.resolve(this._logDir ?? getServerConfigs().logDir ?? 'logs');
    }

    /** The file of the UTC day `at` falls on. */
    public fileFor(at: number): string {
        return Path.join(this.logDir, `${FILE_PREFIX}${new Date(at).toISOString().slice(0, 10)}.log`);
    }

    /**
     * Appends one request's line. The caller's `userHid` is kept only for an answer below 400: the
     * api-key plugin names the key's owner before it checks the signature, so on a refused request
     * the hid would name whoever the attempt pretended to be.
     *
     * While `maxQueuedLines` lines wait for their write, the line is dropped and counted instead; the
     * next line that is taken reports the count as a lifecycle warning.
     */
    public record(entry: Omit<ICloudAuditEntry, 'at'>): void {
        if (this._queuedLines >= this._maxQueuedLines) {
            this._droppedLines++;
            return;
        }
        if (this._droppedLines > 0) {
            this.lifecycle(`${this._droppedLines} lines of the herp Cloud audit were dropped: the tunnel brought requests faster than the audit file could take them.`, 'warning');
            this._droppedLines = 0;
        }
        const now = this._now();
        const { userHid, ...rest } = entry;
        const line: ICloudAuditEntry = {
            at: new Date(now).toISOString(),
            ...rest,
            // Overrides the path in its place, so the line keeps its order.
            ...(rest.path !== undefined && rest.path.length > CLOUD_AUDIT_MAX_PATH_LENGTH ? { path: `${rest.path.slice(0, CLOUD_AUDIT_MAX_PATH_LENGTH)}…` } : {}),
            ...(userHid !== undefined && entry.status < 400 ? { userHid } : {}),
        };
        const file = this.fileFor(now);
        const day = line.at.slice(0, 10);
        const prune = this._prunedDay !== day;
        this._prunedDay = day;
        this._queuedLines++;
        this._writeQueue = this._writeQueue
            .then(async () => {
                await Fs.promises.mkdir(Path.dirname(file), { recursive: true });
                await Fs.promises.appendFile(file, `${JSON.stringify(line)}\n`, 'utf-8');
                if (prune) {
                    await this._prune(now);
                }
            })
            .catch((error: unknown) => {
                console.error('Failed to write the herp Cloud audit:', error);
            })
            .finally(() => {
                this._queuedLines--;
            });
    }

    /** A lifecycle event of the connection, for the system log. */
    public lifecycle(message: string, variant: SystemLogVariant): void {
        this._log(message, variant);
    }

    /** Resolves once every line queued so far has reached its file. */
    public flush(): Promise<void> {
        return this._writeQueue;
    }

    /** Deletes the daily files older than the retention; with the first line of each day. */
    public prune(): Promise<void> {
        const now = this._now();
        this._writeQueue = this._writeQueue
            .then(() => this._prune(now))
            .catch((error: unknown) => {
                console.error('Failed to prune the herp Cloud audit:', error);
            });
        return this._writeQueue;
    }

    private async _prune(now: number): Promise<void> {
        const days = this._retentionDays();
        const today = Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00.000Z`);
        const cutoff = today - days * DAY_MS;
        const names = await Fs.promises.readdir(this.logDir).catch((): Array<string> => []);
        for (const name of names) {
            const match = FILE_PATTERN.exec(name);
            if (match && Date.parse(`${match[1]}T00:00:00.000Z`) < cutoff) {
                await Fs.promises.rm(Path.join(this.logDir, name), { force: true });
            }
        }
    }
}

export default CloudAuditLog;
