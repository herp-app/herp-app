import { randomUUID } from 'node:crypto';
import * as Http from 'node:http';
import * as Net from 'node:net';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import type { ExtendedError, Socket } from 'socket.io';
import { WebSocketServer } from 'ws';
import type WebSocket from 'ws';
import { CLOUD_CAPABILITIES, CLOUD_PROTOCOL_VERSION, CLOUD_RELAY_ROUTES, CLOUD_SOCKET_EVENTS, CLOUD_TUNNEL_LIMITS, cloudTransferIdOfPath, isCloudInstanceId } from 'herp-types/cloud';
import type {
    CloudInstanceId,
    ICloudTransferOpen,
    CloudSocketNoticeCode,
    ICloudHeartbeat,
    ICloudHeartbeatAck,
    ICloudInstanceEvents,
    ICloudInstanceTokenClaims,
    ICloudRelayEvents,
    ICloudRequest,
    ICloudResponse,
    ICloudSocketNotice,
} from 'herp-types/cloud';
import { cloudResponseProblems, decodeJwt } from './cloudContract.js';

/**
 * @file A stub of herp Cloud's relay for the core's specs: a real socket.io server with the relay's
 * path and namespace (`CLOUD_RELAY_ROUTES`) on a free port, behind a TCP proxy that can swallow
 * traffic (a silent network loss) or cut it.
 *
 * It enforces nothing. It verifies no token, limits no rate, spends no token id, meters no bytes and
 * keeps no say over which socket holds an instance: it takes every handshake unless the spec scripted
 * a refusal (`refuseNext` once, `refuseAll` until lifted), and it sends a notice, a request or a push
 * only when the spec asks (`closing`, `request`, `transfer`, `entitlementChanged`). Requests and pushes go to the
 * instance's newest open socket, which is how a spec reaches the tunnel the core holds now.
 *
 * It records what the core sent: handshakes with their tokens decoded but unverified, heartbeats,
 * answers, disconnects and the transfer sockets the core dials (`/transfer/<id>`, taken as they come).
 * What departs from the public contract in `herp-types/cloud` (the
 * handshake's `ICloudSocketAuth`, a packet's JSON part above `maxJsonPartBytes`, a heartbeat that is
 * no `ICloudHeartbeat`, an answer that is no `ICloudResponse`) is noted in `contractProblems` and
 * otherwise passed on as it came, so the specs see the core's own behaviour and assert the list empty.
 */

interface IStubSocketData {
    /** The instance the handshake's token names, read without a check; the stub's routing key. */
    instanceId?: CloudInstanceId;
}

type StubRelaySocket = Socket<ICloudInstanceEvents, ICloudRelayEvents, Record<never, never>, IStubSocketData>;

export interface IStubRelayOptions {
    /** The relay's clock in milliseconds before `clockOffsetMs`; the real clock when not given. */
    now?: () => number;
}

/** One handshake the stub saw. */
export interface IStubHandshake {
    /** On the relay's clock. */
    at: number;
    /** The upgrade request's headers, as they arrived. */
    headers: Record<string, string | Array<string> | undefined>;
    /** The handshake's `auth`, as sent. */
    auth: unknown;
    token?: string;
    protocol?: unknown;
    /** The token's claims, decoded without any check. */
    claims?: Partial<ICloudInstanceTokenClaims> & Record<string, unknown>;
    /** The scripted notice the handshake was refused with; absent when it connected. */
    refusal?: ICloudSocketNotice;
    socketId?: string;
}

/** A transfer socket the core dialled. */
export interface IStubTransferDial {
    id: string;
    /** The upgrade's `Authorization`, as sent. */
    authorization?: string;
    socket: WebSocket;
}

/** How a request handed to the tunnel ended. */
export type StubRelayDelivery = { ok: true; response: ICloudResponse } | { ok: false; reason: 'offline' | 'timeout' | 'disconnected' };

/** A request as a spec writes it; the stub adds the id. */
export type StubRelayRequest = Omit<ICloudRequest, 'id' | 'headers'> & { headers?: ICloudRequest['headers'] };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A refusal the handshake middleware hands to socket.io; the client reads `data` from `connect_error`. */
class NoticeError extends Error implements ExtendedError {
    readonly data: ICloudSocketNotice;

    constructor(notice: ICloudSocketNotice) {
        super(notice.message);
        this.data = notice;
    }
}

/** The TCP proxy in front of the relay: passes bytes, swallows them (`blackhole`), or cuts every connection. */
class StubNetwork {
    readonly server: Net.Server;
    private readonly _sockets = new Set<Net.Socket>();
    private _holed = false;

    constructor(targetPort: number) {
        this.server = Net.createServer((client) => {
            const upstream = Net.connect(targetPort, '127.0.0.1');
            for (const socket of [client, upstream]) {
                this._sockets.add(socket);
                socket.on('close', () => this._sockets.delete(socket));
                socket.on('error', () => undefined);
            }
            client.on('data', (chunk: Buffer) => {
                if (!this._holed) {
                    upstream.write(chunk);
                }
            });
            upstream.on('data', (chunk: Buffer) => {
                if (!this._holed) {
                    client.write(chunk);
                }
            });
            client.on('close', () => upstream.destroy());
            upstream.on('close', () => client.destroy());
        });
    }

    set holed(holed: boolean) {
        this._holed = holed;
    }

    cut(): void {
        for (const socket of [...this._sockets]) {
            socket.destroy();
        }
    }
}

export class StubRelay {
    /** The relay's clock offset from `now`, to put the relay ahead (positive) or behind. */
    clockOffsetMs = 0;
    /** While set, heartbeats get no answer: the relay looks alive to engine.io, dead to the core's heartbeat. */
    dropHeartbeats = false;
    readonly handshakes: Array<IStubHandshake> = [];
    readonly heartbeats: Array<{ instanceId?: CloudInstanceId; heartbeat: ICloudHeartbeat }> = [];
    /** Sockets that went away, in order, with socket.io's reason (`client namespace disconnect` when the core closed). */
    readonly disconnects: Array<{ instanceId?: CloudInstanceId; socketId: string; reason: string }> = [];
    /** Everything the core sent that departs from the public contract, in words. */
    readonly contractProblems: Array<string> = [];
    /** The transfer sockets the core dialled, in order. */
    readonly transferDials: Array<IStubTransferDial> = [];
    private readonly _transferServer = new WebSocketServer({ noServer: true, perMessageDeflate: false });

    private readonly _now: () => number;
    private readonly _http: Http.Server;
    private readonly _io: Server<ICloudInstanceEvents, ICloudRelayEvents, Record<never, never>, IStubSocketData>;
    /** In front of the relay once it listens. */
    private _network?: StubNetwork;
    /** The open sockets per instance, oldest first. */
    private readonly _sockets = new Map<CloudInstanceId, Array<StubRelaySocket>>();
    /** Requests handed over and not answered yet, per socket; a lost socket settles them. */
    private readonly _pending = new Map<string, Set<(delivery: StubRelayDelivery) => void>>();
    private readonly _refusals: Array<ICloudSocketNotice> = [];
    private _refuseAll?: ICloudSocketNotice;
    private _url = '';

    private constructor(options: IStubRelayOptions) {
        this._now = options.now ?? Date.now;
        this._http = Http.createServer();
        this._io = new Server(this._http, {
            path: CLOUD_RELAY_ROUTES.socketPath,
            serveClient: false,
            transports: ['websocket'],
            // socket.io's default of 1e6 bytes is below a full body; the contract sizes a frame for one.
            maxHttpBufferSize: CLOUD_TUNNEL_LIMITS.maxFrameBytes,
        });
        const relay = this._io.of(CLOUD_RELAY_ROUTES.namespace);
        relay.use((socket, next) => {
            const refusal = this._handshake(socket);
            next(refusal ? new NoticeError(refusal) : undefined);
        });
        relay.on('connection', (socket) => this._attach(socket));
        this._http.on('upgrade', (request: Http.IncomingMessage, socket: Net.Socket, head: Buffer) => {
            const id = cloudTransferIdOfPath(request.url ?? '');
            if (id === undefined) {
                return;
            }
            this._transferServer.handleUpgrade(request, socket, head, (webSocket) => {
                this.transferDials.push({ id, ...(request.headers.authorization !== undefined ? { authorization: request.headers.authorization } : {}), socket: webSocket });
            });
        });
    }

    /** Starts a stub relay on a free port of 127.0.0.1, behind its proxy. */
    static async start(options: IStubRelayOptions = {}): Promise<StubRelay> {
        const relay = new StubRelay(options);
        await new Promise<void>((resolve) => relay._http.listen(0, '127.0.0.1', resolve));
        const network = new StubNetwork((relay._http.address() as AddressInfo).port);
        await new Promise<void>((resolve) => network.server.listen(0, '127.0.0.1', resolve));
        relay._network = network;
        relay._url = `ws://127.0.0.1:${(network.server.address() as AddressInfo).port}`;
        return relay;
    }

    /** The relay's origin as an anchor names it, through the proxy. */
    get url(): string {
        return this._url;
    }

    /** The relay's clock in milliseconds. */
    now(): number {
        return this._now() + this.clockOffsetMs;
    }

    /** A notice as a spec scripts it; the relay's `serverTime` is stamped when it goes out, unless given. */
    notice(code: CloudSocketNoticeCode, message: string, reconnect: ICloudSocketNotice['reconnect'], retryAfterSeconds?: number): ICloudSocketNotice {
        return { code, message, reconnect, ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}) };
    }

    /** Handshakes that connected. */
    accepted(): Array<IStubHandshake> {
        return this.handshakes.filter((handshake) => handshake.refusal === undefined);
    }

    /** The instance's open sockets. */
    openSockets(instanceId: CloudInstanceId): number {
        return (this._sockets.get(instanceId) ?? []).filter((socket) => socket.connected).length;
    }

    /** Whether the instance has an open socket here. */
    connected(instanceId: CloudInstanceId): boolean {
        return this.openSockets(instanceId) > 0;
    }

    /** Refuses the next handshake with `notice`. */
    refuseNext(notice: ICloudSocketNotice): void {
        this._refusals.push(notice);
    }

    /** Refuses every handshake with `notice` until called with undefined, after those `refuseNext` queued. */
    refuseAll(notice: ICloudSocketNotice | undefined): void {
        this._refuseAll = notice;
    }

    /**
     * Hands a request to the instance's newest socket and waits for its ack: `offline` without an
     * open socket, `timeout` without an answer, `disconnected` when the socket goes meanwhile.
     */
    request(instanceId: CloudInstanceId, request: StubRelayRequest, timeoutMs: number = CLOUD_TUNNEL_LIMITS.requestTimeoutMs): Promise<StubRelayDelivery> {
        const socket = this._newest(instanceId);
        if (!socket) {
            return Promise.resolve({ ok: false, reason: 'offline' });
        }
        const envelope: ICloudRequest = { ...request, id: randomUUID(), headers: request.headers ?? {} };
        return new Promise<StubRelayDelivery>((resolve) => {
            const pending = this._pending.get(socket.id) ?? new Set();
            this._pending.set(socket.id, pending);
            let settled = false;
            // A timer of its own rather than socket.io's `timeout()`, whose timers outlive a lost socket.
            const timer = setTimeout(() => settle({ ok: false, reason: 'timeout' }), timeoutMs);
            const settle = (delivery: StubRelayDelivery): void => {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    pending.delete(settle);
                    resolve(delivery);
                }
            };
            pending.add(settle);
            socket.emit(CLOUD_SOCKET_EVENTS.request, envelope, (raw: unknown) => {
                for (const problem of cloudResponseProblems(raw, envelope.id)) {
                    this.contractProblems.push(`The answer to ${envelope.method} ${envelope.path}: ${problem}`);
                }
                settle({ ok: true, response: raw as ICloudResponse });
            });
        });
    }

    /**
     * Writes raw socket.io frames on the instance's newest socket, past the encoder, as a relay that
     * misbehaves could; answers whether it had a socket to write on.
     */
    writeRaw(instanceId: CloudInstanceId, frames: Array<string | Buffer>): boolean {
        const socket = this._newest(instanceId);
        if (!socket) {
            return false;
        }
        frames.forEach((frame) => socket.conn.write(frame));
        return true;
    }

    /** Emits `entitlement-changed` to the instance; answers whether it had a socket to take it. */
    entitlementChanged(instanceId: CloudInstanceId): boolean {
        const socket = this._newest(instanceId);
        if (!socket) {
            return false;
        }
        socket.emit(CLOUD_SOCKET_EVENTS.entitlementChanged);
        return true;
    }

    /**
     * Sends `closing` to the instance's newest socket (or, with `oldest`, to the one it holds longest)
     * and, unless `close` is false (a relay that restarts and leaves the socket open for its
     * answers), closes it right after, as the contract describes the notice. Answers whether it had a
     * socket.
     */
    closing(instanceId: CloudInstanceId, notice: ICloudSocketNotice, options: { close?: boolean; oldest?: boolean } = {}): boolean {
        const open = (this._sockets.get(instanceId) ?? []).filter((candidate) => candidate.connected);
        const socket = options.oldest ? open[0] : open.at(-1);
        if (!socket) {
            return false;
        }
        socket.emit(CLOUD_SOCKET_EVENTS.closing, this._stamped(notice));
        if (options.close ?? true) {
            socket.disconnect(true);
        }
        return true;
    }

    /** From now on every byte between the core and the relay is lost, and no connection breaks: a silent network loss. */
    blackhole(): void {
        if (this._network) {
            this._network.holed = true;
        }
    }

    /** The network carries again. */
    restore(): void {
        if (this._network) {
            this._network.holed = false;
        }
    }

    /** Every connection through the network breaks at once, as when a router restarts. */
    cut(): void {
        this._network?.cut();
    }

    /** Resolves once `predicate` holds; gives up after `timeoutMs` instead of hanging the run. */
    async waitFor(predicate: () => boolean, what: string, timeoutMs: number = 5_000): Promise<void> {
        const deadline = Date.now() + timeoutMs;
        while (!predicate()) {
            if (Date.now() > deadline) {
                throw new Error(`Gave up waiting for ${what}.`);
            }
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
    }

    /**
     * Sends `transfer` to the instance's newest socket and resolves with its ack, or undefined
     * without a socket or an ack within `timeoutMs`.
     */
    transfer(instanceId: CloudInstanceId, open: ICloudTransferOpen, timeoutMs: number = 5_000): Promise<unknown> {
        const socket = this._newest(instanceId);
        if (!socket) {
            return Promise.resolve(undefined);
        }
        return new Promise((resolve) => {
            const timer = setTimeout(() => resolve(undefined), timeoutMs);
            socket.emit(CLOUD_SOCKET_EVENTS.transfer, open, (raw: unknown) => {
                clearTimeout(timer);
                resolve(raw);
            });
        });
    }

    async close(): Promise<void> {
        for (const dial of this.transferDials) {
            dial.socket.terminate();
        }
        this._transferServer.close();
        const network = this._network;
        if (network) {
            network.cut();
            await new Promise<void>((resolve) => network.server.close(() => resolve()));
        }
        await this._io.close();
    }

    private _stamped(notice: ICloudSocketNotice): ICloudSocketNotice {
        return { ...notice, serverTime: notice.serverTime ?? new Date(this.now()).toISOString() };
    }

    private _newest(instanceId: CloudInstanceId): StubRelaySocket | undefined {
        return (this._sockets.get(instanceId) ?? []).filter((socket) => socket.connected).at(-1);
    }

    /** Records a handshake, and answers the scripted refusal it gets, if any. */
    private _handshake(socket: StubRelaySocket): ICloudSocketNotice | undefined {
        const auth: unknown = socket.handshake.auth;
        const handshake: IStubHandshake = { at: this.now(), headers: { ...socket.handshake.headers }, auth };
        this.handshakes.push(handshake);
        const keys = isRecord(auth) ? Object.keys(auth).filter((key) => key !== 'capabilities').sort().join(',') : '';
        if (isRecord(auth) && keys === 'protocol,token' && typeof auth.token === 'string') {
            const capabilities = auth.capabilities;
            if (capabilities !== undefined && (!Array.isArray(capabilities) || !capabilities.every((capability) => (CLOUD_CAPABILITIES as ReadonlyArray<unknown>).includes(capability)))) {
                this.contractProblems.push(`A handshake named capabilities outside the protocol: ${JSON.stringify(capabilities)}.`);
            }
            handshake.token = auth.token;
            handshake.protocol = auth.protocol;
            if (auth.protocol !== CLOUD_PROTOCOL_VERSION) {
                this.contractProblems.push(`A handshake named protocol ${JSON.stringify(auth.protocol)}, not ${CLOUD_PROTOCOL_VERSION}.`);
            }
            const decoded = decodeJwt(auth.token);
            if (decoded) {
                // Unverified on purpose: the stub records what the core sent, and the spec checks it.
                handshake.claims = decoded.payload as IStubHandshake['claims'];
            }
        } else {
            this.contractProblems.push('A handshake carried no ICloudSocketAuth ({ token, protocol, capabilities? }).');
        }

        const scripted = this._refusals.shift() ?? this._refuseAll;
        if (scripted) {
            handshake.refusal = this._stamped(scripted);
            return handshake.refusal;
        }
        handshake.socketId = socket.id;
        const sub = handshake.claims?.sub;
        socket.data = isCloudInstanceId(sub) ? { instanceId: sub } : {};
        return undefined;
    }

    private _attach(socket: StubRelaySocket): void {
        const { instanceId } = socket.data;
        if (instanceId) {
            this._sockets.set(instanceId, [...(this._sockets.get(instanceId) ?? []), socket]);
        }
        socket.conn.on('packet', (packet: { type: string; data?: unknown }) => {
            if (typeof packet.data === 'string' && Buffer.byteLength(packet.data) > CLOUD_TUNNEL_LIMITS.maxJsonPartBytes) {
                this.contractProblems.push(`A packet's JSON part has ${Buffer.byteLength(packet.data)} bytes, above ${CLOUD_TUNNEL_LIMITS.maxJsonPartBytes}.`);
            }
        });
        socket.on(CLOUD_SOCKET_EVENTS.heartbeat, (heartbeat: ICloudHeartbeat, ack: (reply: ICloudHeartbeatAck) => void) => {
            const raw: unknown = heartbeat;
            if (!isRecord(raw) || Object.keys(raw).sort().join(',') !== 'inFlight,sentAt'
                || typeof raw.sentAt !== 'string' || Number.isNaN(Date.parse(raw.sentAt))
                || typeof raw.inFlight !== 'number' || !Number.isInteger(raw.inFlight) || raw.inFlight < 0) {
                this.contractProblems.push(`A heartbeat is no ICloudHeartbeat: ${JSON.stringify(raw)}.`);
            }
            if (typeof ack !== 'function') {
                this.contractProblems.push('A heartbeat came without an ack.');
                return;
            }
            this.heartbeats.push({ instanceId, heartbeat });
            if (!this.dropHeartbeats) {
                ack({ serverTime: new Date(this.now()).toISOString() });
            }
        });
        socket.on('disconnect', (reason: string) => {
            if (instanceId) {
                this._sockets.set(instanceId, (this._sockets.get(instanceId) ?? []).filter((open) => open !== socket));
            }
            this.disconnects.push({ instanceId, socketId: socket.id, reason });
            for (const settle of [...(this._pending.get(socket.id) ?? [])]) {
                settle({ ok: false, reason: 'disconnected' });
            }
            this._pending.delete(socket.id);
        });
    }
}
