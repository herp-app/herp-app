/**
 * @file When the tunnel dials the relay again (plan §12.2): after it lost the connection, after a
 * handshake failed, and after the relay asked it to wait.
 */

export const CLOUD_RECONNECT_POLICY = {
    /** The wait after the first failure... */
    baseDelayMs: 1_000,
    /** ...doubling with every further one, up to this much. */
    maxDelayMs: 30_000,
    /**
     * Handshakes per rolling minute, kept well below what the relay accepts, so a core never talks
     * itself into a `rate-limited` refusal and the relay's own backoff.
     */
    maxHandshakesPerMinute: 8,
    /** A connection that held this long was a good one: the waits after it start small again. */
    stableAfterMs: 60_000,
    /** Added at random to a wait the relay named (`retryAfterSeconds`), so cores told together do not come back together. */
    retryAfterJitterMs: 1_000,
} as const;

const WINDOW_MS = 60_000;

/** What the relay said about the failure, when it said anything. */
export interface ICloudReconnectAdvice {
    /** The relay's earliest reconnect, from its notice. */
    retryAfterSeconds?: number;
    /**
     * A draining relay turned the handshake away (`relay-shutdown`): its wait is followed as named,
     * the backoff does not grow, and the refused handshake does not count toward the cap, because a
     * relay that is shutting down says nothing about this core's own rate.
     */
    exempt?: boolean;
}

/** A handshake the cap counts, until it is exempted. */
export interface ICloudHandshakeRecord {
    /** Takes the handshake out of the cap, after the relay refused it with `relay-shutdown`. */
    exempt(): void;
}

interface IHandshake {
    at: number;
}

/**
 * The tunnel's backoff: exponential with full jitter in its upper half (half the base, plus up to
 * the other half at random), at least what the relay named plus a second of jitter, and at most
 * `maxHandshakesPerMinute` handshakes in any minute. The failures count from the last connection
 * that held for `stableAfterMs`; a flapping link therefore keeps its long waits.
 */
export class CloudReconnectPolicy {
    private readonly _now: () => number;
    private readonly _random: () => number;
    private _failures = 0;
    private _handshakes: Array<IHandshake> = [];
    private _connectedAt?: number;

    /** @param options The local clock in milliseconds, and a random source in [0, 1) for the jitter. */
    constructor(options: { now: () => number; random: () => number }) {
        this._now = options.now;
        this._random = options.random;
    }

    /** The failures since the last connection that held; the waits grow with them. */
    public get failures(): number {
        return this._failures;
    }

    /** A handshake starts now; it counts toward the per-minute cap unless exempted. */
    public noteHandshake(): ICloudHandshakeRecord {
        const handshake: IHandshake = { at: this._now() };
        this._handshakes.push(handshake);
        return {
            exempt: () => {
                this._handshakes = this._handshakes.filter((entry) => entry !== handshake);
            },
        };
    }

    /** The handshake connected. */
    public noteConnected(): void {
        this._connectedAt = this._now();
    }

    /** The connection ended; one that held long enough clears the failures. */
    public noteLost(): void {
        if (this._connectedAt !== undefined && this._now() - this._connectedAt >= CLOUD_RECONNECT_POLICY.stableAfterMs) {
            this._failures = 0;
        }
        this._connectedAt = undefined;
    }

    /** The operator asked for a connection now: the waits start small again; the cap stays. */
    public reset(): void {
        this._failures = 0;
    }

    /** The wait before a first handshake: none, unless the cap is spent. */
    public startDelay(): number {
        return this._capWait();
    }

    /** The wait before the next handshake after a failed one or a lost connection. */
    public nextDelay(advice: ICloudReconnectAdvice = {}): number {
        const { baseDelayMs, maxDelayMs, retryAfterJitterMs } = CLOUD_RECONNECT_POLICY;
        const named = advice.retryAfterSeconds !== undefined && advice.retryAfterSeconds >= 0
            ? advice.retryAfterSeconds * 1000 + this._random() * retryAfterJitterMs
            : undefined;
        let delay: number;
        if (advice.exempt) {
            delay = named ?? baseDelayMs + this._random() * retryAfterJitterMs;
        } else {
            this._failures++;
            const base = Math.min(maxDelayMs, baseDelayMs * 2 ** (this._failures - 1));
            delay = Math.max(base / 2 + this._random() * (base / 2), named ?? 0);
        }
        return Math.round(Math.max(delay, this._capWait()));
    }

    /** How long until one more handshake fits into the rolling minute. */
    private _capWait(): number {
        const now = this._now();
        const max = CLOUD_RECONNECT_POLICY.maxHandshakesPerMinute;
        this._handshakes = this._handshakes.filter((entry) => now - entry.at < WINDOW_MS);
        if (this._handshakes.length < max) {
            return 0;
        }
        return this._handshakes[this._handshakes.length - max].at + WINDOW_MS - now;
    }
}
