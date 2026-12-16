import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type WebSocket from 'ws';
import type { CloudConnectEntitlementState } from 'herp-core';
import {
    CLOUD_TRANSFER_TIMING,
    CLOUD_TUNNEL_BYTE_BUDGETS,
    CLOUD_TUNNEL_HOST,
    CLOUD_TUNNEL_LIMITS,
    cloudRequestTarget,
    isCloudTransferRoute,
    parseCloudBearer,
} from 'herp-core/cloud';
import {
    cloudAppPrefixOf,
    isCloudAppPrefix,
} from 'herp-types/cloud';
import type { CloudRequestHeader, CloudTransferOpenAnswer, CloudTransferRequestHeader, ICloudRequest, ICloudResponse, ICloudTransferOpen } from 'herp-core/cloud';
import CloudAuditLog from '../CloudAuditLog.js';
import type { CloudAuditOutcome } from '../CloudAuditLog.js';
import { systemCloudScheduler } from '../cloudScheduler.js';
import type { ICloudScheduler } from '../cloudScheduler.js';
import { bridgeCloudBearer } from './bearerBridge.js';
import { CloudByteBudget } from './byteBudget.js';
import { cloudEnvelopeIdOf, parseCloudRequest } from './envelopeParser.js';
import CloudEnvelopeGuard, { CLOUD_ENVELOPE_HEADER, CLOUD_TUNNEL_REMOTE_ADDRESS } from './envelopeGuard.js';
import type { ICloudEnvelopeContext } from './envelopeGuard.js';
import { abandonInjectedResponse, cloudTransferHead, readCloudResponse } from './responseMapper.js';
import type { ICloudMappedResponse } from './responseMapper.js';
import CloudTransferChannel from './transferChannel.js';
import { cloudTransferIdOf, parseCloudTransferOpen } from './transferParser.js';
import { isCloudTunnelAppPath, isCloudTunnelPath } from './tunnelRoutes.js';
import { CloudTunnelError } from './tunnelErrors.js';

/**
 * @file The envelope handler: one `request` event of the tunnel in, one answer out, and the only
 * place where the tunnel touches the REST stack. Every envelope takes the same path: it is parsed
 * (envelopeParser); refused when the core does not serve it over the tunnel (the route allowlist in
 * tunnelRoutes, the entitlement gate, 32 requests in flight, the outbound byte budget); its Bearer is
 * signed as an api-key request (bearerBridge); it runs through `fastify.inject` under a ticket of the
 * envelope guard; and the route's answer travels back as an envelope (responseMapper). A refusal
 * becomes a protocol error (tunnelErrors), and every outcome, without payload, goes to the tunnel
 * audit log. A request keeps its slot until its route has finished, also after its 30 s timeout was
 * answered. A path that starts with the public prefix of an app (`/<prefix>/...`) is routed to that
 * app's api proxy (`/apps/<app>/api/...`) and may reach nothing else.
 *
 * A transfer (the tunnel's `transfer` event, for a large file) takes the same checks, then the core
 * dials the transfer socket (transferChannel) and the inject streams: the request body from the
 * socket into the route, the route's answer from the route onto the socket.
 */

/** Answers a `request` event: the socket's ack callback. */
export type CloudEnvelopeAck = (response: ICloudResponse) => void;

/** Answers a `transfer` event: the socket's ack callback. */
export type CloudTransferAck = (answer: CloudTransferOpenAnswer) => void;

/** Dials the transfer socket of an accepted transfer: the tunnel's, with a fresh instance token. */
export type CloudTransferDial = (id: string) => Promise<WebSocket>;

/**
 * The entitlement states in which consumers are refused with `subscription-required`: the grant's
 * grace has run out, or there is none that holds. Before that (valid, grace) and without any grant
 * yet (none) the relay's own gate at its ingress decides.
 */
export const CLOUD_CONSUMER_REFUSING_STATES: ReadonlyArray<CloudConnectEntitlementState> = ['expired', 'invalid'];

/** How long a read of the entitlement's state serves the gate; it costs a database read and a signature check. */
export const CLOUD_ENTITLEMENT_READ_SPACING_MS = 10_000;

/**
 * The bytes of an ack's JSON part beyond its headers: id, status, the attachment placeholder and
 * socket.io's framing. Charged to the byte budget with the body.
 */
const ACK_FRAME_BYTES = 256;

/** The installed app that holds a public prefix, as the tunnel routes to it. */
export interface ICloudPublicApp {
    /** The app's safe name, the `<app>` of its proxy route `/apps/<app>/api`. */
    safeName: string;
    /** Whether the subscription covers the app (the entitlement's `apps:<hid>`). */
    entitled: boolean;
}

export interface ICloudEnvelopeHandlerOptions {
    /** The REST stack envelopes go into: `RestService.getInstance().server` in production. */
    server: Pick<FastifyInstance, 'inject'>;
    guard?: CloudEnvelopeGuard;
    audit?: CloudAuditLog;
    scheduler?: ICloudScheduler;
    /** The local clock in milliseconds. */
    now?: () => number;
    /**
     * The entitlement's state, for the gate on consumer envelopes (`CLOUD_CONSUMER_REFUSING_STATES`);
     * without it, no envelope is refused for the entitlement.
     */
    entitlementState?: () => Promise<CloudConnectEntitlementState>;
    /** The app that holds a public prefix, or undefined; without it, no prefix reaches an app. */
    publicApp?: (prefix: string) => Promise<ICloudPublicApp | undefined>;
    /** The protocol's limits unless given; specs pass smaller ones. */
    maxInFlight?: number;
    requestTimeoutMs?: number;
    maxBodyBytes?: number;
    byteBudget?: { capacityBytes: number; refillBytesPerSecond: number };
    /**
     * Transfers open at once. The relay holds each instance to its plan's number; this cap only
     * keeps a relay that breaks the rules from opening without end.
     */
    maxTransfers?: number;
    /** A transfer that moves no byte this long is aborted. */
    transferIdleTimeoutMs?: number;
}

/** What the audit learns of an envelope as it goes. */
interface IEnvelopeTrace {
    readonly id: string;
    readonly arrived: number;
    acked: boolean;
    request?: ICloudRequest;
    /** The key the envelope names, also when it is refused before the bridge signs with it. */
    keyId?: string;
    context?: ICloudEnvelopeContext;
}

/**
 * One envelope from the tunnel's `request` event to its ack: parsed, checked against the
 * path allowlist and the entitlement, its Bearer bridged to the api-key signature, and injected into
 * the core's own REST stack, which authenticates and authorizes it like any other request. There is
 * no second code path: what a caller may do over the tunnel is what its herp user may do, minus
 * what the allowlist and the envelope guard keep local.
 *
 * Limits (`CLOUD_TUNNEL_LIMITS`):
 * - At most `maxInFlight` envelopes at once; the next is refused with `instance-busy` and
 *   `Retry-After: 1`. An envelope holds its slot until its route has finished, even when its answer
 *   was given up: an inject cannot stop a handler, so slow routes must not pile up work behind the
 *   cap.
 * - After `requestTimeoutMs` the envelope is answered `instance-timeout` on its own, while the slot
 *   stays taken until the route is done. The relay has answered the consumer by then.
 * - Answers above `maxBodyBytes` become `response-too-large`.
 * - The outbound byte budget (`CloudByteBudget`) slows a run of large answers down with
 *   `instance-busy` before the relay's own, larger budget would close the tunnel.
 *
 * Every envelope is acked exactly once and audited once (`CloudAuditLog`), without its payload.
 */
class CloudEnvelopeHandler {
    private readonly _server: Pick<FastifyInstance, 'inject'>;
    private readonly _guard: CloudEnvelopeGuard;
    private readonly _audit: CloudAuditLog;
    private readonly _scheduler: ICloudScheduler;
    private readonly _now: () => number;
    private readonly _entitlementState?: () => Promise<CloudConnectEntitlementState>;
    private readonly _publicApp?: (prefix: string) => Promise<ICloudPublicApp | undefined>;
    private readonly _maxInFlight: number;
    private readonly _requestTimeoutMs: number;
    private readonly _maxBodyBytes: number;
    private readonly _budget: CloudByteBudget;
    private readonly _maxTransfers: number;
    private readonly _transferIdleTimeoutMs: number;

    private _inFlight = 0;
    private _transfers = 0;
    private _entitlementRead?: Promise<CloudConnectEntitlementState | undefined>;
    private _entitlementReadAt?: number;
    private _refusingConsumers = false;

    constructor(options: ICloudEnvelopeHandlerOptions) {
        this._server = options.server;
        this._guard = options.guard ?? CloudEnvelopeGuard.getInstance();
        this._audit = options.audit ?? CloudAuditLog.getInstance();
        this._scheduler = options.scheduler ?? systemCloudScheduler;
        this._now = options.now ?? Date.now;
        this._entitlementState = options.entitlementState;
        this._publicApp = options.publicApp;
        this._maxInFlight = options.maxInFlight ?? CLOUD_TUNNEL_LIMITS.maxInFlight;
        this._requestTimeoutMs = options.requestTimeoutMs ?? CLOUD_TUNNEL_LIMITS.requestTimeoutMs;
        this._maxBodyBytes = options.maxBodyBytes ?? CLOUD_TUNNEL_LIMITS.maxBodyBytes;
        this._budget = new CloudByteBudget({ ...(options.byteBudget ?? CLOUD_TUNNEL_BYTE_BUDGETS.coreOutbound), now: this._now });
        this._maxTransfers = options.maxTransfers ?? CLOUD_TUNNEL_LIMITS.maxInFlight;
        this._transferIdleTimeoutMs = options.transferIdleTimeoutMs ?? CLOUD_TRANSFER_TIMING.idleTimeoutMs;
    }

    /** Transfers that have not ended yet. */
    public get transfersOpen(): number {
        return this._transfers;
    }

    /** Envelopes whose route has not finished yet, answered or not; the heartbeat reports it. */
    public get inFlight(): number {
        return this._inFlight;
    }

    /**
     * Handles one envelope and acks it. Resolves once its slot is free again, which may be well
     * after the ack: when the route has finished.
     */
    public async handle(raw: unknown, ack: CloudEnvelopeAck): Promise<void> {
        const trace: IEnvelopeTrace = { id: cloudEnvelopeIdOf(raw), arrived: this._now(), acked: false };
        const send = (response: ICloudResponse, outcome: CloudAuditOutcome): void => this._send(trace, ack, response, outcome);
        const refuse = (error: CloudTunnelError): void => send(error.toResponse(trace.id), `refused:${error.code}`);

        if (this._inFlight >= this._maxInFlight) {
            refuse(new CloudTunnelError('instance-busy', `${this._maxInFlight} requests are under way.`, 1));
            return;
        }
        this._inFlight++;
        try {
            await this._handle(raw, trace, send, refuse);
        } finally {
            this._inFlight--;
        }
    }

    private async _handle(raw: unknown, trace: IEnvelopeTrace, send: (response: ICloudResponse, outcome: CloudAuditOutcome) => void, refuse: (error: CloudTunnelError) => void): Promise<void> {
        const request = parseCloudRequest(raw);
        if (request instanceof CloudTunnelError) {
            refuse(request);
            return;
        }
        trace.request = request;
        trace.keyId = parseCloudBearer(request.headers.authorization)?.keyId;
        let routed: ICloudRequest = request;
        let app: string | undefined;
        if (!isCloudTunnelPath(request.method, request.path)) {
            const publicRoute = await this._publicRoute(request.path);
            if (publicRoute === undefined) {
                refuse(new CloudTunnelError('path-not-allowed', 'This path is not reachable through herp Cloud.'));
                return;
            }
            if (!publicRoute.app.entitled) {
                refuse(new CloudTunnelError('subscription-required', "The instance's herp Cloud subscription does not cover this app."));
                return;
            }
            routed = { ...request, path: publicRoute.path };
            app = publicRoute.app.safeName;
        }
        if (request.via === undefined && await this._consumersRefused()) {
            refuse(new CloudTunnelError('subscription-required', "The instance's herp Cloud subscription has run out."));
            return;
        }
        const target = cloudRequestTarget(routed);
        const bridged = bridgeCloudBearer(request.method, target, request.headers.authorization);
        if (!bridged) {
            refuse(new CloudTunnelError('bearer-invalid', 'The request carries no Bearer api key (Authorization: Bearer <keyId>.<secret>).'));
            return;
        }
        const reserved = this._maxBodyBytes;
        const retryAfterSeconds = this._budget.reserve(reserved);
        if (retryAfterSeconds !== undefined) {
            refuse(new CloudTunnelError('instance-busy', 'The tunnel is sending at its limit.', retryAfterSeconds));
            return;
        }

        const ticket = this._guard.open({
            id: request.id,
            keyId: bridged.keyId,
            ...(request.via !== undefined ? { via: request.via } : {}),
            ...(app !== undefined ? { app } : {}),
        });
        trace.context = ticket.context;
        let injected: LightMyRequestResponse | undefined;
        let sent = 0;
        // The answer is given up on its own; the slot is freed only when the route has finished.
        const timer = this._scheduler.schedule(() => {
            send(new CloudTunnelError('instance-timeout', `No answer within ${this._requestTimeoutMs} ms.`).toResponse(request.id), 'timeout');
            if (injected) {
                abandonInjectedResponse(injected);
            }
        }, this._requestTimeoutMs);
        try {
            injected = await this._server.inject({
                method: request.method,
                // The whole target as one string, never the `query` option: inject would re-serialize
                // that, and the signature covers the target byte for byte.
                url: target,
                headers: {
                    ...forwardedHeaders(request),
                    authorization: bridged.authorization,
                    date: bridged.date,
                    host: CLOUD_TUNNEL_HOST,
                    [CLOUD_ENVELOPE_HEADER]: ticket.header,
                },
                ...(request.body !== undefined ? { payload: Buffer.from(request.body.buffer, request.body.byteOffset, request.body.byteLength) } : {}),
                remoteAddress: CLOUD_TUNNEL_REMOTE_ADDRESS,
                payloadAsStream: true,
            });
            if (trace.acked) {
                abandonInjectedResponse(injected);
            } else {
                const mapped = await readCloudResponse(injected, request.id, this._maxBodyBytes);
                sent = ackBytes(mapped.response);
                send(mapped.response, outcomeOf(mapped.outcome, ticket.context));
            }
            await settled(injected);
        } catch (error) {
            if (injected) {
                abandonInjectedResponse(injected);
                await settled(injected);
            }
            if (!trace.acked) {
                send(new CloudTunnelError('internal-error', `The request failed inside the instance: ${(error as Error)?.message ?? String(error)}`).toResponse(request.id), 'failed');
            }
        } finally {
            timer.cancel();
            ticket.close();
            this._budget.settle(reserved, sent);
        }
    }

    /**
     * Handles one `transfer` event: acks it, dials its socket when accepted, and streams it through
     * the route. Resolves once the transfer has ended. Audited once, at its end, with its bytes.
     */
    public async handleTransfer(raw: unknown, ack: CloudTransferAck, dial: CloudTransferDial): Promise<void> {
        const trace: ITransferTrace = { id: cloudTransferIdOf(raw), arrived: this._now(), acked: false };
        const refuse = (error: CloudTunnelError): void => {
            this._ackTransfer(trace, ack, error.toResponse(trace.id));
            this._auditTransfer(trace, error.status, `refused:${error.code}`);
        };
        if (this._transfers >= this._maxTransfers) {
            refuse(new CloudTunnelError('instance-busy', `${this._maxTransfers} transfers are under way.`, 1));
            return;
        }
        this._transfers++;
        try {
            await this._handleTransfer(raw, trace, ack, refuse, dial);
        } finally {
            this._transfers--;
        }
    }

    private async _handleTransfer(raw: unknown, trace: ITransferTrace, ack: CloudTransferAck, refuse: (error: CloudTunnelError) => void, dial: CloudTransferDial): Promise<void> {
        const open = parseCloudTransferOpen(raw);
        if (open instanceof CloudTunnelError) {
            refuse(open);
            return;
        }
        trace.open = open;
        trace.keyId = parseCloudBearer(open.headers.authorization)?.keyId;
        // Only the core's own file routes stream; an app's public api stays an envelope.
        if (!isCloudTransferRoute(open.method, open.path) || !isCloudTunnelPath(open.method, open.path)) {
            refuse(new CloudTunnelError('path-not-allowed', 'This path is not reachable through herp Cloud.'));
            return;
        }
        if (open.via === undefined && await this._consumersRefused()) {
            refuse(new CloudTunnelError('subscription-required', "The instance's herp Cloud subscription has run out."));
            return;
        }
        const target = cloudRequestTarget(open);
        const bridged = bridgeCloudBearer(open.method, target, open.headers.authorization);
        if (!bridged) {
            refuse(new CloudTunnelError('bearer-invalid', 'The request carries no Bearer api key (Authorization: Bearer <keyId>.<secret>).'));
            return;
        }
        this._ackTransfer(trace, ack, { id: open.id, accepted: true });

        let socket: WebSocket;
        try {
            socket = await dial(open.id);
        } catch {
            this._auditTransfer(trace, 502, 'failed');
            return;
        }
        const channel = new CloudTransferChannel(socket, { maxBytes: open.maxBytes, maxSeconds: open.maxSeconds, idleTimeoutMs: this._transferIdleTimeoutMs });
        const ticket = this._guard.open({ id: open.id, keyId: bridged.keyId, ...(open.via !== undefined ? { via: open.via } : {}) });
        trace.context = ticket.context;
        let injected: LightMyRequestResponse | undefined;
        let status = 0;
        let outcome: CloudAuditOutcome = 'failed';
        try {
            injected = await this._server.inject({
                method: open.method,
                url: target,
                headers: {
                    ...forwardedTransferHeaders(open),
                    authorization: bridged.authorization,
                    date: bridged.date,
                    host: CLOUD_TUNNEL_HOST,
                    [CLOUD_ENVELOPE_HEADER]: ticket.header,
                },
                ...(open.method !== 'GET' ? { payload: channel.requestBody } : {}),
                remoteAddress: CLOUD_TUNNEL_REMOTE_ADDRESS,
                payloadAsStream: true,
            });
            const head = cloudTransferHead(injected);
            if (head instanceof CloudTunnelError) {
                abandonInjectedResponse(injected);
                status = head.status;
                outcome = 'refused:instance-error';
                await channel.answer(head.status, { 'content-type': 'application/json' }, [Buffer.from(JSON.stringify(head.toBody()))]);
            } else {
                status = head.status;
                await channel.answer(head.status, head.headers, head.bodyless ? undefined : injected.stream());
                outcome = ticket.context.refusal !== undefined ? `refused:${ticket.context.refusal}` : 'answered';
            }
            await settled(injected);
        } catch {
            channel.abort();
            if (injected) {
                abandonInjectedResponse(injected);
                await settled(injected);
            }
            outcome = 'failed';
            status = status || 502;
        } finally {
            ticket.close();
            trace.bytesIn = channel.bytesIn;
            trace.bytesOut = channel.bytesOut;
            this._auditTransfer(trace, status, outcome);
        }
    }

    /** Acks a transfer once; an ack whose socket is gone is dropped. */
    private _ackTransfer(trace: ITransferTrace, ack: CloudTransferAck, answer: CloudTransferOpenAnswer): void {
        if (trace.acked) {
            return;
        }
        trace.acked = true;
        try {
            ack(answer);
        } catch {
            // The socket closed meanwhile; the relay has answered the consumer itself.
        }
    }

    private _auditTransfer(trace: ITransferTrace, status: number, outcome: CloudAuditOutcome): void {
        const open = trace.open;
        this._audit.record({
            id: trace.id,
            ...(open?.via !== undefined ? { via: open.via } : {}),
            ...(open ? { method: open.method, path: open.path } : {}),
            ...(trace.keyId !== undefined ? { keyId: trace.keyId } : {}),
            ...(trace.context?.userHid !== undefined ? { userHid: trace.context.userHid } : {}),
            status,
            ms: this._now() - trace.arrived,
            outcome,
            ...(trace.bytesIn !== undefined ? { bytesIn: trace.bytesIn } : {}),
            ...(trace.bytesOut !== undefined ? { bytesOut: trace.bytesOut } : {}),
        });
    }

    /**
     * The app and its api path for a path that starts with a public prefix, or undefined. Reserved
     * names (`api`, `apps`, ...) are never a prefix, so the core's own routes and the direct proxy
     * path never reach the lookup. A lookup that fails routes nowhere.
     */
    private async _publicRoute(path: string): Promise<{ app: ICloudPublicApp; path: string } | undefined> {
        const split = cloudAppPrefixOf(path);
        if (!this._publicApp || split === undefined || !isCloudAppPrefix(split.prefix) || !isCloudTunnelAppPath(split.rest)) {
            return undefined;
        }
        const app = await this._publicApp(split.prefix).catch((): undefined => undefined);
        return app !== undefined ? { app, path: `/apps/${app.safeName}/api${split.rest}` } : undefined;
    }

    /** Acks once and audits once; an ack whose socket is gone is dropped. */
    private _send(trace: IEnvelopeTrace, ack: CloudEnvelopeAck, response: ICloudResponse, outcome: CloudAuditOutcome): void {
        if (trace.acked) {
            return;
        }
        trace.acked = true;
        const request = trace.request;
        this._audit.record({
            id: trace.id,
            ...(request?.via !== undefined ? { via: request.via } : {}),
            ...(request ? { method: request.method, path: request.path } : {}),
            ...(trace.keyId !== undefined ? { keyId: trace.keyId } : {}),
            ...(trace.context?.userHid !== undefined ? { userHid: trace.context.userHid } : {}),
            status: response.status,
            ms: this._now() - trace.arrived,
            outcome,
        });
        try {
            ack(response);
        } catch {
            // The socket closed meanwhile; the relay has answered the consumer itself.
        }
    }

    /**
     * Whether consumer envelopes are refused for the entitlement. The state is read at most every
     * `CLOUD_ENTITLEMENT_READ_SPACING_MS`; a read that fails refuses nothing, because the relay gates
     * its ingress on the same grant. A change is logged once.
     */
    private async _consumersRefused(): Promise<boolean> {
        if (!this._entitlementState) {
            return false;
        }
        const now = this._now();
        if (this._entitlementReadAt === undefined || now - this._entitlementReadAt >= CLOUD_ENTITLEMENT_READ_SPACING_MS) {
            this._entitlementReadAt = now;
            this._entitlementRead = this._entitlementState().catch((): undefined => undefined);
        }
        const state = await this._entitlementRead;
        const refusing = state !== undefined && CLOUD_CONSUMER_REFUSING_STATES.includes(state);
        if (refusing !== this._refusingConsumers) {
            this._refusingConsumers = refusing;
            this._audit.lifecycle(refusing
                ? `The herp Cloud entitlement is ${state}: requests through the public API are refused until it is renewed.`
                : 'The herp Cloud entitlement holds again: requests through the public API are served.', refusing ? 'warning' : 'info');
        }
        return refusing;
    }
}

/** What the audit learns of a transfer as it goes. */
interface ITransferTrace {
    readonly id: string;
    readonly arrived: number;
    acked: boolean;
    open?: ICloudTransferOpen;
    keyId?: string;
    context?: ICloudEnvelopeContext;
    bytesIn?: number;
    bytesOut?: number;
}

/** A transfer's headers that reach the route: the allowlisted ones, minus those the bridge sets. */
function forwardedTransferHeaders(open: ICloudTransferOpen): Partial<Record<CloudTransferRequestHeader, string>> {
    const { authorization: _authorization, date: _date, ...rest } = open.headers;
    return rest;
}

/** How an injected request ended, for the audit: the envelope guard's refusal is the tunnel's own. */
function outcomeOf(mapped: ICloudMappedResponse['outcome'], context: ICloudEnvelopeContext): CloudAuditOutcome {
    if (mapped === 'too-large') {
        return 'too-large';
    }
    if (mapped === 'refused') {
        return 'refused:instance-error';
    }
    return context.refusal !== undefined ? `refused:${context.refusal}` : 'answered';
}

/** The consumer's headers that reach the route: the allowlisted ones, minus those the bridge sets. */
function forwardedHeaders(request: ICloudRequest): Partial<Record<CloudRequestHeader, string>> {
    const { authorization: _authorization, date: _date, ...rest } = request.headers;
    return rest;
}

/** The bytes an ack puts on the socket: its body and its JSON part. */
function ackBytes(response: ICloudResponse): number {
    return (response.body?.byteLength ?? 0) + Buffer.byteLength(JSON.stringify(response.headers)) + ACK_FRAME_BYTES;
}

/**
 * Resolves once the route has finished with its answer: the injected response closes when the
 * handler ended it, and when it was abandoned.
 */
function settled(response: LightMyRequestResponse): Promise<void> {
    const res = response.raw.res;
    if (res.destroyed) {
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        res.once('close', () => resolve());
    });
}

export default CloudEnvelopeHandler;
