/**
 * @file How many envelopes one tunnel socket may bring per second. Refusing an envelope is cheap but
 * still costs an audit line, so a relay sending far more than a core can serve is cut off; the limit
 * lies above what 32 busy slots can process.
 */

/** How many `request` events one socket may bring within a window. */
export interface ICloudRequestRateLimit {
    windowMs: number;
    maxRequests: number;
}

/**
 * The rate of `request` events the core takes on one socket. The protocol's cap on unanswered
 * requests does not bound the rate: an envelope the core refuses at once (a path off the allowlist, a
 * missing Bearer, a full slot table) is answered before the next arrives, yet costs an audit line. So a relay that sends far more than a core can serve is
 * cut off, however fast each envelope is answered.
 *
 * The limit lies above what one core serves: every envelope that reaches a route holds one of the
 * 32 slots (`maxInFlight`) until the route is done, so 2,000 a second would keep every slot busy
 * all the time with routes that finish within 16 ms on average. What comes faster is a flood of
 * envelopes the core refuses.
 */
export const CLOUD_TUNNEL_REQUEST_RATE: ICloudRequestRateLimit = {
    windowMs: 1_000,
    maxRequests: 2_000,
};

/**
 * A sliding-window counter: the events of the current window plus the share of the previous window
 * that the sliding window still covers, taking the previous window's events as spread evenly over
 * it. An estimate in constant memory, which is all a limit this far above the real rate needs.
 */
export class CloudRequestRate {
    private readonly _windowMs: number;
    private readonly _maxRequests: number;
    private readonly _now: () => number;
    private _windowStart: number;
    private _current = 0;
    private _previous = 0;

    constructor(limit: ICloudRequestRateLimit, now: () => number) {
        this._windowMs = limit.windowMs;
        this._maxRequests = limit.maxRequests;
        this._now = now;
        this._windowStart = this._startOf(now());
    }

    /** Counts one event; answers whether the rate is still within the limit. */
    public note(): boolean {
        const now = this._now();
        const start = this._startOf(now);
        if (start !== this._windowStart) {
            this._previous = start - this._windowStart === this._windowMs ? this._current : 0;
            this._current = 0;
            this._windowStart = start;
        }
        this._current++;
        const overlap = 1 - (now - start) / this._windowMs;
        return this._previous * overlap + this._current <= this._maxRequests;
    }

    private _startOf(at: number): number {
        return Math.floor(at / this._windowMs) * this._windowMs;
    }
}
