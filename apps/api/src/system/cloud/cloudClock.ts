import { CLOUD_MAX_CLOCK_OFFSET_MS } from 'herp-core/cloud';

/**
 * @file The corrected clock of Cloud Connect: the offset to each peer's time, so signed tokens fall
 * into the window the peer accepts.
 */

/** Whose clock: cloud-api's (claim, disconnect, entitlement) or the relay's (tunnel handshake). */
export type CloudClockSource = 'api' | 'relay';

/** How a problem sentence names each peer's clock, at its start. */
const SOURCE_NAMES: Record<CloudClockSource, string> = { api: "cloud-api's clock", relay: "The relay's clock" };

/** An HTTP `Date` has whole seconds, so an offset read from one is only trusted beyond this much change. */
const DATE_HEADER_RESOLUTION_MS = 2_000;

/** A duration for a sentence: seconds, minutes or hours, whichever reads best. */
function describeDuration(ms: number): string {
    const seconds = Math.round(Math.abs(ms) / 1000);
    if (seconds < 120) {
        return `${seconds} seconds`;
    }
    const minutes = Math.round(seconds / 60);
    return minutes < 120 ? `${minutes} minutes` : `${Math.round(minutes / 60)} hours`;
}

/**
 * The cloud's clocks as this core sees them: the local clock plus one offset per peer. Instance
 * tokens carry `iat` and `exp`, which the cloud checks against its own clock with one minute of
 * tolerance, so the core mints them on the clock of the peer they are for.
 *
 * An offset is taken over only up to `CLOUD_MAX_CLOCK_OFFSET_MS`. A larger one is ignored and
 * reported as a problem instead: a peer that is compromised or impersonated (a MITM, a forged
 * notice) could otherwise move the core's clock by days and collect future-dated tokens to replay
 * later. Nothing here is persisted; a restarted core learns the offsets anew.
 */
export class CloudClock {
    private readonly _localNow: () => number;
    private _offsets: { api?: number; relay?: number } = {};
    /** The last offset refused per source, until an acceptable one arrives. */
    private _refused: { api?: number; relay?: number } = {};

    /** @param localNow The local clock in milliseconds; specs pass a fixed one. */
    constructor(localNow: () => number = Date.now) {
        this._localNow = localNow;
    }

    /** Milliseconds since the epoch on the peer's clock, as far as the core knows it. */
    public now(source: CloudClockSource): number {
        return this._localNow() + (this._offsets[source] ?? 0);
    }

    /** Seconds since the epoch on the peer's clock: the unit of every token time claim. */
    public nowSeconds(source: CloudClockSource): number {
        return Math.floor(this.now(source) / 1000);
    }

    /**
     * Takes over the time a peer reported in ISO 8601 (a relay notice or heartbeat ack, cloud-api's
     * `serverTime`). Answers whether the offset was applied; an unreadable time is ignored.
     */
    public applyServerTime(serverTime: string | undefined, source: CloudClockSource): boolean {
        const peerNow = serverTime === undefined ? Number.NaN : Date.parse(serverTime);
        if (!Number.isFinite(peerNow)) {
            return false;
        }
        return this._apply(source, peerNow - this._localNow());
    }

    /**
     * Takes over cloud-api's clock from the `Date` header of one of its answers. The header has whole
     * seconds, so the offset only moves when it is off by more than two of them.
     */
    public applyDateHeader(value: string | null | undefined): boolean {
        const peerNow = value ? Date.parse(value) : Number.NaN;
        if (!Number.isFinite(peerNow)) {
            return false;
        }
        const offset = peerNow - this._localNow();
        if (Math.abs(offset - (this._offsets.api ?? 0)) <= DATE_HEADER_RESOLUTION_MS) {
            delete this._refused.api;
            return false;
        }
        return this._apply('api', offset);
    }

    /** The offsets in use, for the status (`clockOffsetMs`). */
    public offsets(): { api?: number; relay?: number } {
        return { ...this._offsets };
    }

    /** One readable sentence per peer whose last reported clock was too far off to be taken over. */
    public problems(): Array<string> {
        const maxMinutes = CLOUD_MAX_CLOCK_OFFSET_MS / 60_000;
        return (Object.keys(this._refused) as Array<CloudClockSource>).map((source) => {
            const offset = this._refused[source] ?? 0;
            const direction = offset > 0 ? 'ahead of' : 'behind';
            return `${SOURCE_NAMES[source]} is ${describeDuration(offset)} ${direction} this server's, more than the ${maxMinutes} minutes Cloud Connect corrects; tokens are minted on the server's own clock. Check the server's time.`;
        });
    }

    /** Forgets every offset and problem, as after a disconnect. */
    public reset(): void {
        this._offsets = {};
        this._refused = {};
    }

    private _apply(source: CloudClockSource, offset: number): boolean {
        if (Math.abs(offset) > CLOUD_MAX_CLOCK_OFFSET_MS) {
            this._refused[source] = offset;
            return false;
        }
        this._offsets[source] = offset;
        delete this._refused[source];
        return true;
    }
}
