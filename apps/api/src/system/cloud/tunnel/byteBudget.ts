/**
 * @file The core's outbound byte budget on the tunnel: a token bucket over the bytes of the answers,
 * kept below what the relay accepts, so large answers slow one consumer down (`instance-busy`)
 * instead of getting the whole tunnel closed.
 */

/** A token bucket over bytes. */
export interface ICloudByteBudgetOptions {
    capacityBytes: number;
    refillBytesPerSecond: number;
    /** The local clock in milliseconds. */
    now: () => number;
}

/**
 * The core's outbound byte budget on the tunnel (`CLOUD_TUNNEL_BYTE_BUDGETS.coreOutbound`). The relay
 * closes a tunnel whose answers run its own, larger budget dry, which takes the instance offline for
 * every consumer at once; this budget keeps the core below it, so a consumer asking for large answers
 * in parallel is slowed down (`instance-busy`) instead.
 *
 * An answer's size is known only after its route ran, so a request reserves the most it may send
 * before it is injected and settles with what it did send. The reservations together never exceed
 * the bucket; only the small JSON part above a full body can take it below zero for a moment, which
 * the relay's margin absorbs.
 */
export class CloudByteBudget {
    private readonly _capacity: number;
    private readonly _refillPerMs: number;
    private readonly _now: () => number;
    private _tokens: number;
    private _at: number;

    constructor(options: ICloudByteBudgetOptions) {
        this._capacity = options.capacityBytes;
        this._refillPerMs = options.refillBytesPerSecond / 1000;
        this._now = options.now;
        this._tokens = options.capacityBytes;
        this._at = options.now();
    }

    /** The bytes that may be sent now. */
    public get available(): number {
        this._refill();
        return this._tokens;
    }

    /**
     * Takes `bytes` if the bucket holds them, and answers `undefined`; otherwise takes nothing and
     * answers the whole seconds until it will (at least 1).
     */
    public reserve(bytes: number): number | undefined {
        this._refill();
        if (this._tokens >= bytes) {
            this._tokens -= bytes;
            return undefined;
        }
        return Math.max(1, Math.ceil((bytes - this._tokens) / this._refillPerMs / 1000));
    }

    /** Settles a reservation: what was reserved and not sent comes back, what was sent beyond it is taken. */
    public settle(reserved: number, sent: number): void {
        this._refill();
        this._tokens = Math.min(this._capacity, this._tokens + reserved - sent);
    }

    private _refill(): void {
        const now = this._now();
        if (now > this._at) {
            this._tokens = Math.min(this._capacity, this._tokens + (now - this._at) * this._refillPerMs);
        }
        this._at = Math.max(this._at, now);
    }
}
