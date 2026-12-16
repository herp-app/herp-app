import type * as Https from 'node:https';
import { io } from 'socket.io-client';
import WebSocket from 'ws';
import type { ManagerOptions, Socket, SocketOptions } from 'socket.io-client';
import type { CloudConnectTunnelReason, CloudConnectTunnelState, ICloudConnectTunnel } from 'herp-core';
import type { SystemLogVariant } from 'herp-types';
import {
    CLOUD_PROTOCOL_VERSION,
    CLOUD_RELAY_ROUTES,
    CLOUD_SOCKET_EVENTS,
    CLOUD_TRANSFER_CHUNK_BYTES,
    CLOUD_TUNNEL_LIMITS,
    CLOUD_TUNNEL_TIMING,
    cloudTransferPath,
    isCloudTransferId,
} from 'herp-core/cloud';
import type {
    CloudSocketNoticeCode,
    CloudTransferOpenAnswer,
    ICloudHeartbeat,
    ICloudInstanceEvents,
    ICloudRelayEvents,
    ICloudRequest,
    ICloudResponse,
    ICloudSocketAuth,
    ICloudSocketNotice,
} from 'herp-core/cloud';
import type { ICloudAnchor } from '../cloudAnchor.js';
import type { ICloudApiIdentity } from '../CloudApiClient.js';
import type { CloudClock } from '../cloudClock.js';
import { CloudIdentityError } from '../CloudIdentityService.js';
import { systemCloudScheduler } from '../cloudScheduler.js';
import type { ICloudScheduler, ICloudTimer } from '../cloudScheduler.js';
import { cloudTlsOptions, createCloudHttpsAgent } from '../cloudTls.js';
import { mintInstanceToken, nextHandshakeIat } from '../cloudTokens.js';
import type { ICloudInstanceSigner } from '../cloudTokens.js';
import { tunnelDebugNamespaces } from './debugLogging.js';
import { CLOUD_RECONNECT_POLICY, CloudReconnectPolicy } from './reconnectPolicy.js';
import type { ICloudHandshakeRecord, ICloudReconnectAdvice } from './reconnectPolicy.js';
import { CLOUD_TUNNEL_REQUEST_RATE, CloudRequestRate } from './requestRate.js';
import type { ICloudRequestRateLimit } from './requestRate.js';
import { cloudTunnelSocketParser } from './socketParser.js';

/**
 * @file The tunnel: the core's one outbound socket.io connection to herp Cloud's relay. It dials out
 * (nothing listens on the installation's side), hands each incoming envelope to the envelope handler
 * and acks its answer, hands each transfer over with a way to dial its own socket to the relay, keeps the connection alive with heartbeats, follows the relay's notices
 * (wait, stop, move to a new relay before the old one goes) and dials again with backoff after a
 * loss. Its neighbours: reconnectPolicy (when to dial again), requestRate (cut off a flooding relay),
 * socketParser (one binary attachment per packet) and debugLogging (no dial while socket logging
 * would print secrets).
 */

/** The tunnel's timers; specs pass short ones. */
export interface ICloudTunnelTiming {
    /** From one heartbeat's answer to the next heartbeat. */
    heartbeatIntervalMs: number;
    /** A heartbeat unanswered this long counts as a dead tunnel (a silent loss). */
    heartbeatTimeoutMs: number;
    /** A handshake not connected within this long counts as failed. */
    connectTimeoutMs: number;
    /** How long a closing socket may take before it is cut. */
    closeTimeoutMs: number;
    /** How long a socket the relay drains may keep answering once its successor is online. */
    retireAfterMs: number;
}

export const CLOUD_TUNNEL_SERVICE_TIMING: ICloudTunnelTiming = {
    heartbeatIntervalMs: CLOUD_TUNNEL_TIMING.heartbeatIntervalMs,
    heartbeatTimeoutMs: CLOUD_TUNNEL_TIMING.heartbeatTimeoutMs,
    connectTimeoutMs: 10_000,
    closeTimeoutMs: 1_000,
    retireAfterMs: 60_000,
};

/**
 * Requests one socket may owe answers to before the relay counts as broken. The relay sends the next
 * envelope only after an ack has freed one of its `maxInFlight` places, so a well-behaved relay never
 * comes near this; twice the limit leaves room for the relay's own timeout racing the core's.
 */
export const CLOUD_TUNNEL_MAX_UNANSWERED = 2 * CLOUD_TUNNEL_LIMITS.maxInFlight;

/** A `retryAfterSeconds` above this is taken as this: a relay must not park a core for longer. */
const MAX_RETRY_AFTER_SECONDS = 600;
/** A relay's message is English for the log and the status; a longer one is cut. */
const MAX_NOTICE_MESSAGE_LENGTH = 300;
/** `replaced` this often within the window points to a second installation with this identity. */
const REPLACED_THRESHOLD = 3;
const REPLACED_WINDOW_MS = 10 * 60_000;
/** ws's `readyState` once its socket has closed. */
const WEB_SOCKET_CLOSED = 3;

const NOTICE_CODES: ReadonlyArray<CloudSocketNoticeCode> = [
    'token-invalid', 'token-expired', 'instance-revoked', 'instance-unknown', 'protocol-unsupported', 'rate-limited', 'replaced', 'relay-shutdown',
];

type RelaySocket = Socket<ICloudRelayEvents, ICloudInstanceEvents>;

/**
 * socket.io-client's options plus what engine.io-client passes on to ws under Node, where its
 * typings (written for the browser too) leave them out or narrow them: an agent object,
 * `perMessageDeflate: false`, and `maxPayload`.
 */
export type RelaySocketOptions = Omit<Partial<ManagerOptions & SocketOptions>, 'agent' | 'perMessageDeflate'> & {
    agent?: Https.Agent;
    perMessageDeflate: false;
    maxPayload: number;
};

/** The part of ws's WebSocket the tunnel needs to see a socket through to its close. */
interface IClosableWebSocket {
    readonly readyState: number;
    once(event: 'close', listener: () => void): unknown;
    terminate(): void;
}

/** What answers the envelopes: `CloudEnvelopeHandler`. */
export interface ICloudTunnelEnvelopes {
    handle(raw: unknown, ack: (response: ICloudResponse) => void): Promise<void>;
    /**
     * Handles one transfer; `dial` opens its socket to the relay. With it, the handshake announces
     * the capability `transfer`; without it, the relay sends no transfers.
     */
    handleTransfer?(raw: unknown, ack: (answer: CloudTransferOpenAnswer) => void, dial: (id: string) => Promise<WebSocket>): Promise<void>;
    /** Envelopes whose route has not finished; the heartbeat and the status report it. */
    readonly inFlight: number;
}

/** What the orchestrator hears from the tunnel. */
export interface ICloudTunnelListener {
    /** The tunnel came online; the entitlement is fetched on every connect (spaced by its service). */
    connected?(): void;
    /** The relay announced `entitlement-changed`. */
    entitlementChanged?(): void;
    /** The relay said `instance-unknown`, `never`: the cloud no longer knows the instance (`CloudConnectService.noteInstanceUnknown`). */
    instanceUnknown?(): void;
}

export interface ICloudTunnelServiceOptions {
    anchor: Pick<ICloudAnchor, 'relayUrl'>;
    /** The cloud clocks; handshake tokens are minted on the relay's. */
    clock: CloudClock;
    identity: ICloudApiIdentity;
    /** The core version every token names. */
    version: () => string | undefined;
    envelopes: ICloudTunnelEnvelopes;
    listener?: ICloudTunnelListener;
    scheduler?: ICloudScheduler;
    /** The local clock in milliseconds. */
    now?: () => number;
    /** In [0, 1), for the jitter. */
    random?: () => number;
    timing?: Partial<ICloudTunnelTiming>;
    /** The most `request` events one socket may bring per window; `CLOUD_TUNNEL_REQUEST_RATE` unless given. */
    requestRate?: ICloudRequestRateLimit;
    /** The `DEBUG` setting the debug package reads; `process.env.DEBUG` when not given. */
    debugSetting?: () => string | undefined;
    /** Where lifecycle events go: `CloudAuditLog.lifecycle`. */
    log?: (message: string, variant: SystemLogVariant) => void;
}

/** What the tunnel is meant to do. `running` covers connecting, online and backoff. */
type TunnelMode = 'idle' | 'running' | 'stopped' | 'disconnecting';

interface ITunnelCredentials {
    signer: ICloudInstanceSigner;
    fingerprint: Awaited<ReturnType<ICloudApiIdentity['fingerprint']>>;
    version: string;
}

/** Why no handshake could be prepared; `lasting` when retrying cannot help (no key, no version). */
interface ICredentialsFailure {
    failure: string;
    lasting: boolean;
}

/** One socket to the relay, from its handshake to its close. */
interface ITunnelSocket {
    socket: RelaySocket;
    handshake: ICloudHandshakeRecord;
    /** The `iat` of the token its handshake carried. */
    iat?: number;
    connectedAt?: number;
    /** Requests the relay sent on it that the core has not answered yet. */
    unanswered: number;
    /** The rate of the requests the relay sends on it. */
    rate: CloudRequestRate;
    /** The relay is draining it: it answers until its successor is online (make before break). */
    retiring: boolean;
    /** Closed by the core, or gone; none of its events count any more. */
    closed: boolean;
    timers: { attempt?: ICloudTimer; heartbeat?: ICloudTimer; heartbeatTimeout?: ICloudTimer; retire?: ICloudTimer };
    /** Resolves once its WebSocket has closed. */
    whenClosed?: Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isClosableWebSocket(value: unknown): value is IClosableWebSocket {
    return isRecord(value) && typeof value.readyState === 'number' && typeof value.once === 'function' && typeof value.terminate === 'function';
}

/** The WebSocket under a socket, taken before the close, since engine.io-client lets go of it then. */
function closableWebSocketOf(socket: RelaySocket): IClosableWebSocket | undefined {
    const transport: unknown = socket.io.engine?.transport;
    const webSocket: unknown = isRecord(transport) ? transport.ws : undefined;
    return isClosableWebSocket(webSocket) ? webSocket : undefined;
}

/**
 * A relay notice as far as the core understands it. A code it does not know is no notice: the
 * socket's close that follows is then an ordinary loss, which keeps a newer relay's additions
 * harmless. A `reconnect` it does not know means `backoff` (herp-core socket.ts).
 */
function readNotice(raw: unknown): ICloudSocketNotice | undefined {
    if (!isRecord(raw)) {
        return undefined;
    }
    const code = NOTICE_CODES.find((known) => known === raw.code);
    if (code === undefined) {
        return undefined;
    }
    const retryAfter = raw.retryAfterSeconds;
    const retryAfterSeconds = typeof retryAfter === 'number' && Number.isFinite(retryAfter) && retryAfter >= 0 ? Math.min(retryAfter, MAX_RETRY_AFTER_SECONDS) : undefined;
    return {
        code,
        message: typeof raw.message === 'string' && raw.message !== '' ? raw.message.slice(0, MAX_NOTICE_MESSAGE_LENGTH) : `The relay said ${code}.`,
        reconnect: raw.reconnect === 'never' ? 'never' : 'backoff',
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
        ...(typeof raw.serverTime === 'string' ? { serverTime: raw.serverTime } : {}),
    };
}

function seconds(ms: number): string {
    if (ms % 1000 !== 0) {
        return `${ms} ms`;
    }
    return ms === 1000 ? '1 second' : `${ms / 1000} seconds`;
}

/**
 * The options of one socket to the relay. Every attempt is a socket of its own with a token of its
 * own, so socket.io-client neither reconnects nor shares a connection; the backoff is the tunnel's.
 * Frames are capped at `maxFrameBytes`, per-message deflate is off (a frame cannot inflate past its
 * cap), a packet may carry one binary attachment at most (`cloudTunnelSocketParser`, so frames
 * cannot pile up behind a packet that announces more), and over TLS the relay's certificate is
 * checked against Node's bundled CAs on the given agent, whatever the process's TLS settings say.
 */
export function relaySocketOptions(relayUrl: string, auth: (callback: (data: ICloudSocketAuth) => void) => void, settings: { connectTimeoutMs: number; agent?: Https.Agent }): RelaySocketOptions {
    const secure = /^(wss|https):/i.test(relayUrl);
    return {
        path: CLOUD_RELAY_ROUTES.socketPath,
        transports: ['websocket'],
        reconnection: false,
        forceNew: true,
        multiplex: false,
        timeout: settings.connectTimeoutMs,
        // Cloud Connect never keeps the process alive on its own.
        autoUnref: true,
        auth,
        perMessageDeflate: false,
        maxPayload: CLOUD_TUNNEL_LIMITS.maxFrameBytes,
        parser: cloudTunnelSocketParser,
        ...(secure ? { ...cloudTlsOptions(), agent: settings.agent ?? createCloudHttpsAgent() } : {}),
    };
}

/**
 * The tunnel: one outbound socket.io connection to herp Cloud's relay, over which
 * the relay hands the core its envelopes and the core answers them. Nothing listens on the
 * installation's side; the core dials out, and keeps dialing.
 *
 * - **Handshake.** websocket only, namespace `/relay`, `auth: { token, protocol }` from a callback,
 *   so every handshake carries a freshly minted token (the relay accepts each `jti` once) with an
 *   `iat` never below the last one that connected (`nextHandshakeIat`). TLS is checked against Node's
 *   bundled CAs on a dedicated agent (`cloudTls.ts`); frames are capped at `maxFrameBytes`;
 *   per-message deflate is off, so a frame cannot inflate past its cap; and a packet carries one
 *   binary attachment at most (`socketParser.ts`).
 * - **Envelopes.** Each `request` goes to `CloudEnvelopeHandler`, which acks it once. A relay that
 *   sends far more at once than the protocol allows (`CLOUD_TUNNEL_MAX_UNANSWERED`), or far more in
 *   a second than a core serves (`CLOUD_TUNNEL_REQUEST_RATE`), is cut off.
 * - **Liveness.** A heartbeat every `heartbeatIntervalMs` carries the load; its ack carries the
 *   relay's clock, which corrects the minting clock within `CLOUD_MAX_CLOCK_OFFSET_MS`. An unanswered
 *   heartbeat is a silent loss: the socket is closed and dialed anew.
 * - **Notices.** The relay says why it refuses or closes, and what comes next. `backoff` waits at
 *   least as long as it asks; `never` stops the tunnel (`stopped`) until the orchestrator or the
 *   operator starts it again; `relay-shutdown` on a live socket opens a successor while the old
 *   socket keeps answering (make before break). A notice on a socket that is no longer the current
 *   one only closes that socket.
 * - **Backoff.** `CloudReconnectPolicy`: jittered, growing to 30 s, at most eight handshakes a
 *   minute; a draining relay's refusals do not count.
 *
 * It refuses to dial while `DEBUG` would log the socket libraries' packets (`debug-logging`), and
 * while the instance key is missing or wrong (`identity`).
 */
class CloudTunnelService {
    private readonly _relayUrl: string;
    private readonly _clock: CloudClock;
    private readonly _identity: ICloudApiIdentity;
    private readonly _version: () => string | undefined;
    private readonly _envelopes: ICloudTunnelEnvelopes;
    private readonly _listener: ICloudTunnelListener;
    private readonly _scheduler: ICloudScheduler;
    private readonly _now: () => number;
    private readonly _timing: ICloudTunnelTiming;
    private readonly _requestRate: ICloudRequestRateLimit;
    private readonly _debugSetting: () => string | undefined;
    private readonly _log: (message: string, variant: SystemLogVariant) => void;
    private readonly _policy: CloudReconnectPolicy;
    private _agent?: Https.Agent;

    private _mode: TunnelMode = 'idle';
    private _state: CloudConnectTunnelState = 'idle';
    private _since: number;
    private _reason?: CloudConnectTunnelReason;
    private _message?: string;
    private _reconnectAt?: number;
    private _reconnectTimer?: ICloudTimer;
    /** Raised whenever the tunnel is stopped or restarted, so an attempt still being prepared lets go. */
    private _generation = 0;
    /** Credentials are being read for the next handshake. */
    private _opening = false;
    /** The socket being dialed, or the one online. */
    private _current?: ITunnelSocket;
    /** The socket the relay drains while its successor connects. */
    private _retiring?: ITunnelSocket;
    private _lastHandshakeIat?: number;
    /** The next connect is worth a line in the system log: the first after a start, or after a logged loss. */
    private _announce = true;
    private _replacedAt: Array<number> = [];
    private _beforeDisconnect?: { mode: TunnelMode; reason?: CloudConnectTunnelReason; message?: string };

    constructor(options: ICloudTunnelServiceOptions) {
        this._relayUrl = options.anchor.relayUrl;
        this._clock = options.clock;
        this._identity = options.identity;
        this._version = options.version;
        this._envelopes = options.envelopes;
        this._listener = options.listener ?? {};
        this._scheduler = options.scheduler ?? systemCloudScheduler;
        this._now = options.now ?? Date.now;
        this._timing = { ...CLOUD_TUNNEL_SERVICE_TIMING, ...options.timing };
        this._requestRate = options.requestRate ?? CLOUD_TUNNEL_REQUEST_RATE;
        this._debugSetting = options.debugSetting ?? (() => process.env.DEBUG);
        this._log = options.log ?? (() => undefined);
        this._policy = new CloudReconnectPolicy({ now: this._now, random: options.random ?? Math.random });
        this._since = this._now();
    }

    public get state(): CloudConnectTunnelState {
        return this._state;
    }

    /** Why the tunnel is not online, while it is not. */
    public get reason(): CloudConnectTunnelReason | undefined {
        return this._reason;
    }

    /** Whether the tunnel is meant to be up: connecting, online or waiting to dial again. */
    public get running(): boolean {
        return this._mode === 'running';
    }

    /** The tunnel's own state; the operator's switch (`enabled`) is added by CloudConnectService. */
    public status(): Omit<ICloudConnectTunnel, 'enabled'> {
        return {
            state: this._state,
            since: new Date(this._since).toISOString(),
            ...(this._state === 'backoff' && this._reconnectAt !== undefined ? { reconnectAt: new Date(this._reconnectAt).toISOString() } : {}),
            ...(this._reason !== undefined ? { reason: this._reason } : {}),
            ...(this._message !== undefined ? { message: this._message } : {}),
            inFlight: this._envelopes.inFlight,
        };
    }

    /** Sentences for the status: what the operator should look into. */
    public problems(): Array<string> {
        const recent = this._recentReplacements();
        if (recent < REPLACED_THRESHOLD) {
            return [];
        }
        return [`herp Cloud's relay handed this instance's connection to another one ${recent} times within ten minutes. Another server may be running a copy of this installation with its instance key; stop the copy, or disconnect and pair again.`];
    }

    /** Starts dialing, unless the tunnel already runs. Clears a stop. */
    public start(): void {
        if (this._mode === 'running' || this._mode === 'disconnecting') {
            return;
        }
        this._mode = 'running';
        this._announce = true;
        this._reason = undefined;
        this._message = undefined;
        this._schedule(this._policy.startDelay());
    }

    /**
     * The operator asks for a connection now: the sockets close, the waits start small again, and
     * the tunnel dials at once, as far as the handshake cap allows.
     */
    public async restart(): Promise<void> {
        if (this._mode === 'disconnecting') {
            return;
        }
        const generation = ++this._generation;
        const closing = this._closeAll();
        this._mode = 'idle';
        this._enter('idle');
        this._policy.reset();
        await closing;
        if (generation === this._generation && this._mode === 'idle') {
            this.start();
        }
    }

    /**
     * Stops the tunnel for a reason the orchestrator learned elsewhere: the entitlement refresh said
     * the instance is revoked or unknown. It stays `stopped` until started again.
     */
    public async halt(reason: CloudConnectTunnelReason, message: string): Promise<void> {
        if (this._mode === 'disconnecting') {
            return;
        }
        await this._halt(reason, message);
    }

    /**
     * The operator disconnects the instance: the sockets close before herp Cloud is told, so the
     * relay's `closing` that follows the cloud-side disconnect cannot reach the core, and any other
     * notice meanwhile is ignored. Resolves once the sockets are closed.
     */
    public async beginDisconnect(): Promise<void> {
        if (this._mode !== 'disconnecting') {
            this._beforeDisconnect = { mode: this._mode, reason: this._reason, message: this._message };
        }
        this._generation++;
        this._mode = 'disconnecting';
        const closing = this._closeAll();
        this._enter('disconnecting');
        await closing;
    }

    /** herp Cloud could not be told: the tunnel goes back to what it did before the disconnect. */
    public cancelDisconnect(): void {
        const before = this._beforeDisconnect;
        this._beforeDisconnect = undefined;
        if (this._mode !== 'disconnecting') {
            return;
        }
        if (before?.mode === 'stopped') {
            this._mode = 'stopped';
            this._enter('stopped', before.reason, before.message);
            return;
        }
        this._mode = 'idle';
        this._enter('idle');
        if (before?.mode === 'running') {
            this.start();
        }
    }

    /** Stops everything: timers and sockets. Resolves once the sockets are closed; with the process or a forgotten pairing. */
    public async stop(): Promise<void> {
        this._generation++;
        this._mode = 'idle';
        this._beforeDisconnect = undefined;
        const closing = this._closeAll();
        this._enter('idle');
        // A remembered `iat` matters only while the relay may still hold this instance's slot.
        this._lastHandshakeIat = undefined;
        await closing;
    }

    /** Dials after `delayMs`, in `backoff` meanwhile; `reason` and `message` say why. */
    private _schedule(delayMs: number, reason?: CloudConnectTunnelReason, message?: string): void {
        this._reconnectTimer?.cancel();
        this._reconnectTimer = undefined;
        this._reconnectAt = undefined;
        if (delayMs > 0) {
            this._reconnectAt = this._now() + delayMs;
            this._reconnectTimer = this._scheduler.schedule(() => {
                this._reconnectTimer = undefined;
                this._reconnectAt = undefined;
                this._open();
            }, delayMs);
            this._settle(reason, message);
            return;
        }
        if (reason !== undefined) {
            this._reason = reason;
            this._message = message;
        }
        this._open();
    }

    /** Reads the credentials and opens the next socket. */
    private _open(): void {
        if (this._mode !== 'running' || this._opening || this._current) {
            return;
        }
        const exposed = tunnelDebugNamespaces(this._debugSetting());
        if (exposed.length > 0) {
            const message = `DEBUG switches on ${exposed.join(', ')}, which would write the tunnel's packets, Bearer secrets included, to the log. Take these namespaces out of DEBUG, restart, and reconnect.`;
            this._log(`Cloud Connect does not dial herp Cloud: ${message}`, 'error');
            void this._halt('debug-logging', message);
            return;
        }
        const generation = this._generation;
        this._opening = true;
        this._settle();
        void this._credentials().then((credentials) => {
            // A stop or restart meanwhile has let go of this attempt, and cleared `_opening` for the next.
            if (generation !== this._generation || this._mode !== 'running') {
                return;
            }
            this._opening = false;
            if ('failure' in credentials) {
                this._credentialsFailed(credentials);
                return;
            }
            this._connect(credentials);
        });
    }

    private async _credentials(): Promise<ITunnelCredentials | ICredentialsFailure> {
        const version = this._version();
        if (!version) {
            return { failure: 'This core carries no readable version, which every token to herp Cloud must name.', lasting: true };
        }
        try {
            return { signer: await this._identity.signer(), fingerprint: await this._identity.fingerprint(), version };
        } catch (error) {
            return { failure: (error as Error)?.message ?? String(error), lasting: error instanceof CloudIdentityError };
        }
    }

    /**
     * Without a key, or a version to name, there is nothing a handshake could prove: the tunnel
     * stops until it is started again. Anything else (a marker file that could not be written) is
     * retried with the backoff.
     */
    private _credentialsFailed(credentials: ICredentialsFailure): void {
        if (credentials.lasting) {
            this._log(`Cloud Connect does not dial herp Cloud: ${credentials.failure}`, 'error');
            void this._halt('identity', credentials.failure);
            return;
        }
        this._schedule(this._policy.nextDelay(), 'transport', `The handshake could not be prepared: ${credentials.failure}`);
    }

    private _connect(credentials: ITunnelCredentials): void {
        let entry: ITunnelSocket;
        const socket: RelaySocket = io(`${this._relayUrl}${CLOUD_RELAY_ROUTES.namespace}`, this._socketOptions((callback) => {
            if (entry.closed) {
                return;
            }
            const iat = nextHandshakeIat(this._clock.nowSeconds('relay'), this._lastHandshakeIat);
            let token: string;
            try {
                token = mintInstanceToken({ signer: credentials.signer, audience: 'relay', issuedAt: iat, version: credentials.version, fingerprint: credentials.fingerprint });
            } catch (error) {
                // Only a version or fingerprint no token may carry gets here, and no later handshake would do better.
                const message = (error as Error)?.message ?? String(error);
                this._log(`Cloud Connect does not dial herp Cloud: ${message}`, 'error');
                void this._halt('identity', message);
                return;
            }
            entry.iat = iat;
            const auth: ICloudSocketAuth = { token, protocol: CLOUD_PROTOCOL_VERSION, ...(this._envelopes.handleTransfer ? { capabilities: ['transfer'] } : {}) };
            callback(auth);
        }));
        entry = { socket, handshake: this._policy.noteHandshake(), unanswered: 0, rate: new CloudRequestRate(this._requestRate, this._now), retiring: false, closed: false, timers: {} };
        this._current = entry;
        entry.timers.attempt = this._scheduler.schedule(() => {
            if (entry.connectedAt === undefined) {
                this._lose(entry, 'transport', `The relay did not complete the handshake within ${seconds(this._timing.connectTimeoutMs)}.`);
            }
        }, this._timing.connectTimeoutMs);

        socket.on('connect', () => this._onConnect(entry));
        socket.on('connect_error', (error: Error) => this._onConnectError(entry, error));
        socket.on('disconnect', (reason: string) => this._onDisconnect(entry, reason));
        socket.on(CLOUD_SOCKET_EVENTS.closing, (notice: unknown) => this._onClosing(entry, notice));
        socket.on(CLOUD_SOCKET_EVENTS.entitlementChanged, () => {
            if (!entry.closed && entry === this._current && this._mode === 'running') {
                this._listener.entitlementChanged?.();
            }
        });
        // The relay's envelope is not trusted here: the handler parses it from scratch.
        socket.on(CLOUD_SOCKET_EVENTS.request, (request: ICloudRequest, ack: (response: ICloudResponse) => void) => this._onRequest(entry, request, ack));
        socket.on(CLOUD_SOCKET_EVENTS.transfer, (open: unknown, ack: (answer: CloudTransferOpenAnswer) => void) => this._onTransfer(entry, open, ack, credentials));
        this._settle();
    }

    private _socketOptions(auth: (callback: (data: ICloudSocketAuth) => void) => void): Partial<ManagerOptions & SocketOptions> {
        if (/^(wss|https):/i.test(this._relayUrl)) {
            this._agent ??= createCloudHttpsAgent();
        }
        const options = relaySocketOptions(this._relayUrl, auth, { connectTimeoutMs: this._timing.connectTimeoutMs, agent: this._agent });
        // engine.io-client types `agent` as `string | boolean` for the browser; under Node it picks the
        // options above and hands them to ws unchanged (transports/websocket.js, `doOpen`).
        return options as unknown as Partial<ManagerOptions & SocketOptions>;
    }

    private _onConnect(entry: ITunnelSocket): void {
        if (entry.closed || entry !== this._current || this._mode !== 'running') {
            void this._close(entry);
            return;
        }
        entry.timers.attempt?.cancel();
        entry.connectedAt = this._now();
        if (entry.iat !== undefined) {
            this._lastHandshakeIat = entry.iat;
        }
        this._policy.noteConnected();
        this._armHeartbeat(entry);
        if (this._retiring) {
            this._retireWhenIdle(this._retiring);
        }
        this._settle();
        if (this._announce) {
            this._announce = false;
            this._log(`Cloud Connect is connected to herp Cloud's relay (${this._relayUrl}).`, 'success');
        }
        this._listener.connected?.();
    }

    private _onConnectError(entry: ITunnelSocket, error: Error): void {
        if (entry.closed) {
            return;
        }
        const notice = readNotice((error as Error & { data?: unknown }).data);
        if (notice) {
            this._onNotice(entry, notice, true);
            return;
        }
        this._lose(entry, 'transport', `The relay cannot be reached: ${error.message}`);
    }

    private _onDisconnect(entry: ITunnelSocket, reason: string): void {
        if (entry.closed) {
            return;
        }
        this._lose(entry, 'transport', `The connection to the relay was lost (${reason}).`);
    }

    private _onClosing(entry: ITunnelSocket, raw: unknown): void {
        if (entry.closed || this._mode === 'disconnecting') {
            return;
        }
        const notice = readNotice(raw);
        if (!notice) {
            return;
        }
        this._clock.applyServerTime(notice.serverTime, 'relay');
        if (entry !== this._current) {
            // A notice on a socket the core has already replaced concerns only that socket.
            this._dropRetiring(entry);
            return;
        }
        this._onNotice(entry, notice, false);
    }

    /**
     * Follows the relay's word on the current socket: `refused` for a handshake it turned away
     * (`connect_error`), otherwise a `closing` on a live socket.
     */
    private _onNotice(entry: ITunnelSocket, notice: ICloudSocketNotice, refused: boolean): void {
        this._clock.applyServerTime(notice.serverTime, 'relay');
        if (notice.reconnect === 'never') {
            this._log(`herp Cloud's relay ${refused ? 'refused' : 'closed'} the connection for good (${notice.code}): ${notice.message}`, 'warning');
            void this._halt(notice.code, notice.message);
            if (notice.code === 'instance-unknown') {
                this._listener.instanceUnknown?.();
            }
            return;
        }
        if (notice.code === 'relay-shutdown') {
            const advice: ICloudReconnectAdvice = { retryAfterSeconds: notice.retryAfterSeconds, exempt: true };
            if (refused || entry.connectedAt === undefined) {
                entry.handshake.exempt();
                this._lose(entry, notice.code, notice.message, advice);
                return;
            }
            // Make before break: the old socket keeps answering while its successor connects.
            entry.retiring = true;
            entry.timers.heartbeat?.cancel();
            entry.timers.heartbeatTimeout?.cancel();
            if (this._retiring && this._retiring !== entry) {
                void this._close(this._retiring);
            }
            this._retiring = entry;
            this._current = undefined;
            this._schedule(this._policy.nextDelay(advice), notice.code, notice.message);
            return;
        }
        if (notice.code === 'replaced') {
            this._noteReplaced();
        }
        this._lose(entry, notice.code, notice.message, { retryAfterSeconds: notice.retryAfterSeconds });
    }

    /** The socket is gone or no good: it is closed, and unless the tunnel stopped, the next one is scheduled. */
    private _lose(entry: ITunnelSocket, reason: CloudConnectTunnelReason, message: string, advice: ICloudReconnectAdvice = {}): void {
        if (entry.closed) {
            return;
        }
        void this._close(entry);
        if (entry === this._retiring) {
            this._retiring = undefined;
            this._settle();
            return;
        }
        if (entry !== this._current) {
            return;
        }
        this._current = undefined;
        if (entry.connectedAt !== undefined) {
            this._policy.noteLost();
            // Only a connection that held is worth a line; a flapping one shows in the status.
            if (this._now() - entry.connectedAt >= CLOUD_RECONNECT_POLICY.stableAfterMs && !this._announce) {
                this._announce = true;
                this._log(`Cloud Connect lost its connection to herp Cloud's relay and reconnects: ${message}`, 'warning');
            }
        }
        if (this._mode !== 'running') {
            return;
        }
        this._schedule(this._policy.nextDelay(advice), reason, message);
    }

    private _onRequest(entry: ITunnelSocket, request: unknown, ack: (response: ICloudResponse) => void): void {
        if (entry.closed || typeof ack !== 'function') {
            // Without an ack there is nobody to answer; the relay times the request out itself.
            return;
        }
        if (!entry.rate.note()) {
            this._cutOff(entry, `The relay sent more than ${this._requestRate.maxRequests} requests within ${seconds(this._requestRate.windowMs)}, far more than this core serves.`);
            return;
        }
        entry.unanswered++;
        if (entry.unanswered > CLOUD_TUNNEL_MAX_UNANSWERED) {
            this._cutOff(entry, `The relay sent more than ${CLOUD_TUNNEL_MAX_UNANSWERED} requests at once, where the protocol allows ${CLOUD_TUNNEL_LIMITS.maxInFlight}.`);
            return;
        }
        let answered = false;
        void this._envelopes.handle(request, (response) => {
            if (answered) {
                return;
            }
            answered = true;
            entry.unanswered--;
            if (!entry.closed) {
                ack(response);
            }
            if (entry.retiring && this._current?.connectedAt !== undefined) {
                this._retireWhenIdle(entry);
            }
        });
    }

    /**
     * Hands a transfer to the handler with a dial for its socket. A transfer counts toward the rate
     * of the socket's requests like an envelope; without a handler or an ack nobody answers, and the
     * relay times the transfer out itself.
     */
    private _onTransfer(entry: ITunnelSocket, open: unknown, ack: (answer: CloudTransferOpenAnswer) => void, credentials: ITunnelCredentials): void {
        const transfers = this._envelopes;
        if (entry.closed || typeof ack !== 'function' || !transfers.handleTransfer) {
            return;
        }
        if (!entry.rate.note()) {
            this._cutOff(entry, `The relay sent more than ${this._requestRate.maxRequests} requests within ${seconds(this._requestRate.windowMs)}, far more than this core serves.`);
            return;
        }
        void transfers.handleTransfer(open, (answer) => {
            if (!entry.closed) {
                ack(answer);
            }
        }, (id) => this._dialTransfer(credentials, id));
    }

    /**
     * Opens the socket of one accepted transfer: `<relay>/transfer/<id>`, signed with a fresh
     * instance token (`aud: relay`) as `Authorization: Bearer`, over TLS with the tunnel's checks.
     */
    private _dialTransfer(credentials: ITunnelCredentials, id: string): Promise<WebSocket> {
        if (!isCloudTransferId(id)) {
            return Promise.reject(new Error('The transfer id is not 22 base64url characters.'));
        }
        const token = mintInstanceToken({ signer: credentials.signer, audience: 'relay', issuedAt: this._clock.nowSeconds('relay'), version: credentials.version, fingerprint: credentials.fingerprint });
        const secure = /^(wss|https):/i.test(this._relayUrl);
        const socket = new WebSocket(`${this._relayUrl}${cloudTransferPath(id)}`, {
            headers: { authorization: `Bearer ${token}` },
            perMessageDeflate: false,
            // A frame holds a body chunk or a head, whichever is larger.
            maxPayload: Math.max(CLOUD_TRANSFER_CHUNK_BYTES, CLOUD_TUNNEL_LIMITS.maxJsonPartBytes),
            handshakeTimeout: this._timing.connectTimeoutMs,
            ...(secure ? { ...cloudTlsOptions(), agent: (this._agent ??= createCloudHttpsAgent()) } : {}),
        });
        return new Promise((resolve, reject) => {
            socket.once('open', () => resolve(socket));
            socket.once('unexpected-response', (_request, response) => {
                socket.terminate();
                reject(new Error(`The relay refused the transfer socket with ${response.statusCode}.`));
            });
            socket.once('error', reject);
        });
    }

    /** Closes a socket whose relay broke the protocol's limits, says so in the log, and dials again. */
    private _cutOff(entry: ITunnelSocket, message: string): void {
        this._log(`Cloud Connect closed its connection to herp Cloud's relay and reconnects: ${message}`, 'warning');
        this._lose(entry, 'transport', message);
    }

    private _armHeartbeat(entry: ITunnelSocket): void {
        entry.timers.heartbeat = this._scheduler.schedule(() => this._beat(entry), this._timing.heartbeatIntervalMs);
    }

    /** One heartbeat; the next follows its answer. */
    private _beat(entry: ITunnelSocket): void {
        if (entry.closed || entry !== this._current) {
            return;
        }
        let answered = false;
        entry.timers.heartbeatTimeout = this._scheduler.schedule(() => {
            if (!answered) {
                this._lose(entry, 'heartbeat-timeout', `The relay did not answer a heartbeat within ${seconds(this._timing.heartbeatTimeoutMs)}.`);
            }
        }, this._timing.heartbeatTimeoutMs);
        const heartbeat: ICloudHeartbeat = { sentAt: new Date(this._now()).toISOString(), inFlight: this._envelopes.inFlight };
        entry.socket.emit(CLOUD_SOCKET_EVENTS.heartbeat, heartbeat, (reply: unknown) => {
            if (answered || entry.closed) {
                return;
            }
            answered = true;
            entry.timers.heartbeatTimeout?.cancel();
            if (isRecord(reply) && typeof reply.serverTime === 'string') {
                this._clock.applyServerTime(reply.serverTime, 'relay');
            }
            this._armHeartbeat(entry);
        });
    }

    /** Closes a draining socket once its successor is online and it owes no answer; at the latest after `retireAfterMs`. */
    private _retireWhenIdle(entry: ITunnelSocket): void {
        if (entry.closed) {
            return;
        }
        if (entry.unanswered === 0) {
            this._dropRetiring(entry);
            return;
        }
        entry.timers.retire ??= this._scheduler.schedule(() => this._dropRetiring(entry), this._timing.retireAfterMs);
    }

    private _dropRetiring(entry: ITunnelSocket): void {
        void this._close(entry);
        if (this._retiring === entry) {
            this._retiring = undefined;
            this._settle();
        }
    }

    private _noteReplaced(): void {
        this._replacedAt.push(this._now());
        if (this._recentReplacements() === REPLACED_THRESHOLD) {
            this._log(`herp Cloud's relay handed this instance's connection to another one ${REPLACED_THRESHOLD} times within ten minutes. Another server may be running a copy of this installation with its instance key.`, 'warning');
        }
    }

    private _recentReplacements(): number {
        const now = this._now();
        this._replacedAt = this._replacedAt.filter((at) => now - at <= REPLACED_WINDOW_MS);
        return this._replacedAt.length;
    }

    private async _halt(reason: CloudConnectTunnelReason, message: string): Promise<void> {
        this._generation++;
        this._mode = 'stopped';
        const closing = this._closeAll();
        this._enter('stopped', reason, message);
        await closing;
    }

    /** Cancels the reconnect and closes every socket; resolves once they are closed. */
    private _closeAll(): Promise<void> {
        this._reconnectTimer?.cancel();
        this._reconnectTimer = undefined;
        this._reconnectAt = undefined;
        this._opening = false;
        const entries = [this._current, this._retiring].filter((entry): entry is ITunnelSocket => entry !== undefined);
        this._current = undefined;
        this._retiring = undefined;
        return Promise.all(entries.map((entry) => this._close(entry))).then(() => undefined);
    }

    /**
     * Closes one socket: its timers stop, socket.io says goodbye, and the WebSocket gets
     * `closeTimeoutMs` for its closing handshake before it is cut, so no socket outlives a stop.
     */
    private _close(entry: ITunnelSocket): Promise<void> {
        if (!entry.closed) {
            entry.closed = true;
            for (const timer of Object.values(entry.timers)) {
                timer?.cancel();
            }
            const webSocket = closableWebSocketOf(entry.socket);
            entry.socket.disconnect();
            entry.whenClosed = this._closed(webSocket);
        }
        return entry.whenClosed ?? Promise.resolve();
    }

    private _closed(webSocket: IClosableWebSocket | undefined): Promise<void> {
        if (!webSocket || webSocket.readyState === WEB_SOCKET_CLOSED) {
            return Promise.resolve();
        }
        return new Promise<void>((resolve) => {
            const timer = this._scheduler.schedule(() => {
                webSocket.terminate();
                resolve();
            }, this._timing.closeTimeoutMs);
            webSocket.once('close', () => {
                timer.cancel();
                resolve();
            });
        });
    }

    /**
     * Works out where a running tunnel stands: online while a socket is (a draining one counts),
     * connecting while one is dialed, otherwise waiting to dial. The reason stays until it is
     * online again: it says why the tunnel is not.
     */
    private _settle(reason?: CloudConnectTunnelReason, message?: string): void {
        if (this._mode !== 'running') {
            return;
        }
        const current = this._current;
        const online = current?.connectedAt !== undefined && !current.closed;
        if (online) {
            this._enter('online');
            return;
        }
        const state: CloudConnectTunnelState = this._retiring && !this._retiring.closed ? 'online'
            : this._opening || current ? 'connecting'
                : 'backoff';
        this._enter(state, reason ?? this._reason, reason !== undefined ? message : this._message);
    }

    private _enter(state: CloudConnectTunnelState, reason?: CloudConnectTunnelReason, message?: string): void {
        if (state !== this._state) {
            this._state = state;
            this._since = this._now();
        }
        this._reason = reason;
        this._message = reason !== undefined ? message : undefined;
    }
}

export default CloudTunnelService;
