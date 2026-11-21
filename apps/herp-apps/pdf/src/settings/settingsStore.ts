import { AppSettingsError } from "herp-app";
import type { IPdfSettings } from "./gotenbergOptions.js";

/**
 * @file The app settings, kept in memory. The app reads them at start (`refresh` in onReady) and
 * again each time an admin saves them (`refresh` in onSettingsChanged), so a new url, timeout or
 * password works without a restart. The core sends that change call only once and does not try
 * again. So a render also reads again (`ensure`) when the settings are older than `maxAgeMs`, and a
 * lost change call only delays a change by about a minute. When the first read fails, for example
 * because the app is not installed yet, there are no settings and the renderer falls back to the
 * sidecar, config.json or env. After a failed read a render tries again at most once per
 * `retryAfterMs`. A failed read keeps the settings read before. The values never go to a log line
 * or to config.json.
 */

/** Where the settings come from: `app.settings()` of the SDK, or a fake in the specs. */
export interface ISettingsSource {
    settings<T extends object>(): Promise<T>;
}

export interface ISettingsLog {
    info(message: string): void;
    warn(message: string): void;
}

export interface IPdfSettingsStoreOptions {
    log?: ISettingsLog;
    /** How long a render waits before it tries a failed read again. Default 30 seconds. */
    retryAfterMs?: number;
    /** After this time a render reads the settings again, also without a change call. Default 60 seconds. */
    maxAgeMs?: number;
    now?: () => number;
}

const DEFAULT_RETRY_AFTER_MS = 30_000;
const DEFAULT_MAX_AGE_MS = 60_000;

export class PdfSettingsStore {
    private _settings: IPdfSettings | undefined;
    /** When the newest read failed, undefined after a read that worked. */
    private _failedAt: number | undefined;
    /** When the read started whose settings are in memory now. */
    private _readAt: number | undefined;
    /**
     * Counts the reads. `_settled` is the newest read that has answered, with settings or with an
     * error. An older read that answers late is not used, also when the newer read failed: its
     * values can be from before the save the newer read was meant for.
     */
    private _started = 0;
    private _settled = 0;
    private _reading: Promise<boolean> | undefined;
    private readonly _log: ISettingsLog;
    private readonly _retryAfterMs: number;
    private readonly _maxAgeMs: number;
    private readonly _now: () => number;

    constructor(private readonly _source: ISettingsSource, options: IPdfSettingsStoreOptions = {}) {
        this._log = options.log ?? console;
        this._retryAfterMs = options.retryAfterMs ?? DEFAULT_RETRY_AFTER_MS;
        this._maxAgeMs = options.maxAgeMs ?? DEFAULT_MAX_AGE_MS;
        this._now = options.now ?? Date.now;
    }

    /** The settings of the last read that worked, or undefined when no read worked yet. */
    get current(): IPdfSettings | undefined {
        return this._settings;
    }

    /** Read the settings now. True when the read worked. A failed read keeps the settings read before. */
    refresh(): Promise<boolean> {
        const reading = this._read(++this._started);
        this._reading = reading;
        void reading.finally(() => {
            if (this._reading === reading) {
                this._reading = undefined;
            }
        });
        return reading;
    }

    /**
     * The settings for the next render. It reads again when no read worked yet or when the settings
     * are older than `maxAgeMs`. After a failed read it waits `retryAfterMs` before it tries again,
     * so a render does not ask the core each time. A read that runs is shared.
     */
    async ensure(): Promise<IPdfSettings | undefined> {
        const now = this._now();
        const stale = this._settings === undefined || this._readAt === undefined || now - this._readAt >= this._maxAgeMs;
        if (stale) {
            if (this._reading) {
                await this._reading;
            } else if (this._failedAt === undefined || now - this._failedAt >= this._retryAfterMs) {
                await this.refresh();
            }
        }
        return this._settings;
    }

    private async _read(sequence: number): Promise<boolean> {
        const startedAt = this._now();
        try {
            const settings = await this._source.settings<IPdfSettings>();
            if (sequence > this._settled) {
                this._settled = sequence;
                this._settings = { ...settings };
                this._readAt = startedAt;
                this._failedAt = undefined;
            }
            this._log.info("pdf: app settings read");
            return true;
        } catch (error) {
            if (sequence > this._settled) {
                this._settled = sequence;
                this._failedAt = this._now();
            }
            // The message of an AppSettingsError never names a value, so it can go to the log.
            const reason = error instanceof AppSettingsError ? error.reason : "failed";
            const message = error instanceof Error ? error.message : String(error);
            const fallback = this._settings === undefined
                ? "The app uses the sidecar, config.json or env until a read works."
                : "The app keeps the settings it read before.";
            this._log.warn(`pdf: app settings not read (${reason}): ${message} ${fallback}`);
            return false;
        }
    }
}
