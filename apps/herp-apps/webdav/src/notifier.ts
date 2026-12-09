import type HerpApi from "./herpApi.js";
import type { ILogger } from "./logger.js";
import type { INotifyConfig, IPrincipalCredentials } from "./types.js";
import { classifyFailure, type Severity } from "./notifyCases.js";

/**
 * @file The notifier: sends the reason of a failed DAV request back into herp, as a message in the
 * user's bell and, for warnings and errors, as a line in the system log. Its settings come from the
 * app settings and can change while the app runs (`configure`).
 */

const RANK: Record<Severity, number> = { info: 0, warning: 1, error: 2 };
const DEFAULTS = { throttleMs: 60_000, maxPerMinute: 10, minSeverity: "info" as Severity };

/**
 * Turns WebDAV failures into herp feedback: a plain notification in the
 * user's bell (channel 1) and a technical line in the admin system log
 * (channel 2, warning+ only). DAV clients hide the response body — this is
 * how the user ever learns *why* "-8058" happened.
 *
 * Fire-and-forget: `report()` classifies + throttles synchronously and kicks
 * off delivery without blocking the DAV response; delivery errors are logged,
 * never surfaced. Throttling is essential — a single failed Finder action
 * retries the same request many times.
 */
export default class Notifier {
    private readonly _api: HerpApi;
    private readonly _log: ILogger;
    private _enabled = true;
    private _throttleMs = DEFAULTS.throttleMs;
    private _maxPerMinute = DEFAULTS.maxPerMinute;
    private _minRank = RANK[DEFAULTS.minSeverity];
    private _writeLog = true;

    /** dedup key → expiry (ms). */
    private readonly _recent = new Map<string, number>();
    /** principal → recent notification timestamps (rolling minute). */
    private readonly _rate = new Map<string, Array<number>>();

    constructor(api: HerpApi, log: ILogger, config: INotifyConfig = {}) {
        this._api = api;
        this._log = log;
        this.configure(config);
    }

    /** Take new settings: called at start and each time an admin saves the app settings. */
    public configure(config: INotifyConfig): void {
        this._enabled = config.enabled !== false;
        this._throttleMs = config.throttleMs ?? DEFAULTS.throttleMs;
        this._maxPerMinute = config.maxPerMinute ?? DEFAULTS.maxPerMinute;
        this._minRank = RANK[config.minSeverity ?? DEFAULTS.minSeverity];
        this._writeLog = config.log !== false;
    }

    /**
     * Classify a failed request and, if it's notify-worthy and not throttled,
     * deliver it. Safe to call on every failure — noise (404s, unmatched 4xx)
     * is dropped by the classifier.
     */
    public report(
        credentials: IPrincipalCredentials,
        failure: { method: string; path: string; status: number; reason: string },
    ): void {
        if (!this._enabled) return;

        const event = classifyFailure(failure.status, failure.reason, failure.path);
        if (!event) return;

        const now = Date.now();
        const dedupKey = `${credentials.keyId}:${event.code}:${failure.path}`;
        if (this._throttled(dedupKey, now) || this._overRate(credentials.keyId, now)) return;
        this._remember(dedupKey, credentials.keyId, now);

        // Don't block the DAV response on notification delivery.
        void this._deliver(credentials, event, failure);
    }

    private _throttled(key: string, now: number): boolean {
        const expiry = this._recent.get(key);
        return expiry !== undefined && expiry > now;
    }

    private _overRate(principal: string, now: number): boolean {
        const stamps = (this._rate.get(principal) ?? []).filter((t) => t > now - 60_000);
        this._rate.set(principal, stamps);
        return stamps.length >= this._maxPerMinute;
    }

    private _remember(dedupKey: string, principal: string, now: number): void {
        this._recent.set(dedupKey, now + this._throttleMs);
        this._rate.set(principal, [...(this._rate.get(principal) ?? []), now]);
        if (this._recent.size > 512) this._prune(now);
    }

    private _prune(now: number): void {
        for (const [key, expiry] of this._recent) {
            if (expiry <= now) this._recent.delete(key);
        }
    }

    private async _deliver(
        credentials: IPrincipalCredentials,
        event: ReturnType<typeof classifyFailure> & object,
        failure: { method: string; path: string; status: number },
    ): Promise<void> {
        // Channel 1 — the user's bell (gated by minSeverity).
        if (event.userMessage && RANK[event.severity] >= this._minRank) {
            try {
                await this._api.notifyUser(credentials, { message: event.userMessage, severity: event.severity });
            } catch (error) {
                this._log.warn({ err: error, code: event.code }, "webdav notification (bell) failed");
            }
        }

        // Channel 2 — the admin system log (warning+ only; info is user-only noise).
        if (this._writeLog && RANK[event.severity] >= RANK.warning) {
            try {
                await this._api.systemLog(credentials, {
                    message: event.logMessage,
                    variant: event.severity,
                    category: "webdav",
                    details: `${failure.method} ${failure.path} (api ${failure.status}) [${event.code}]`,
                });
            } catch (error) {
                this._log.warn({ err: error, code: event.code }, "webdav notification (log) failed");
            }
        }
    }
}
