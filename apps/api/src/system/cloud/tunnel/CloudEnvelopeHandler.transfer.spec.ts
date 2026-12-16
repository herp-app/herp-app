import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import Fastify from 'fastify';
import WebSocket, { WebSocketServer } from 'ws';
import type { CloudConnectEntitlementState } from 'herp-core';
import type { SystemLogVariant } from 'herp-types';
import { CLOUD_TRANSFER_CHUNK_BYTES, CLOUD_TUNNEL_HOST, parseCloudTransferControl } from 'herp-core/cloud';
import type { CloudTransferControl, CloudTransferOpenAnswer, ICloudErrorBody, ICloudResponse } from 'herp-core/cloud';
import { ManualScheduler } from '../../../../test/manualScheduler.js';
import CloudAuditLog from '../CloudAuditLog.js';
import type { ICloudAuditEntry } from '../CloudAuditLog.js';
import CloudEnvelopeHandler from './CloudEnvelopeHandler.js';
import type { ICloudEnvelopeHandlerOptions } from './CloudEnvelopeHandler.js';
import CloudEnvelopeGuard, { CLOUD_ENVELOPE_HEADER, CLOUD_TUNNEL_REMOTE_ADDRESS } from './envelopeGuard.js';

/**
 * @file Spec of the envelope handler's transfers against a small REST server and a stand-in relay:
 * the same checks as an envelope (transfer route on the allowlist, entitlement, Bearer bridge), the
 * ack, the dial, the request body streamed into the route and the route's answer streamed back, the
 * cap on open transfers, and one audit line per transfer with its bytes.
 */

const KEY_ID = '0123456789abcdef01234567';
const BEARER = `Bearer ${KEY_ID}.secret`;
const MIB = 1024 * 1024;

class RecordingAudit extends CloudAuditLog {
    readonly entries: Array<Omit<ICloudAuditEntry, 'at'>> = [];

    public record(entry: Omit<ICloudAuditEntry, 'at'>): void {
        this.entries.push(entry);
    }

    public lifecycle(_message: string, _variant: SystemLogVariant): void {
        // Not looked at here.
    }
}

/** What reached a route. */
interface ISeen {
    url: string;
    ip: string;
    headers: Record<string, string | Array<string> | undefined>;
    bodySha256?: string;
    bodyBytes?: number;
}

/** The stand-in relay's side of one transfer socket. */
interface IRelaySide {
    controls: Array<CloudTransferControl | undefined>;
    body: Array<Buffer>;
    closed: Promise<number>;
}

function sha256(bytes: Buffer): string {
    return createHash('sha256').update(bytes).digest('hex');
}

function sendAsync(socket: WebSocket, data: Buffer | string): Promise<void> {
    return new Promise((resolve, reject) => {
        socket.send(data, (error) => (error ? reject(error) : resolve()));
    });
}

function errorOf(answer: CloudTransferOpenAnswer): ICloudErrorBody {
    const response = answer as ICloudResponse;
    return JSON.parse(Buffer.from(response.body ?? new Uint8Array()).toString('utf8')) as ICloudErrorBody;
}

describe('CloudEnvelopeHandler transfers', () => {
    let server: FastifyInstance;
    let relay: WebSocketServer;
    let relayUrl: string;
    let seen: Array<ISeen>;
    let scheduler: ManualScheduler;
    let audit: RecordingAudit;
    /** The body the stand-in relay sends on the next socket. */
    let nextBody: Buffer;
    let sides: Array<IRelaySide>;

    beforeAll(async () => {
        server = Fastify();
        server.addContentTypeParser('*', (_request, payload, done) => done(null, payload));
        server.post('/api/assets', async (request) => {
            const chunks: Array<Buffer> = [];
            for await (const chunk of request.body as Readable) {
                chunks.push(chunk as Buffer);
            }
            const body = Buffer.concat(chunks);
            seen.push({ url: request.url, ip: request.ip, headers: { ...request.headers }, bodySha256: sha256(body), bodyBytes: body.byteLength });
            return { stored: body.byteLength };
        });
        server.get<{ Params: { id: string } }>('/api/assets/:id/blob', async (request, reply) => {
            seen.push({ url: request.url, ip: request.ip, headers: { ...request.headers } });
            const size = Number(request.params.id);
            return reply.type('application/pdf').header('content-length', String(size)).header('accept-ranges', 'bytes').header('set-cookie', 'x=1')
                .send(Readable.from([randomBytes(size)]));
        });
        server.get('/api/users/info', async () => ({ user: 'paula' }));
        await server.ready();

        relay = new WebSocketServer({ port: 0, host: '127.0.0.1' });
        await new Promise<void>((resolve) => relay.once('listening', () => resolve()));
        relayUrl = `ws://127.0.0.1:${(relay.address() as AddressInfo).port}`;
        relay.on('connection', (socket) => {
            const side: IRelaySide = { controls: [], body: [], closed: new Promise((resolve) => socket.once('close', (code) => resolve(code))) };
            sides.push(side);
            socket.on('message', (data, isBinary) => {
                const bytes = data as Buffer;
                if (isBinary) {
                    side.body.push(bytes);
                    return;
                }
                const control = parseCloudTransferControl(bytes.toString('utf8'));
                side.controls.push(control);
                if (control?.type === 'end') {
                    socket.close(1000);
                }
            });
            void (async () => {
                for (let offset = 0; offset < nextBody.byteLength; offset += CLOUD_TRANSFER_CHUNK_BYTES) {
                    await sendAsync(socket, nextBody.subarray(offset, offset + CLOUD_TRANSFER_CHUNK_BYTES));
                }
                await sendAsync(socket, JSON.stringify({ type: 'end' }));
            })().catch(() => undefined);
        });
    });

    afterAll(async () => {
        await server.close();
        await new Promise<void>((resolve) => relay.close(() => resolve()));
    });

    beforeEach(() => {
        seen = [];
        sides = [];
        nextBody = Buffer.alloc(0);
        scheduler = new ManualScheduler(Date.now());
        audit = new RecordingAudit({ logDir: '/nonexistent' });
    });

    function handlerWith(options: Partial<ICloudEnvelopeHandlerOptions> = {}): CloudEnvelopeHandler {
        return new CloudEnvelopeHandler({ server, audit, scheduler, now: scheduler.now, ...options });
    }

    const dialled: Array<string> = [];
    const dial = (id: string): Promise<WebSocket> => {
        dialled.push(id);
        const socket = new WebSocket(`${relayUrl}/transfer/${id}`, { perMessageDeflate: false });
        return new Promise((resolve, reject) => {
            socket.once('open', () => resolve(socket));
            socket.once('error', reject);
        });
    };

    function transfer(overrides: Record<string, unknown> = {}): Record<string, unknown> {
        return {
            id: randomBytes(16).toString('base64url'),
            method: 'POST',
            path: '/api/assets',
            headers: { authorization: BEARER, 'content-type': 'application/octet-stream' },
            maxBytes: 64 * MIB,
            maxSeconds: 600,
            ...overrides,
        };
    }

    /** Hands a transfer to the handler; `acked` resolves with its ack, `done` once it has ended. */
    function send(handler: CloudEnvelopeHandler, raw: unknown, dialer = dial): { acked: Promise<CloudTransferOpenAnswer>; done: Promise<void> } {
        let ack!: (answer: CloudTransferOpenAnswer) => void;
        const acked = new Promise<CloudTransferOpenAnswer>((resolve) => {
            ack = resolve;
        });
        return { acked, done: handler.handleTransfer(raw, ack, dialer) };
    }

    it('accepts an upload, streams its body into the route and its answer back', async () => {
        const handler = handlerWith();
        nextBody = randomBytes(3 * MIB + 7);
        const raw = transfer({ query: 'folder=x', headers: { authorization: BEARER, 'content-type': 'application/octet-stream', 'content-length': String(nextBody.byteLength), cookie: 'a=b' } });
        const { acked, done } = send(handler, raw);
        expect(await acked).toEqual({ id: raw.id, accepted: true });
        await done;
        expect(dialled.at(-1)).toBe(raw.id);

        expect(seen).toHaveLength(1);
        const [reached] = seen;
        expect(reached.bodySha256).toBe(sha256(nextBody));
        expect(reached.url).toBe('/api/assets?folder=x');
        expect(reached.ip).toBe(CLOUD_TUNNEL_REMOTE_ADDRESS);
        expect(reached.headers.host).toBe(CLOUD_TUNNEL_HOST);
        expect(reached.headers['content-length']).toBe(String(nextBody.byteLength));
        expect(reached.headers.cookie).toBeUndefined();
        expect(String(reached.headers.authorization)).toMatch(/^Signature keyId="0123456789abcdef01234567"/);
        expect(String(reached.headers[CLOUD_ENVELOPE_HEADER])).toMatch(/^[A-Za-z0-9_-]{43}\./);

        const side = sides.at(-1)!;
        await side.closed;
        expect(side.controls[0]).toEqual({ type: 'head', status: 200, headers: expect.objectContaining({ 'content-type': 'application/json; charset=utf-8' }) });
        expect(Buffer.concat(side.body).toString()).toBe(JSON.stringify({ stored: nextBody.byteLength }));
        expect(side.controls.at(-1)).toEqual({ type: 'end' });

        expect(audit.entries).toEqual([expect.objectContaining({ id: raw.id, method: 'POST', path: '/api/assets', keyId: KEY_ID, status: 200, outcome: 'answered', bytesIn: nextBody.byteLength })]);
        expect(handler.transfersOpen).toBe(0);
        expect(CloudEnvelopeGuard.getInstance().openCount).toBe(0);
    });

    it('streams a large download back with its length, never a cookie', async () => {
        const handler = handlerWith();
        const raw = transfer({ method: 'GET', path: `/api/assets/${5 * MIB}/blob`, headers: { authorization: BEARER, range: 'bytes=0-' } });
        const { acked, done } = send(handler, raw);
        expect(await acked).toEqual({ id: raw.id, accepted: true });
        await done;
        expect(seen[0].headers.range).toBe('bytes=0-');
        const side = sides.at(-1)!;
        await side.closed;
        expect(side.controls[0]).toEqual({ type: 'head', status: 200, headers: { 'content-type': 'application/pdf', 'content-length': String(5 * MIB), 'accept-ranges': 'bytes' } });
        expect(Buffer.concat(side.body).byteLength).toBe(5 * MIB);
        expect(side.body.every((chunk) => chunk.byteLength <= CLOUD_TRANSFER_CHUNK_BYTES)).toBe(true);
        expect(audit.entries[0]).toEqual(expect.objectContaining({ status: 200, outcome: 'answered', bytesOut: 5 * MIB }));
    });

    it.each([
        ['a malformed transfer', { id: 'short' }, 400, 'envelope-invalid'],
        ['a route that is no transfer route', { method: 'GET', path: '/api/users/info' }, 404, 'path-not-allowed'],
        ['a missing Bearer', { headers: { 'content-type': 'application/octet-stream' } }, 401, 'bearer-invalid'],
    ])('refuses %s without dialing', async (_label, overrides, status, code) => {
        const handler = handlerWith();
        const count = dialled.length;
        const { acked, done } = send(handler, transfer(overrides));
        const answer = await acked;
        await done;
        expect((answer as ICloudResponse).status).toBe(status);
        expect(errorOf(answer).code).toBe(code);
        expect(dialled.length).toBe(count);
        expect(audit.entries[0].outcome).toBe(`refused:${code}`);
    });

    it('refuses consumers once the entitlement has expired', async () => {
        const state: CloudConnectEntitlementState = 'expired';
        const handler = handlerWith({ entitlementState: async () => state });
        const { acked } = send(handler, transfer());
        expect(errorOf(await acked).code).toBe('subscription-required');
    });

    it('refuses a transfer above its cap of open transfers', async () => {
        const handler = handlerWith({ maxTransfers: 1 });
        let release!: () => void;
        const held = new Promise<void>((resolve) => {
            release = resolve;
        });
        const slowDial = async (id: string): Promise<WebSocket> => {
            await held;
            return dial(id);
        };
        const first = send(handler, transfer({ method: 'GET', path: '/api/assets/10/blob' }), slowDial);
        expect(await first.acked).toEqual(expect.objectContaining({ accepted: true }));
        const second = send(handler, transfer());
        expect(errorOf(await second.acked).code).toBe('instance-busy');
        release();
        await first.done;
        expect(handler.transfersOpen).toBe(0);
    });

    it('audits a transfer whose socket cannot be dialled as failed', async () => {
        const handler = handlerWith();
        const { acked, done } = send(handler, transfer(), () => Promise.reject(new Error('refused')));
        expect(await acked).toEqual(expect.objectContaining({ accepted: true }));
        await done;
        expect(seen).toHaveLength(0);
        expect(audit.entries[0]).toEqual(expect.objectContaining({ outcome: 'failed', status: 502 }));
        expect(handler.transfersOpen).toBe(0);
    });
});
