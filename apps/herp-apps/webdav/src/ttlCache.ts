/**
 * @file The short cache of folder listings: callers at the same time share one load, and the result
 * is reused for a few seconds after the load is done.
 */

/**
 * Short-lived, single-flight cache keyed by string. Two purposes, both
 * aimed at bursts of near-identical requests:
 *
 *  - **coalescing**: concurrent callers for the same key share ONE in-flight
 *    promise instead of each firing its own query. macOS probes a whole
 *    folder listing per visible entry (it mistakes "…e.V" names for
 *    packages and asks for "…/Contents"), so a single browse fans out into
 *    dozens of identical entity-list queries within milliseconds.
 *  - **debouncing**: a resolved value is reused for `ttlMs`, so rapid
 *    re-navigation doesn't re-query.
 *
 * The TTL is deliberately tiny (seconds) — long enough to swallow a burst,
 * short enough that content changes still surface almost immediately. It
 * starts when the load is done: a load that takes longer than the TTL (a big
 * list loaded in pages) is shared until it ends and never started twice. A
 * rejected promise is evicted at once so the next caller retries rather than
 * being served a stale error for the whole window.
 */
export default class TtlCache<T> {
    private readonly _ttlMs: number;
    private readonly _entries = new Map<string, { value: Promise<T>; expiresAt: number }>();

    constructor(ttlMs: number) {
        this._ttlMs = ttlMs;
    }

    public get(key: string, factory: () => Promise<T>): Promise<T> {
        if (this._ttlMs <= 0) return factory(); // disabled

        const now = Date.now();
        const hit = this._entries.get(key);
        if (hit && hit.expiresAt > now) return hit.value;

        const value = factory();
        // While the load runs, every caller shares it; the window starts when it is done.
        const entry = { value, expiresAt: Number.POSITIVE_INFINITY };
        this._entries.set(key, entry);

        // Don't serve a failed query for the whole TTL — drop it so the next
        // caller retries. (Guard against evicting a newer entry for the key.)
        value.then(
            () => {
                entry.expiresAt = Date.now() + this._ttlMs;
            },
            () => {
                if (this._entries.get(key) === entry) this._entries.delete(key);
            },
        );

        if (this._entries.size > 128) this._prune(now);
        return value;
    }

    private _prune(now: number): void {
        for (const [key, entry] of this._entries) {
            if (entry.expiresAt <= now) this._entries.delete(key);
        }
    }
}
