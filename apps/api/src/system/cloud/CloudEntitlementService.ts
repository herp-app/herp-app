import type { ICloudConnectEntitlement } from 'herp-types';
import type { ICloudEntitlementGrant } from 'herp-types/cloud';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import { countActiveUsers } from './activeUsers.js';
import type { ICloudAnchor } from './cloudAnchor.js';
import { CloudApiError } from './CloudApiClient.js';
import type { CloudClock } from './cloudClock.js';
import { CloudIdentityError } from './CloudIdentityService.js';
import { systemCloudScheduler } from './cloudScheduler.js';
import type { ICloudScheduler, ICloudTimer } from './cloudScheduler.js';
import type CloudStateStore from './CloudStateStore.js';
import type { CloudStateChanges, ICloudEntitlementRecord, ICloudState } from './CloudStateStore.js';
import { verifyCloudEntitlement } from './entitlementVerifier.js';
import type { ICloudVerifiedEntitlement } from './entitlementVerifier.js';

/** @file The herp Cloud entitlement: fetched with the user count, kept, verified offline and refreshed hourly and on demand. */

/** What asked for a refresh. */
export type CloudRefreshTrigger = 'boot' | 'claim' | 'connect' | 'push' | 'timer' | 'reconnect';

export const CLOUD_ENTITLEMENT_TIMING = {
    /** The regular refresh, hourly... */
    refreshIntervalMs: 60 * 60 * 1000,
    /** ...give or take this much, so cores restarted together do not refresh together. */
    refreshJitterMs: 5 * 60 * 1000,
    /** A grant refreshed within this long is `valid`; after that it is `grace` until its `exp`. */
    validForMs: 2 * 60 * 60 * 1000,
    /**
     * The least time between two fetches pushes (`entitlement-changed`) ask for. Only pushes count:
     * a change pushed right after another fetch (the claim's, a connect's) is fetched at once, while
     * a relay that keeps pushing cannot hold the core in a polling loop against cloud-api.
     */
    pushSpacingMs: 10 * 1000,
    /** The least time between a fetch and one a tunnel connect asks for. */
    connectSpacingMs: 60 * 1000,
    /** The wait after a 429 that named none. */
    rateLimitedRetryMs: 60 * 1000,
} as const;

/** The entitlement as the status shows it, with the verified content when there is one. */
export interface ICloudEntitlementReading {
    status: ICloudConnectEntitlement;
    verified?: ICloudVerifiedEntitlement;
}

export interface IReadCloudEntitlementContext {
    /** The anchor the token is verified against; without one nothing verifies. */
    anchor?: Pick<ICloudAnchor, 'keys'>;
    clock: CloudClock;
    /** The local clock in milliseconds, which `refreshedAt` was taken on. */
    now: number;
}

/**
 * The entitlement's state, derived from what is stored whenever it is read, so it never goes stale
 * and survives a restart without being written:
 * - `none`: nothing fetched yet;
 * - `invalid`: revoked, or the token held does not verify (`exp` aside);
 * - `expired`: its `exp` has passed on cloud-api's clock as corrected;
 * - `valid`: refreshed successfully within the last two hours;
 * - `grace`: older than that, but before `exp`.
 */
export function readCloudEntitlement(state: ICloudState, context: IReadCloudEntitlementContext): ICloudEntitlementReading {
    const record: ICloudEntitlementRecord = state.entitlement ?? {};
    const history: Omit<ICloudConnectEntitlement, 'state'> = {
        ...(record.refreshedAt !== undefined ? { refreshedAt: record.refreshedAt } : {}),
        ...(record.lastAttemptAt !== undefined ? { lastAttemptAt: record.lastAttemptAt } : {}),
        ...(record.lastError !== undefined ? { lastError: record.lastError } : {}),
    };
    if (record.revoked) {
        return { status: { state: 'invalid', ...history } };
    }
    if (record.token === undefined) {
        return { status: { state: 'none', ...history } };
    }
    if (!context.anchor || !state.identity) {
        return { status: { state: 'invalid', ...history, lastError: record.lastError ?? 'This core has no cloud anchor to verify the entitlement with.' } };
    }
    const nowSeconds = context.clock.nowSeconds('api');
    const verified = verifyCloudEntitlement(record.token, { anchor: context.anchor, instanceId: state.identity.instanceId, nowSeconds });
    if ('reason' in verified) {
        return { status: { state: 'invalid', ...history, lastError: record.lastError ?? `The entitlement held is refused: ${verified.reason}.` } };
    }
    const refreshedAt = record.refreshedAt !== undefined ? Date.parse(record.refreshedAt) : Number.NaN;
    const fresh = Number.isFinite(refreshedAt) && context.now - refreshedAt <= CLOUD_ENTITLEMENT_TIMING.validForMs;
    return {
        status: {
            state: verified.exp <= nowSeconds ? 'expired' : fresh ? 'valid' : 'grace',
            features: verified.features,
            validUntil: new Date(verified.exp * 1000).toISOString(),
            ...history,
        },
        verified,
    };
}

/** What the orchestrator hears about a refresh; the tunnel follows these. */
export interface ICloudEntitlementListener {
    /** A verified grant was stored. */
    granted?(): void;
    /** cloud-api answered `instance-revoked`. */
    revoked?(): void;
    /** cloud-api answered `instance-unknown`: it no longer knows the instance (`CloudConnectService.noteInstanceUnknown`). */
    instanceUnknown?(): Promise<void> | void;
}

export interface ICloudEntitlementServiceOptions {
    store: CloudStateStore;
    anchor: Pick<ICloudAnchor, 'keys'>;
    /** The refresh call, `CloudApiClient.fetchEntitlement`. */
    fetch: (activeUsers?: number) => Promise<ICloudEntitlementGrant>;
    /** The cloud clocks; the refresh's own answer corrects cloud-api's. */
    clock: CloudClock;
    /** The local clock in milliseconds. */
    now?: () => number;
    scheduler?: ICloudScheduler;
    /** In [0, 1), for the jitter of the hourly refresh. */
    random?: () => number;
    countActiveUsers?: () => Promise<number>;
    listener?: ICloudEntitlementListener;
    /** Where a refresh that broke on this side is reported; the system log when not given. */
    warn?: (message: string) => void;
}

type FetchOutcome = { grant: ICloudEntitlementGrant } | { error: unknown };

/** One sentence for the status on why a refresh failed. */
function describeFailure(error: unknown): string {
    if (error instanceof CloudApiError) {
        return error.status === undefined ? error.message : `herp Cloud refused the refresh (${error.code ?? error.status}): ${error.message}`;
    }
    if (error instanceof CloudIdentityError) {
        return error.message;
    }
    return `The entitlement refresh failed: ${(error as Error)?.message ?? String(error)}`;
}

/**
 * The entitlement: what herp Cloud grants this instance, fetched with the user count, kept, and
 * verified offline against the anchor.
 *
 * Refreshes run hourly while the instance is paired, and on demand: after the claim, after every
 * tunnel connect, on an `entitlement-changed` push, and when the operator reconnects. They run one
 * at a time; asks during a fetch collapse into one more fetch after it. A push or connect that
 * comes soon after a fetch is deferred instead of dropped, to the spacing below, because the fetch
 * before it may have missed the change it announces: pushes thus cost at most one fetch per ten
 * seconds and reconnect storms at most one per minute, however often they come.
 *
 * A grant is stored only when it verifies and is not older (`iat`) than the one held, so a replayed
 * older grant cannot take back a change. A failure never blocks the installation: the grant held
 * stays usable until its `exp` (the grace period), and only cloud functions follow its state. That
 * includes a fresh grant that does not verify: it is refused and noted, never stored over the held one.
 */
class CloudEntitlementService {
    private readonly _store: CloudStateStore;
    private readonly _anchor: Pick<ICloudAnchor, 'keys'>;
    private readonly _fetchGrant: (activeUsers?: number) => Promise<ICloudEntitlementGrant>;
    private readonly _clock: CloudClock;
    private readonly _now: () => number;
    private readonly _scheduler: ICloudScheduler;
    private readonly _random: () => number;
    private readonly _countActiveUsers: () => Promise<number>;
    private readonly _listener: ICloudEntitlementListener;
    private readonly _warn: (message: string) => void;

    private _running = false;
    /** Raised by `stop`, so a fetch still under way keeps its answer to itself. */
    private _generation = 0;
    private _inFlight?: Promise<void>;
    private _queued?: Promise<void>;
    /** When the last fetch started, on the local clock. */
    private _lastFetchAt?: number;
    /** When the last fetch a push asked for started, on the local clock. */
    private _lastPushFetchAt?: number;
    /** Whether a push waits for a fetch: the next one that starts serves it. */
    private _pushWaiting = false;
    /** The next regular refresh, or the retry after a 429. */
    private _next?: ICloudTimer;
    /** A push or connect waiting for its spacing. */
    private _deferred?: { due: number; timer: ICloudTimer };

    constructor(options: ICloudEntitlementServiceOptions) {
        this._store = options.store;
        this._anchor = options.anchor;
        this._fetchGrant = options.fetch;
        this._clock = options.clock;
        this._now = options.now ?? Date.now;
        this._scheduler = options.scheduler ?? systemCloudScheduler;
        this._random = options.random ?? Math.random;
        this._countActiveUsers = options.countActiveUsers ?? (() => countActiveUsers());
        this._listener = options.listener ?? {};
        this._warn = options.warn ?? ((message) => {
            SystemLogMessageService.getInstance().log({ message, variant: 'warning', source: 'server', category: 'administration' });
        });
    }

    /** Whether refreshes run: between `start` and `stop`. */
    public get running(): boolean {
        return this._running;
    }

    /**
     * Starts the refreshes, for a paired instance. With a trigger it fetches at once (the boot of a
     * paired core, the claim) and answers when that fetch is done; without one the first refresh is
     * the next regular one, as after a disconnect that did not go through.
     */
    public start(trigger?: CloudRefreshTrigger): Promise<void> {
        this._running = true;
        if (trigger !== undefined) {
            return this.refresh(trigger);
        }
        this._scheduleNext(this._regularDelay());
        return Promise.resolve();
    }

    /**
     * Stops every refresh at once. A fetch under way finishes, but writes nothing: what it fetched
     * may belong to a pairing that is about to go. `settled` waits for it.
     */
    public stop(): void {
        this._running = false;
        this._generation++;
        this._next?.cancel();
        this._next = undefined;
        this._deferred?.timer.cancel();
        this._deferred = undefined;
        this._pushWaiting = false;
    }

    /** Resolves once no fetch is under way any more. */
    public async settled(): Promise<void> {
        while (this._inFlight || this._queued) {
            await (this._queued ?? this._inFlight);
        }
    }

    /**
     * Asks for a fresh grant. Answers when the fetch that serves the ask is done; a deferred push or
     * connect answers at once, its fetch follows when the spacing allows. Nothing happens while the
     * refreshes are stopped.
     */
    public refresh(trigger: CloudRefreshTrigger): Promise<void> {
        if (!this._running) {
            return Promise.resolve();
        }
        // A push is spaced from the last fetch a push asked for, a connect from any fetch.
        const spacing = trigger === 'push' ? CLOUD_ENTITLEMENT_TIMING.pushSpacingMs
            : trigger === 'connect' ? CLOUD_ENTITLEMENT_TIMING.connectSpacingMs
                : 0;
        const last = trigger === 'push' ? this._lastPushFetchAt : this._lastFetchAt;
        if (trigger === 'push') {
            this._pushWaiting = true;
        }
        if (spacing > 0 && last !== undefined && this._now() < last + spacing) {
            this._defer(last + spacing);
            return Promise.resolve();
        }
        return this._run();
    }

    /** The entitlement as stored now, read against this service's anchor and clock. */
    public async read(state?: ICloudState): Promise<ICloudEntitlementReading> {
        return readCloudEntitlement(state ?? await this._store.load(), { anchor: this._anchor, clock: this._clock, now: this._now() });
    }

    /**
     * Any fetch that starts after the ask serves it, so one deferred fetch serves every ask that
     * comes before it; a later ask that needs an earlier fetch moves it forward.
     */
    private _defer(due: number): void {
        if (this._deferred && this._deferred.due <= due) {
            return;
        }
        this._deferred?.timer.cancel();
        const timer = this._scheduler.schedule(() => {
            this._deferred = undefined;
            void this._run();
        }, due - this._now());
        this._deferred = { due, timer };
    }

    private _run(): Promise<void> {
        if (!this._running) {
            return Promise.resolve();
        }
        if (this._inFlight) {
            this._queued ??= this._inFlight.then(() => {
                this._queued = undefined;
                return this._run();
            });
            return this._queued;
        }
        const run = this._fetch(this._generation).finally(() => {
            if (this._inFlight === run) {
                this._inFlight = undefined;
            }
        });
        this._inFlight = run;
        return run;
    }

    private async _fetch(generation: number): Promise<void> {
        this._deferred?.timer.cancel();
        this._deferred = undefined;
        this._lastFetchAt = this._now();
        if (this._pushWaiting) {
            this._pushWaiting = false;
            this._lastPushFetchAt = this._lastFetchAt;
        }
        const attemptedAt = new Date(this._lastFetchAt).toISOString();
        let nextDelay = this._regularDelay();
        try {
            let activeUsers: number | undefined;
            try {
                activeUsers = await this._countActiveUsers();
            } catch {
                // Without a count the report is left out, and cloud-api keeps the last one it has.
                activeUsers = undefined;
            }
            let outcome: FetchOutcome;
            try {
                outcome = { grant: await this._fetchGrant(activeUsers) };
            } catch (error) {
                outcome = { error };
            }
            if (generation !== this._generation) {
                return;
            }
            if ('error' in outcome && outcome.error instanceof CloudApiError && outcome.error.status === 429) {
                // Rate limited: nothing about the grant changed, so nothing is written.
                const retryAfterMs = (outcome.error.retryAfterSeconds ?? 0) * 1000;
                nextDelay = retryAfterMs > 0 ? retryAfterMs : CLOUD_ENTITLEMENT_TIMING.rateLimitedRetryMs;
                return;
            }
            await this._apply(outcome, { generation, attemptedAt, activeUsers });
        } catch (error) {
            this._warn(`The cloud entitlement could not be refreshed: ${(error as Error)?.message ?? String(error)}`);
        } finally {
            if (this._running && generation === this._generation) {
                this._scheduleNext(nextDelay);
            }
        }
    }

    /** Writes what a fetch brought and tells the listener. */
    private async _apply(outcome: FetchOutcome, context: { generation: number; attemptedAt: string; activeUsers?: number }): Promise<void> {
        const state = await this._store.load();
        if (context.generation !== this._generation || !state.pairing || !state.identity) {
            return;
        }
        const previous: ICloudEntitlementRecord = state.entitlement ?? {};
        const failed = async (lastError: string, revoked?: boolean): Promise<void> => {
            await this._store.update({ entitlement: { ...previous, lastAttemptAt: context.attemptedAt, lastError, ...(revoked ? { revoked } : {}) } });
        };

        if ('error' in outcome) {
            const code = outcome.error instanceof CloudApiError ? outcome.error.code : undefined;
            if (code === 'instance-revoked') {
                await failed('herp Cloud revoked this instance; cloud functions stay off until herp Cloud reinstates it.', true);
                this._listener.revoked?.();
            } else if (code === 'instance-unknown') {
                await failed('herp Cloud no longer knows this instance.');
                await this._listener.instanceUnknown?.();
            } else {
                await failed(describeFailure(outcome.error));
            }
            return;
        }

        const { token } = outcome.grant;
        const nowSeconds = this._clock.nowSeconds('api');
        const verified = verifyCloudEntitlement(token, { anchor: this._anchor, instanceId: state.identity.instanceId, nowSeconds, rejectFutureIat: true });
        if ('reason' in verified) {
            // Refused like any failed refresh: the grant held stays in force through its grace, so a
            // signing key this core's anchor does not know yet cannot take the public API down at once.
            await failed(`herp Cloud sent an entitlement this core cannot verify: ${verified.reason}.`);
            return;
        }
        const held = previous.token !== undefined && !previous.revoked
            ? verifyCloudEntitlement(previous.token, { anchor: this._anchor, instanceId: state.identity.instanceId, nowSeconds })
            : undefined;
        if (held && !('reason' in held) && verified.iat < held.iat) {
            await failed('herp Cloud sent an older entitlement than the one held; it was refused.');
            return;
        }

        const changes: CloudStateChanges = {
            entitlement: { token, refreshedAt: new Date(this._now()).toISOString(), lastAttemptAt: context.attemptedAt },
            activeUsers: context.activeUsers ?? null,
            instanceUnknown: null,
        };
        if (verified.slug !== state.pairing.slug) {
            // Renamed in the console: the grant carries the current address.
            changes.pairing = { ...state.pairing, slug: verified.slug };
        }
        await this._store.update(changes);
        this._listener.granted?.();
    }

    private _regularDelay(): number {
        const { refreshIntervalMs, refreshJitterMs } = CLOUD_ENTITLEMENT_TIMING;
        return refreshIntervalMs + Math.round((this._random() * 2 - 1) * refreshJitterMs);
    }

    private _scheduleNext(delayMs: number): void {
        this._next?.cancel();
        this._next = this._scheduler.schedule(() => {
            this._next = undefined;
            void this.refresh('timer');
        }, delayMs);
    }
}

export default CloudEntitlementService;
