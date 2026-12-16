import type { FastifyInstance } from 'fastify';
import Fastify from 'fastify';
import type { CloudConnectEntitlementState } from 'herp-core';
import type { SystemLogVariant } from 'herp-types';
import { CLOUD_TUNNEL_HOST, CLOUD_TUNNEL_LIMITS } from 'herp-core/cloud';
import type { ICloudErrorBody, ICloudResponse } from 'herp-core/cloud';
import { ManualScheduler } from '../../../../test/manualScheduler.js';
import CloudAuditLog from '../CloudAuditLog.js';
import type { ICloudAuditEntry } from '../CloudAuditLog.js';
import CloudEnvelopeHandler, { CLOUD_ENTITLEMENT_READ_SPACING_MS } from './CloudEnvelopeHandler.js';
import type { ICloudEnvelopeHandlerOptions, ICloudPublicApp } from './CloudEnvelopeHandler.js';
import CloudEnvelopeGuard, { CLOUD_ENVELOPE_HEADER, CLOUD_TUNNEL_REMOTE_ADDRESS } from './envelopeGuard.js';

/**
 * @file Spec of the envelope handler against a small REST server: parsing, the allowlist, the
 * public app prefixes, the entitlement gate, the Bearer bridge, the inject and the limits.
 */

const KEY_ID = '0123456789abcdef01234567';
const SECRET = 'aB3$%&/?!xY9zQ.w=k';
const BEARER = `Bearer ${KEY_ID}.${SECRET}`;

/** The audit as the handler fills it, kept in memory. */
class RecordingAudit extends CloudAuditLog {
    readonly entries: Array<Omit<ICloudAuditEntry, 'at'>> = [];
    readonly events: Array<{ message: string; variant: SystemLogVariant }> = [];

    public record(entry: Omit<ICloudAuditEntry, 'at'>): void {
        this.entries.push(entry);
    }

    public lifecycle(message: string, variant: SystemLogVariant): void {
        this.events.push({ message, variant });
    }
}

/** What reached the route of an injected request. */
interface ISeenRequest {
    url: string;
    ip: string;
    headers: Record<string, string | Array<string> | undefined>;
    body: string;
}

/** A gate a held route waits on until the spec opens it. */
class Gate {
    private _open!: () => void;
    readonly opened = new Promise<void>((resolve) => {
        this._open = resolve;
    });

    open(): void {
        this._open();
    }
}

function errorOf(response: ICloudResponse): ICloudErrorBody {
    return JSON.parse(Buffer.from(response.body ?? new Uint8Array()).toString('utf8')) as ICloudErrorBody;
}

/** Waits for `condition`, a little at a time, and gives up after `timeoutMs` instead of hanging the run. */
async function until(condition: () => boolean, what: string, timeoutMs: number = 5_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!condition()) {
        if (Date.now() > deadline) {
            throw new Error(`Gave up waiting for ${what}.`);
        }
        await new Promise((resolve) => setTimeout(resolve, 2));
    }
}

/**
 * The envelope pipeline against a small REST server of its own (the core's stack, with its guard
 * and auth, is cloudTunnel.e2e's): parsing, the allowlist, the entitlement gate, the Bearer bridge,
 * the inject, the answer and the limits, each envelope acked and audited exactly once.
 */
describe('CloudEnvelopeHandler', () => {
    let server: FastifyInstance;
    let seen: Array<ISeenRequest>;
    let gate: Gate;
    let scheduler: ManualScheduler;
    let audit: RecordingAudit;

    beforeAll(async () => {
        server = Fastify();
        server.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => done(null, body));
        const record = (request: { url: string; ip: string; headers: Record<string, string | Array<string> | undefined>; body?: unknown }): void => {
            seen.push({ url: request.url, ip: request.ip, headers: { ...request.headers }, body: typeof request.body === 'string' ? request.body : '' });
        };
        server.get('/api/users/info', async (request, reply) => {
            record(request);
            reply.header('set-cookie', 'session=secret').header('cache-control', 'no-store');
            return { user: 'paula' };
        });
        server.post('/api/content/:bundleName/:entityName', async (request) => {
            record(request);
            return { created: true };
        });
        server.get<{ Params: { bundleName: string; entityName: string } }>('/api/content/:bundleName/:entityName', async (request, reply) => {
            record(request);
            if (request.params.entityName === 'hold') {
                await gate.opened;
            }
            if (request.params.entityName === 'large') {
                return reply.type('application/octet-stream').send(Buffer.alloc(CLOUD_TUNNEL_LIMITS.maxBodyBytes + 1));
            }
            return { data: [], length: 0 };
        });
        server.get('/api/cloud/status', async () => ({ leaked: true }));
        // Stands in for the app proxy: it reads the envelope's mark like the guard does, so a spec
        // sees which app the handler marked.
        server.all('/apps/:app/api*', async (request) => {
            record(request);
            const admission = CloudEnvelopeGuard.getInstance().admit(request.headers[CLOUD_ENVELOPE_HEADER], request.ip);
            return { app: admission.kind === 'tunnel' ? admission.context.app : undefined };
        });
        await server.ready();
    });

    afterEach(() => {
        // A spec that failed half-way must not leave a route waiting.
        gate.open();
    });

    afterAll(async () => {
        await server.close();
    });

    beforeEach(() => {
        seen = [];
        gate = new Gate();
        scheduler = new ManualScheduler(Date.now());
        audit = new RecordingAudit({ logDir: '/nonexistent' });
    });

    function handlerWith(options: Partial<ICloudEnvelopeHandlerOptions> = {}): CloudEnvelopeHandler {
        return new CloudEnvelopeHandler({ server, audit, scheduler, now: scheduler.now, ...options });
    }

    /** Hands an envelope to the handler; `acked` resolves with its ack, `done` once its slot is free. */
    function send(handler: CloudEnvelopeHandler, envelope: unknown): { acked: Promise<ICloudResponse>; done: Promise<void> } {
        let ack!: (response: ICloudResponse) => void;
        const acked = new Promise<ICloudResponse>((resolve) => {
            ack = resolve;
        });
        const done = handler.handle(envelope, ack);
        return { acked, done };
    }

    function envelope(overrides: Record<string, unknown> = {}): Record<string, unknown> {
        return { id: `env-${Math.random().toString(36).slice(2)}`, method: 'GET', path: '/api/users/info', headers: { authorization: BEARER }, ...overrides };
    }

    it('injects an allowed request with the bridged signature in place of the Bearer, and carries the answer back', async () => {
        const handler = handlerWith();
        const request = envelope({
            path: '/api/users/info',
            query: 'a=1&b=%20x',
            headers: { authorization: BEARER, date: 'Mon, 12 Oct 2026 10:00:00 GMT', 'x-tenant': 'north', accept: 'application/json', cookie: 'x-accessToken=stolen' },
        });
        const { acked, done } = send(handler, request);
        const response = await acked;
        await done;

        expect(response).toEqual({
            id: request.id,
            status: 200,
            headers: { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' },
            body: Buffer.from('{"user":"paula"}'),
        });
        expect(seen).toHaveLength(1);
        const [reached] = seen;
        expect(reached.url).toBe('/api/users/info?a=1&b=%20x');
        expect(reached.ip).toBe(CLOUD_TUNNEL_REMOTE_ADDRESS);
        expect(reached.headers.host).toBe(CLOUD_TUNNEL_HOST);
        expect(reached.headers['x-tenant']).toBe('north');
        expect(reached.headers.cookie).toBeUndefined();
        expect(reached.headers.authorization).toMatch(/^Signature keyId="0123456789abcdef01234567",algorithm="hmac-sha256",headers="\(request-target\) host date",signature="/);
        // The consumer's date is replaced by the one the signature covers.
        expect(reached.headers.date).not.toBe('Mon, 12 Oct 2026 10:00:00 GMT');
        expect(Math.abs(Date.parse(String(reached.headers.date)) - Date.now())).toBeLessThan(5_000);
        expect(String(reached.headers[CLOUD_ENVELOPE_HEADER])).toMatch(/^[A-Za-z0-9_-]{43}\.[0-9a-f-]{36}$/);
        // The secret reaches nothing the route can read.
        expect(JSON.stringify(reached)).not.toContain(SECRET);

        expect(audit.entries).toEqual([{ id: request.id, method: 'GET', path: '/api/users/info', keyId: KEY_ID, status: 200, ms: 0, outcome: 'answered' }]);
        expect(handler.inFlight).toBe(0);
        expect(CloudEnvelopeGuard.getInstance().openCount).toBe(0);
    });

    it('passes a body through byte for byte', async () => {
        const handler = handlerWith();
        const { acked } = send(handler, envelope({ method: 'POST', path: '/api/content/his/order', headers: { authorization: BEARER, 'content-type': 'application/json' }, body: Buffer.from('{"title":"ä"}') }));
        expect((await acked).status).toBe(200);
        expect(seen[0].body).toBe('{"title":"ä"}');
    });

    it.each([
        ['a malformed envelope', { id: 'bad', method: 'HEAD', path: '/api/users/info', headers: {} }, 400, 'envelope-invalid'],
        ['a body above the limit', { method: 'POST', path: '/api/content/his/order', body: Buffer.alloc(CLOUD_TUNNEL_LIMITS.maxBodyBytes + 1) }, 413, 'payload-too-large'],
        ['a path off the allowlist', { path: '/api/cloud/status' }, 404, 'path-not-allowed'],
        ['an encoded slash', { path: '/api/content/his/a%2Fb' }, 404, 'path-not-allowed'],
        ['no Bearer', { headers: {} }, 401, 'bearer-invalid'],
        ['a session token', { headers: { authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJpZCI6IngifQ.c2ln' } }, 401, 'bearer-invalid'],
        ['a finished signature', { headers: { authorization: `Signature keyId="${KEY_ID}",algorithm="hmac-sha256",signature="AAAA"` } }, 401, 'bearer-invalid'],
    ])('refuses %s before the inject', async (_label, overrides, status, code) => {
        const handler = handlerWith();
        const { acked, done } = send(handler, envelope(overrides));
        const response = await acked;
        await done;
        expect(response.status).toBe(status);
        expect(response.headers['content-type']).toBe('application/json; charset=utf-8');
        expect(errorOf(response).code).toBe(code);
        expect(seen).toHaveLength(0);
        expect(audit.entries).toHaveLength(1);
        expect(audit.entries[0]).toMatchObject({ status, outcome: `refused:${code}` });
        expect(audit.entries[0].userHid).toBeUndefined();
        // The key an envelope names is audited as soon as the envelope parses, refused or not.
        expect(audit.entries[0].keyId).toBe(code === 'path-not-allowed' ? KEY_ID : undefined);
    });

    it('echoes the id of a refused envelope, or none when it has no usable one', async () => {
        const handler = handlerWith();
        expect((await send(handler, { id: 'kept', method: 'TRACE' }).acked).id).toBe('kept');
        expect((await send(handler, 'not an envelope').acked).id).toBe('');
    });

    describe('the entitlement gate', () => {
        it.each<[CloudConnectEntitlementState, number]>([
            ['valid', 200],
            ['grace', 200],
            ['none', 200],
            ['expired', 402],
            ['invalid', 402],
        ])('answers a consumer %s with %i', async (state, status) => {
            const handler = handlerWith({ entitlementState: async () => state });
            const response = await send(handler, envelope()).acked;
            expect(response.status).toBe(status);
            if (status === 402) {
                expect(errorOf(response).code).toBe('subscription-required');
                expect(seen).toHaveLength(0);
            }
        });

        it('lets a central service through after the grace, and refuses consumers only', async () => {
            const handler = handlerWith({ entitlementState: async () => 'expired' });
            expect((await send(handler, envelope({ via: 'cloud.herp.app' })).acked).status).toBe(200);
            expect((await send(handler, envelope()).acked).status).toBe(402);
            expect(audit.entries.map((entry) => [entry.via, entry.outcome])).toEqual([['cloud.herp.app', 'answered'], [undefined, 'refused:subscription-required']]);
        });

        it('reads the state at most every few seconds, logs each change once, and refuses nothing on a failed read', async () => {
            let state: CloudConnectEntitlementState = 'grace';
            let reads = 0;
            let failing = false;
            const handler = handlerWith({
                entitlementState: async () => {
                    reads++;
                    if (failing) {
                        throw new Error('database gone');
                    }
                    return state;
                },
            });
            expect((await send(handler, envelope()).acked).status).toBe(200);
            state = 'expired';
            expect((await send(handler, envelope()).acked).status).toBe(200);
            expect(reads).toBe(1);

            scheduler.advance(CLOUD_ENTITLEMENT_READ_SPACING_MS);
            expect((await send(handler, envelope()).acked).status).toBe(402);
            expect((await send(handler, envelope()).acked).status).toBe(402);
            expect(reads).toBe(2);

            failing = true;
            scheduler.advance(CLOUD_ENTITLEMENT_READ_SPACING_MS);
            expect((await send(handler, envelope()).acked).status).toBe(200);

            expect(audit.events.map((event) => event.variant)).toEqual(['warning', 'info']);
            expect(audit.events[0].message).toContain('expired');
        });
    });

    describe('public app prefixes', () => {
        const gateway: ICloudPublicApp = { safeName: 'gateway', entitled: true };
        const publicApp = async (prefix: string): Promise<ICloudPublicApp | undefined> => {
            lookedUp.push(prefix);
            return { shop: gateway, blog: { safeName: 'blog', entitled: false } }[prefix];
        };
        let lookedUp: Array<string>;
        beforeEach(() => {
            lookedUp = [];
        });

        it('routes /<prefix>/<path> to the api of the app that holds the prefix, signed for that target', async () => {
            const handler = handlerWith({ publicApp });
            const request = envelope({ method: 'POST', path: '/shop/orders/42', query: 'x=1', headers: { authorization: BEARER, 'content-type': 'application/json' }, body: Buffer.from('{}') });
            const response = await send(handler, request).acked;

            expect(response.status).toBe(200);
            expect(JSON.parse(Buffer.from(response.body ?? new Uint8Array()).toString('utf8'))).toEqual({ app: 'gateway' });
            expect(seen.map((reached) => reached.url)).toEqual(['/apps/gateway/api/orders/42?x=1']);
            expect(seen[0].headers.authorization).toMatch(/^Signature keyId="0123456789abcdef01234567"/);
            // The audit keeps the path the consumer asked for.
            expect(audit.entries[0]).toMatchObject({ method: 'POST', path: '/shop/orders/42', outcome: 'answered' });
        });

        it('routes the bare prefix to the root of the app api', async () => {
            await send(handlerWith({ publicApp }), envelope({ path: '/shop' })).acked;
            expect(seen.map((reached) => reached.url)).toEqual(['/apps/gateway/api']);
        });

        it.each([
            ['an unknown prefix', '/nope/orders', 404, 'path-not-allowed'],
            ['the app proxy itself', '/apps/gateway/api/orders', 404, 'path-not-allowed'],
            ['a reserved prefix', '/docs/orders', 404, 'path-not-allowed'],
            ['an encoded slash after the prefix', '/shop/a%2Fb', 404, 'path-not-allowed'],
            ['a dot segment after the prefix', '/shop/../api/users/info', 400, 'envelope-invalid'],
            ['an app the subscription does not cover', '/blog/posts', 402, 'subscription-required'],
        ])('refuses %s', async (_label, path, status, code) => {
            const response = await send(handlerWith({ publicApp }), envelope({ path })).acked;
            expect(response.status).toBe(status);
            expect(errorOf(response).code).toBe(code);
            expect(seen).toHaveLength(0);
        });

        it('asks for no app on core paths and reserved prefixes', async () => {
            const handler = handlerWith({ publicApp });
            await send(handler, envelope({ path: '/api/users/info' })).acked;
            await send(handler, envelope({ path: '/apps/gateway/api/orders' })).acked;
            expect(lookedUp).toEqual([]);
        });

        it('reaches no app without a lookup', async () => {
            const response = await send(handlerWith(), envelope({ path: '/shop/orders' })).acked;
            expect(errorOf(response).code).toBe('path-not-allowed');
        });
    });

    describe('limits', () => {
        it(`holds a slot until the route has finished, also after its answer was given up at ${CLOUD_TUNNEL_LIMITS.requestTimeoutMs} ms`, async () => {
            const handler = handlerWith();
            const held = Array.from({ length: CLOUD_TUNNEL_LIMITS.maxInFlight }, () => send(handler, envelope({ path: '/api/content/his/hold' })));
            await until(() => seen.length === CLOUD_TUNNEL_LIMITS.maxInFlight, 'the held requests to reach their route');
            expect(handler.inFlight).toBe(CLOUD_TUNNEL_LIMITS.maxInFlight);

            const busy = await send(handler, envelope()).acked;
            expect(busy.status).toBe(503);
            expect(busy.headers['retry-after']).toBe('1');
            expect(errorOf(busy).code).toBe('instance-busy');

            expect(scheduler.pendingDelays().every((delay) => delay === CLOUD_TUNNEL_LIMITS.requestTimeoutMs)).toBe(true);
            scheduler.advance(CLOUD_TUNNEL_LIMITS.requestTimeoutMs);
            const timedOut = await Promise.all(held.map((entry) => entry.acked));
            expect(timedOut.every((response) => response.status === 504 && errorOf(response).code === 'instance-timeout')).toBe(true);

            // Answered, but still running: the slots stay taken.
            expect(handler.inFlight).toBe(CLOUD_TUNNEL_LIMITS.maxInFlight);
            expect((await send(handler, envelope()).acked).status).toBe(503);

            gate.open();
            await Promise.all(held.map((entry) => entry.done));
            expect(handler.inFlight).toBe(0);
            const after = send(handler, envelope());
            expect((await after.acked).status).toBe(200);
            await after.done;

            const outcomes = audit.entries.map((entry) => entry.outcome);
            expect(outcomes.filter((outcome) => outcome === 'timeout')).toHaveLength(CLOUD_TUNNEL_LIMITS.maxInFlight);
            expect(outcomes.filter((outcome) => outcome === 'refused:instance-busy')).toHaveLength(2);
            // One line per envelope: a late answer adds none.
            expect(audit.entries).toHaveLength(CLOUD_TUNNEL_LIMITS.maxInFlight + 3);
            expect(CloudEnvelopeGuard.getInstance().openCount).toBe(0);
        });

        it('answers response-too-large for an answer above 1 MiB, which has run', async () => {
            const handler = handlerWith();
            const { acked, done } = send(handler, envelope({ path: '/api/content/his/large' }));
            const response = await acked;
            await done;
            expect(response.status).toBe(502);
            expect(errorOf(response).code).toBe('response-too-large');
            expect(seen).toHaveLength(1);
            expect(audit.entries[0]).toMatchObject({ status: 502, outcome: 'too-large' });
        });

        it('slows large answers down with instance-busy before the byte budget runs dry, and serves again once it refilled', async () => {
            const maxBodyBytes = 1024;
            const handler = handlerWith({ maxBodyBytes, byteBudget: { capacityBytes: 2 * maxBodyBytes, refillBytesPerSecond: maxBodyBytes } });
            const first = send(handler, envelope({ path: '/api/content/his/hold' }));
            const second = send(handler, envelope({ path: '/api/content/his/hold' }));
            await until(() => seen.length === 2, 'the held requests to reach their route');
            const refused = await send(handler, envelope()).acked;
            expect(refused.status).toBe(503);
            expect(errorOf(refused).code).toBe('instance-busy');
            expect(refused.headers['retry-after']).toBe('1');

            gate.open();
            await Promise.all([first.done, second.done]);
            // What the two did not send came back.
            expect((await send(handler, envelope()).acked).status).toBe(200);
        });

        it('answers internal-error when the inject itself fails, and frees the slot', async () => {
            const failing = { inject: () => Promise.reject(new Error('stack torn down')) } as unknown as FastifyInstance;
            const handler = handlerWith({ server: failing });
            const { acked, done } = send(handler, envelope());
            const response = await acked;
            await done;
            expect(response.status).toBe(500);
            expect(errorOf(response).code).toBe('internal-error');
            expect(audit.entries[0].outcome).toBe('failed');
            expect(handler.inFlight).toBe(0);
            expect(CloudEnvelopeGuard.getInstance().openCount).toBe(0);
        });

        it('survives an ack whose socket is gone', async () => {
            const handler = handlerWith();
            await expect(handler.handle(envelope(), () => {
                throw new Error('socket closed');
            })).resolves.toBeUndefined();
            expect(audit.entries).toHaveLength(1);
        });
    });
});
