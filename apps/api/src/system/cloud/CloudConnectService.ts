import type { FastifyInstance } from 'fastify';
import type { CloudConnectIdentityState, CloudConnectTunnelReason, ICloudConnectEntitlement, ICloudConnectStatus, ICloudConnectTunnel } from 'herp-core';
import type { SystemLogVariant } from 'herp-types';
import type { ICloudClaimResponse } from 'herp-core/cloud';
import { getCloudConfig } from '../../serverconfig/index.js';
import { isUpdateCandidateBoot } from '../coreUpdate/coreBoot.js';
import CoreIdentityService from '../coreUpdate/CoreIdentityService.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import { resolveCloudAnchor } from './cloudAnchor.js';
import type { ICloudAnchor, ICloudAnchorResolution } from './cloudAnchor.js';
import CloudApiClient, { CloudApiError } from './CloudApiClient.js';
import CloudAuditLog from './CloudAuditLog.js';
import { CloudClock } from './cloudClock.js';
import CloudEntitlementService, { readCloudEntitlement } from './CloudEntitlementService.js';
import type { CloudRefreshTrigger, ICloudEntitlementReading } from './CloudEntitlementService.js';
import { CloudConnectError, cloudConnectErrorOf } from './cloudErrors.js';
import CloudIdentityService from './CloudIdentityService.js';
import { systemCloudScheduler } from './cloudScheduler.js';
import type { ICloudScheduler } from './cloudScheduler.js';
import CloudStateStore from './CloudStateStore.js';
import type { ICloudInstanceUnknownRecord, ICloudState } from './CloudStateStore.js';
import CloudEnvelopeHandler from './tunnel/CloudEnvelopeHandler.js';
import CloudTunnelService from './tunnel/CloudTunnelService.js';
import { resolveCloudPublicApp } from './tunnel/publicApps.js';
import AppService from '../apps/AppService.js';
import type { ICloudTunnelTiming } from './tunnel/CloudTunnelService.js';

/**
 * @file Cloud Connect's orchestrator: the one service the resolver and the boot talk to. It owns the
 * instance identity, the pairing (claim, disconnect, the local forget of a lost key), the entitlement
 * and the tunnel, and turns their state into the status the System card shows. Dormant until a
 * pairing code is claimed, so an unpaired core sends nothing anywhere.
 */

/**
 * The pairing is forgotten on the cloud's word alone only after `instance-unknown` (that code, never
 * a bare 404) came this many times over at least this long. One confused answer (cloud-api on the wrong
 * database during an incident) must never unpair an installation.
 */
export const CLOUD_INSTANCE_UNKNOWN_FORGET = {
    confirmations: 3,
    afterMs: 24 * 60 * 60 * 1000,
} as const;

/**
 * Why a stopped tunnel comes back with the next successful entitlement refresh: the grant shows the
 * cloud knows and accepts the instance again. `protocol-unsupported`, `identity` and `debug-logging`
 * wait for the operator, because a refresh changes nothing about them.
 */
const RESUMED_BY_A_GRANT: ReadonlyArray<CloudConnectTunnelReason> = ['token-invalid', 'instance-revoked', 'instance-unknown'];

/** The REST stack envelopes go into: `RestService.getInstance().server`, or a spec's app. */
export type CloudEnvelopeServer = Pick<FastifyInstance, 'inject'>;

export interface ICloudConnectServiceOptions {
    store?: CloudStateStore;
    identity?: CloudIdentityService;
    /** The anchor in use and the problems with it; resolved from `cloud.dataPath` when not given. */
    anchor?: ICloudAnchorResolution;
    /** The core version every token names; `CoreIdentityService.version` when not given. */
    version?: () => string | undefined;
    /** The local clock in milliseconds. */
    now?: () => number;
    scheduler?: ICloudScheduler;
    /** In [0, 1), for jitter. */
    random?: () => number;
    countActiveUsers?: () => Promise<number>;
    /** How long one call to cloud-api may take. */
    apiTimeoutMs?: number;
    /** Where lifecycle events go; the system log when not given. */
    log?: (message: string, variant: SystemLogVariant) => void;
    /** The tunnel's audit and lifecycle log; `CloudAuditLog.getInstance()` when not given. */
    audit?: CloudAuditLog;
    /** The tunnel's timers; specs pass short ones. */
    tunnelTiming?: Partial<ICloudTunnelTiming>;
    /** The `DEBUG` setting the tunnel checks before it dials; `process.env.DEBUG` when not given. */
    debugSetting?: () => string | undefined;
}

/**
 * Cloud Connect: this installation's link to herp Cloud. The one place the resolver
 * and the boot talk to; it owns the identity, the pairing, the entitlement and the tunnel.
 *
 * Constructed only while `cloud.enabled` is on. It stays dormant until a pairing code is claimed:
 * before that it reads the database and its files, and nothing else, so an unpaired core sends no
 * request anywhere. A paired core refreshes its entitlement hourly and keeps its tunnel to the relay
 * open, once `start` has given it the REST stack the envelopes go into.
 *
 * The tunnel follows the cloud's word: it stops when the cloud revokes the instance or no longer
 * knows it, and comes back with the next grant. It closes before a disconnect tells the cloud, and
 * opens again when that fails.
 *
 * One action at a time: a claim, a disconnect or a reconnect refuses to start while another is
 * under way, so the two can never interleave their writes.
 */
class CloudConnectService {
    private static instance: CloudConnectService;

    private readonly _store: CloudStateStore;
    private readonly _identity: CloudIdentityService;
    private readonly _anchorResolution: ICloudAnchorResolution;
    private readonly _version: () => string | undefined;
    private readonly _now: () => number;
    private readonly _clock: CloudClock;
    private readonly _log: (message: string, variant: SystemLogVariant) => void;
    private readonly _client?: CloudApiClient;
    private readonly _entitlements?: CloudEntitlementService;
    private readonly _startedAt: string;
    private readonly _options: ICloudConnectServiceOptions;
    private _tunnel?: CloudTunnelService;

    private _operation?: string;
    /** Set while a disconnect is under way: what the cloud says meanwhile is about the instance leaving. */
    private _disconnecting = false;
    /** The revocation is in the system log already; the hourly refreshes that hear it again stay quiet. */
    private _revocationLogged = false;

    public static getInstance(): CloudConnectService {
        if (!CloudConnectService.instance) {
            CloudConnectService.instance = new CloudConnectService();
        }
        return CloudConnectService.instance;
    }

    constructor(options: ICloudConnectServiceOptions = {}) {
        this._options = options;
        this._store = options.store ?? CloudStateStore.getInstance();
        this._store.init();
        this._identity = options.identity ?? CloudIdentityService.getInstance();
        this._anchorResolution = options.anchor ?? resolveCloudAnchor({ dataPath: getCloudConfig().dataPath });
        this._version = options.version ?? (() => CoreIdentityService.getInstance().version);
        this._now = options.now ?? Date.now;
        this._clock = new CloudClock(this._now);
        this._log = options.log ?? ((message, variant) => {
            SystemLogMessageService.getInstance().log({ message, variant, source: 'server', category: 'administration' });
        });
        this._startedAt = new Date(this._now()).toISOString();

        const anchor = this._anchorResolution.anchor;
        if (anchor) {
            const client = new CloudApiClient({
                anchor,
                clock: this._clock,
                identity: this._identity,
                version: this._version,
                ...(options.apiTimeoutMs !== undefined ? { timeoutMs: options.apiTimeoutMs } : {}),
            });
            this._client = client;
            this._entitlements = new CloudEntitlementService({
                store: this._store,
                anchor,
                fetch: (activeUsers) => client.fetchEntitlement(activeUsers),
                clock: this._clock,
                now: this._now,
                scheduler: options.scheduler ?? systemCloudScheduler,
                random: options.random ?? Math.random,
                ...(options.countActiveUsers ? { countActiveUsers: options.countActiveUsers } : {}),
                listener: {
                    granted: () => {
                        this._revocationLogged = false;
                        void this._resumeTunnel();
                    },
                    revoked: () => void this._noteRevoked(),
                    instanceUnknown: () => this.noteInstanceUnknown(),
                },
                warn: (message) => this._log(message, 'warning'),
            });
        }
    }

    /** The anchor in use, if any. */
    public get anchor(): ICloudAnchor | undefined {
        return this._anchorResolution.anchor;
    }

    /** The cloud clocks, which every token is minted on. */
    public get clock(): CloudClock {
        return this._clock;
    }

    /**
     * Takes up a pairing at boot, in the serving process after the REST stack listens: a paired core
     * that can take part refreshes its entitlement now and then hourly, and opens its tunnel. An
     * unpaired one does nothing, and neither does one whose key is missing or wrong: it could not
     * prove who it is. An update candidate never serves, so it never connects either.
     *
     * @param server The REST stack envelopes go into. Without it there is no tunnel, which is how the
     *   specs of everything else run.
     */
    public async start(server?: CloudEnvelopeServer): Promise<void> {
        if (isUpdateCandidateBoot()) {
            return;
        }
        if (server) {
            this._attach(server);
        }
        const state = await this._store.load();
        if (!state.pairing || !this._entitlements || !this._version()) {
            return;
        }
        if ((await this._identity.state()) !== 'ready') {
            return;
        }
        await this._entitlements.start('boot');
        await this._resumeTunnel();
    }

    /** Stops every timer and closes the tunnel; with the process. Resolves once the tunnel is closed. */
    public async stop(): Promise<void> {
        this._entitlements?.stop();
        await this._tunnel?.stop();
    }

    /** Everything the System card shows. `canManage` is the viewer's, which only the resolver knows. */
    public async getStatus(canManage: boolean): Promise<ICloudConnectStatus> {
        const state = await this._store.load();
        const identity = await this._identity.state();
        const entitlement = this._readEntitlement(state);
        return {
            available: this._available(identity),
            problems: this._problems(state, identity),
            canManage,
            identity,
            ...(state.identity ? { instanceId: state.identity.instanceId } : {}),
            ...(state.pairing ? { pairing: state.pairing } : {}),
            entitlement: entitlement.status,
            tunnel: { ...this._tunnelStatus(state, identity), enabled: !state.tunnelDisabled },
            ...(state.activeUsers !== undefined ? { activeUsers: state.activeUsers } : {}),
            clockOffsetMs: this._clock.offsets(),
        };
    }

    /** The entitlement as the status shows it. */
    public async getEntitlement(): Promise<ICloudConnectEntitlement> {
        return this._readEntitlement(await this._store.load()).status;
    }

    /**
     * Pairs this instance with the account that issued `code` (both already trimmed and checked by
     * the resolver). The key and the instance id are made here if there are none yet; after a lost
     * key a new key is made under the kept id. A failed claim changes nothing but that identity, so
     * the operator can simply try again, with the same code if the answer was lost on the way.
     */
    public async claim(code: string, label: string): Promise<void> {
        await this._exclusive('pair', async () => {
            const anchor = this._anchorResolution.anchor;
            if (!anchor || !this._client || !this._entitlements) {
                throw new CloudConnectError(503, 'unavailable', this._anchorResolution.problems[0] ?? 'This core has no herp Cloud anchor.');
            }
            if (!this._version()) {
                throw new CloudConnectError(503, 'unavailable', 'This core carries no readable version, which herp Cloud needs; it cannot be paired.');
            }
            const state = await this._store.load();
            if (state.pairing) {
                throw new CloudConnectError(409, 'already-paired', `This instance is already paired with ${state.pairing.accountName} as ${state.pairing.slug}; disconnect it first.`);
            }

            let pairing: ICloudClaimResponse;
            try {
                await this._identity.ensureForClaim();
                pairing = await this._client.claim(code, label);
            } catch (error) {
                throw cloudConnectErrorOf(error, 'pair');
            }
            await this._store.update({
                pairing: { ...pairing, label, pairedAt: new Date(this._now()).toISOString() },
                entitlement: null,
                activeUsers: null,
                instanceUnknown: null,
            });
            this._log(`Paired with herp Cloud: account ${pairing.accountName}, address ${pairing.slug}.`, 'success');
            // The first grant comes right away. A failure there is the entitlement's to show, and the
            // hourly refresh tries again; it does not undo the pairing, nor keep the tunnel closed.
            await this._entitlements.start('claim');
            await this._resumeTunnel();
        });
    }

    /**
     * Disconnects the instance ("Cloud trennen"): tells herp Cloud, then forgets the pairing and the
     * entitlement. The instance id, the key and the markers stay, so a later pairing keeps the id and,
     * within the same account, the address.
     *
     * When the key is missing the cloud cannot be told: the pairing is forgotten here only, and the
     * operator disconnects the instance in herp Cloud. A cloud that already
     * does not know the instance, or has revoked it, has nothing left to undo. Any other failure
     * keeps the pairing as it was, and the operator may try again or switch Cloud Connect off.
     *
     * The tunnel closes before herp Cloud is told: the cloud closes it with a `never` notice before
     * it answers, and that notice must not read as the cloud forgetting the instance.
     * When herp Cloud cannot be told, the tunnel opens again.
     */
    public async disconnect(): Promise<void> {
        await this._exclusive('disconnect', async () => {
            const state = await this._store.load();
            if (!state.pairing) {
                throw new CloudConnectError(409, 'not-paired', 'This instance is not paired.');
            }
            const identity = await this._identity.state();
            if (identity === 'key-missing') {
                await this._forget();
                this._log(`The herp Cloud pairing (${state.pairing.slug}) was forgotten on this server only, because the instance key is missing. Disconnect the instance in herp Cloud if that has not happened yet; a new pairing code then pairs it again.`, 'warning');
                return;
            }
            if (identity === 'key-mismatch') {
                throw new CloudConnectError(409, 'identity', `The key file ${this._identity.keyPath} holds another key than this instance's, so herp Cloud cannot be told. Restore the right key, or move the file aside to forget the pairing on this server only.`);
            }
            if (!this._client) {
                throw new CloudConnectError(503, 'unavailable', this._anchorResolution.problems[0] ?? 'This core has no herp Cloud anchor.');
            }

            this._disconnecting = true;
            try {
                this._entitlements?.stop();
                await this._tunnel?.beginDisconnect();
                await this._entitlements?.settled();
                try {
                    await this._client.disconnect();
                } catch (error) {
                    const gone = error instanceof CloudApiError && (error.code === 'instance-unknown' || error.code === 'instance-revoked');
                    if (!gone) {
                        // Nothing changed in the cloud: the pairing stays, and so do its refreshes and its tunnel.
                        await this._entitlements?.start();
                        this._tunnel?.cancelDisconnect();
                        throw cloudConnectErrorOf(error, 'disconnect');
                    }
                }
                await this._forget();
                this._log(`Disconnected from herp Cloud (${state.pairing.slug}).`, 'info');
            } finally {
                this._disconnecting = false;
            }
        });
    }

    /**
     * The operator asks to reconnect now: the entitlement is fetched again at once, which also tells
     * whether the cloud knows the instance again, and the tunnel dials anew, unless that fetch just
     * said the cloud revoked the instance or no longer knows it.
     */
    public async reconnect(): Promise<void> {
        await this._exclusive('reconnect', async () => {
            const state = await this._store.load();
            if (!state.pairing) {
                throw new CloudConnectError(409, 'not-paired', 'This instance is not paired.');
            }
            const identity = await this._identity.state();
            if (identity !== 'ready') {
                throw new CloudConnectError(409, 'identity', 'The instance key is missing or wrong, so this instance cannot reach herp Cloud.');
            }
            if (!this._entitlements || !this._version()) {
                throw new CloudConnectError(503, 'unavailable', this._anchorResolution.problems[0] ?? 'This core cannot take part in herp Cloud.');
            }
            if (!this._entitlements.running) {
                await this._entitlements.start('reconnect');
            } else {
                await this._entitlements.refresh('reconnect');
            }
            // A tunnel that is up, or that the grant just brought back, is left alone; any other
            // dials now, the backoff's waits starting small again.
            const refreshed = await this._store.load();
            const tunnel = this._tunnel;
            if (tunnel && tunnel.state !== 'online' && tunnel.state !== 'connecting' && refreshed.pairing && !refreshed.tunnelDisabled && !refreshed.instanceUnknown && !refreshed.entitlement?.revoked) {
                await tunnel.restart();
            }
        });
    }

    /**
     * The operator's switch: off closes the tunnel and keeps it shut, across refreshes and boots, while
     * the pairing and the entitlement go on; on opens it again if the instance may connect. The switch
     * outlives a forgotten pairing, so a new pairing starts the way the operator left it.
     */
    public async setTunnelEnabled(enabled: boolean): Promise<void> {
        await this._exclusive('tunnel', async () => {
            await this._store.update({ tunnelDisabled: enabled ? null : true });
            if (enabled) {
                await this._resumeTunnel();
            } else {
                await this._tunnel?.stop();
            }
        });
    }

    /** Asks for the entitlement again, for the tunnel (`connect`, `push`); spaced as the entitlement service decides. */
    public refreshEntitlement(trigger: CloudRefreshTrigger): Promise<void> {
        return this._entitlements?.refresh(trigger) ?? Promise.resolve();
    }

    /**
     * herp Cloud answered `instance-unknown` (cloud-api now, the relay's `never` notice with the
     * tunnel): it no longer knows the instance. One confused answer must not unpair an installation,
     * so the pairing is kept and the tunnel stays down; the status says so. The pairing is forgotten when the operator disconnects, or when
     * the cloud has said so `CLOUD_INSTANCE_UNKNOWN_FORGET.confirmations` times over at least a day.
     * A successful refresh in between ends it. Ignored while the operator disconnects, since the
     * cloud then says exactly this.
     */
    public async noteInstanceUnknown(): Promise<void> {
        if (this._disconnecting) {
            return;
        }
        const state = await this._store.load();
        if (!state.pairing) {
            return;
        }
        await this._tunnel?.halt('instance-unknown', 'herp Cloud no longer knows this instance.');
        const now = new Date(this._now()).toISOString();
        const record: ICloudInstanceUnknownRecord = state.instanceUnknown
            ? { since: state.instanceUnknown.since, lastAt: now, count: state.instanceUnknown.count + 1 }
            : { since: now, lastAt: now, count: 1 };
        const lasting = this._now() - Date.parse(record.since) >= CLOUD_INSTANCE_UNKNOWN_FORGET.afterMs;
        if (record.count >= CLOUD_INSTANCE_UNKNOWN_FORGET.confirmations && lasting) {
            await this._forget();
            this._log(`herp Cloud has not known this instance since ${record.since}; the pairing (${state.pairing.slug}) was forgotten on this server. A new pairing code pairs it again.`, 'warning');
            return;
        }
        await this._store.update({ instanceUnknown: record });
        if (record.count === 1) {
            this._log(`herp Cloud no longer knows this instance (${state.pairing.slug}). The connection stays down and the pairing is kept; disconnect to forget it, or pair again once herp Cloud knows the instance.`, 'warning');
        }
    }

    /** Runs one action at a time, refusing a second one while the first is under way. */
    private async _exclusive(name: string, action: () => Promise<void>): Promise<void> {
        if (this._operation) {
            throw new CloudConnectError(409, 'busy', `Another Cloud Connect action (${this._operation}) is under way; try again in a moment.`);
        }
        this._operation = name;
        try {
            await action();
        } finally {
            this._operation = undefined;
        }
    }

    /** Forgets the pairing here: refreshes stop, the tunnel closes, the clocks start over. The identity stays. */
    private async _forget(): Promise<void> {
        this._entitlements?.stop();
        await this._tunnel?.stop();
        await this._store.clearPairing();
        this._clock.reset();
    }

    /** herp Cloud revoked the instance: the tunnel stays closed until a grant comes again. */
    private async _noteRevoked(): Promise<void> {
        if (!this._revocationLogged) {
            this._revocationLogged = true;
            this._log('herp Cloud revoked this instance: cloud functions and the connection stay off until herp Cloud reinstates it.', 'warning');
        }
        await this._tunnel?.halt('instance-revoked', 'herp Cloud revoked this instance.');
    }

    /** Builds the tunnel and its envelope handler around the REST stack, once. */
    private _attach(server: CloudEnvelopeServer): void {
        const anchor = this._anchorResolution.anchor;
        if (this._tunnel || !anchor) {
            return;
        }
        const options = this._options;
        const audit = options.audit ?? CloudAuditLog.getInstance();
        const scheduler = options.scheduler ?? systemCloudScheduler;
        const envelopes = new CloudEnvelopeHandler({
            server,
            audit,
            scheduler,
            now: this._now,
            entitlementState: async () => (await this.getEntitlement()).state,
            // Read per envelope: an app installed or a prefix changed after the tunnel came up counts at once.
            publicApp: async (prefix) => resolveCloudPublicApp(AppService.getInstance().allApps, prefix, (await this.getEntitlement()).features),
        });
        this._tunnel = new CloudTunnelService({
            anchor,
            clock: this._clock,
            identity: this._identity,
            version: this._version,
            envelopes,
            scheduler,
            now: this._now,
            random: options.random ?? Math.random,
            ...(options.tunnelTiming ? { timing: options.tunnelTiming } : {}),
            ...(options.debugSetting ? { debugSetting: options.debugSetting } : {}),
            log: (message, variant) => audit.lifecycle(message, variant),
            listener: {
                connected: () => void this.refreshEntitlement('connect'),
                entitlementChanged: () => void this.refreshEntitlement('push'),
                instanceUnknown: () => void this.noteInstanceUnknown(),
            },
        });
    }

    /**
     * Opens the tunnel when it should be open and is not: paired, switched on by the operator, with a
     * usable identity, and neither revoked nor unknown to the cloud as far as the last refresh knows. A tunnel the relay stopped
     * comes back here only for the reasons a grant settles (`RESUMED_BY_A_GRANT`).
     */
    private async _resumeTunnel(): Promise<void> {
        const tunnel = this._tunnel;
        if (!tunnel || tunnel.running || this._disconnecting) {
            return;
        }
        if (tunnel.state === 'stopped' && !RESUMED_BY_A_GRANT.includes(tunnel.reason)) {
            return;
        }
        const state = await this._store.load();
        if (!state.pairing || state.tunnelDisabled || state.instanceUnknown || state.entitlement?.revoked || !this._version()) {
            return;
        }
        if ((await this._identity.state()) !== 'ready' || this._disconnecting) {
            return;
        }
        tunnel.start();
    }

    private _readEntitlement(state: ICloudState): ICloudEntitlementReading {
        return readCloudEntitlement(state, { anchor: this._anchorResolution.anchor, clock: this._clock, now: this._now() });
    }

    /** Whether the core can take part: an anchor, a version, and no foreign key in the key's place. */
    private _available(identity: CloudConnectIdentityState): boolean {
        return !!this._anchorResolution.anchor && !!this._version() && identity !== 'key-mismatch';
    }

    private _problems(state: ICloudState, identity: CloudConnectIdentityState): Array<string> {
        const tunnelProblems = state.pairing ? this._tunnel?.problems() ?? [] : [];
        const problems = [...this._anchorResolution.problems];
        if (!this._version()) {
            problems.push('This core carries no readable version, which herp Cloud needs; it cannot take part.');
        }
        if (identity === 'key-mismatch') {
            problems.push(`The key file ${this._identity.keyPath} holds another key than this instance's. Restore the right key, or move the file aside.`);
        } else if (identity === 'key-missing' && state.pairing) {
            problems.push(`The instance key ${this._identity.keyPath} is missing, so this instance cannot reach herp Cloud. Disconnect the instance in herp Cloud, disconnect here to forget the pairing, then pair again with a new code.`);
        }
        if (state.pairing && state.instanceUnknown) {
            problems.push(`herp Cloud has not known this instance since ${state.instanceUnknown.since}. The pairing is kept; disconnect to forget it.`);
        }
        problems.push(...this._clock.problems(), ...tunnelProblems);
        return problems;
    }

    /**
     * The tunnel as the card shows it: the tunnel's own status while it has one, otherwise why there
     * is none. None is opened before a pairing, without a usable key, while the operator switched it
     * off, nor while the cloud refuses the instance.
     */
    private _tunnelStatus(state: ICloudState, identity: CloudConnectIdentityState): Omit<ICloudConnectTunnel, 'enabled'> {
        const stopped = (reason: ICloudConnectTunnel['reason'], message: string): Omit<ICloudConnectTunnel, 'enabled'> => ({ state: 'stopped', since: this._startedAt, reason, message, inFlight: 0 });
        if (state.pairing && identity !== 'ready') {
            return stopped('identity', 'The instance key is missing or wrong.');
        }
        if (this._tunnel && this._tunnel.state !== 'idle') {
            return this._tunnel.status();
        }
        if (state.pairing && state.tunnelDisabled) {
            return stopped('disabled', 'The tunnel is switched off: nothing of this instance is reachable from outside.');
        }
        if (state.pairing && state.instanceUnknown) {
            return stopped('instance-unknown', 'herp Cloud no longer knows this instance.');
        }
        if (state.pairing && state.entitlement?.revoked) {
            return stopped('instance-revoked', 'herp Cloud revoked this instance.');
        }
        return { state: this._disconnecting ? 'disconnecting' : 'idle', since: this._startedAt, inFlight: 0 };
    }
}

export default CloudConnectService;
