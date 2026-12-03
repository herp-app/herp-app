import { jest } from '@jest/globals';
import Fastify from 'fastify';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Agent, type Dispatcher } from 'undici';
import type { AppUpstream } from './appProxy.js';
import type User from '../../../system/user/User.js';

/**
 * @file The app proxy over a fake app that echoes what it received: per-request lookup (an app
 * installed or moved after boot), the core credentials it never forwards (login cookies, bearer
 * tokens, an app's signature, client-sent caller and user-token headers), the caller header, and the
 * user token minted for exactly the routed record — on the api kind only, capped by the token a
 * delegated request came with — and the ui kind refusing writes and the app's core routes (the
 * SDK's `/install/docs` too, while an app's own `/docs` passes). A
 * request herp Cloud routed by an app's public prefix tells the app that prefix as its own. An
 * answer an app writes in pieces (a server-sent event stream) passes piece by piece. A caller
 * that goes away ends the proxy's request to the app, without a failure in the log, and one that
 * left before the proxy started never reaches the app, while an app that cannot be reached is
 * still logged. Through `fastify.inject` (the herp Cloud tunnel) a request that finished normally
 * leaves the caller's signal alone, while an answer the tunnel gives up still ends the request to
 * the app.
 */

/** What the proxy wrote to the system log. */
const logged: Array<{ message: string; variant?: string }> = [];

// The proxy's error path logs through the system log service, which needs the whole
// system up; the fake keeps the entries, and the import alone must not boot anything.
jest.unstable_mockModule('../../../system/systemLogMessages/SystemLogMessageService.js', () => ({
    default: { getInstance: () => ({ log: (entry: { message: string; variant?: string }) => { logged.push(entry); } }) },
}));
jest.unstable_mockModule('../../../system/apps/AppService.js', () => ({
    default: { getInstance: () => ({ getApps: () => ({ data: [], length: 0 }) }) },
}));
// The specs mint through a fake (the third argument); the real minter needs the app records.
jest.unstable_mockModule('../../../system/apps/delegation/userDelegation.js', () => ({
    mintUserToken: () => undefined,
    PROXY_USER_TOKEN_TTL_SECONDS: 120,
}));

const { pluginServiceProxy, withoutCoreCredentials } = await import('./appProxy.js');

const ORDERS_HID = 'App.aaaaaaaaaaaaaaaaaaaaaaaa';
const WEBDAV_HID = 'App.bbbbbbbbbbbbbbbbbbbbbbbb';
const BACKUP_HID = 'App.cccccccccccccccccccccccc';
const MAIL_HID = 'App.dddddddddddddddddddddddd';
const PDF_HID = 'App.6aec6d2a2593b058f84476b5';
/** The app a delegated request in these specs comes from. */
const CALLING_APP_HID = 'App.eeeeeeeeeeeeeeeeeeeeeeee';
const ALICE = 'Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa';

/** A fake app: answers every request with the path it received. */
function startApp(): Promise<{ port: number; close: () => Promise<void> }> {
    return new Promise((resolve) => {
        const server = http.createServer((req, res) => {
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({
                path: req.url,
                prefix: req.headers['x-forwarded-prefix'] ?? null,
                caller: req.headers['x-herp-caller'] ?? null,
                ...(req.headers.cookie ? { cookie: req.headers.cookie } : {}),
                ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}),
                ...(req.headers['x-herp-user-token'] ? { userToken: req.headers['x-herp-user-token'] } : {}),
            }));
        });
        server.listen(0, '127.0.0.1', () => {
            const { port } = server.address() as AddressInfo;
            resolve({ port, close: () => new Promise((done) => server.close(() => done())) });
        });
    });
}

describe('app proxy', () => {
    const apps = new Map<string, AppUpstream>();
    /** Records whose operator granted actAsUser: the fake minter answers only for these. */
    const granted = new Set<string>();
    /** Every call of the fake minter: the routed record, the user, and the cap. */
    const minted: Array<[string, User | undefined, number | undefined]> = [];
    const fastify = Fastify();
    let app: Awaited<ReturnType<typeof startApp>>;

    beforeAll(async () => {
        app = await startApp();
        // Stands in for the api's authentication, which sets the verified user on the request —
        // and, for a delegated request, the credential with its token's expiry.
        fastify.addHook('onRequest', (request, _reply, done) => {
            const hid = request.headers['x-test-user'];
            if (typeof hid === 'string') { request.User = { _hid: hid } as unknown as User; }
            const delegatedExpiry = request.headers['x-test-delegated-exp'];
            if (typeof delegatedExpiry === 'string') {
                request.credential = { kind: 'delegated', app: CALLING_APP_HID, expiresAt: Number(delegatedExpiry) };
            }
            // Stands in for the cloud envelope guard, which marks a request a public prefix routed.
            const envelopeApp = request.headers['x-test-envelope-app'];
            if (typeof envelopeApp === 'string') { request.cloudEnvelope = { id: 'envelope', keyId: 'key', app: envelopeApp }; }
            done();
        });
        // Like mintUserToken: nothing without a user or for a record without the grant.
        const mintToken = (hid: string, user: User | undefined, notAfter: number | undefined): string | undefined => {
            minted.push([hid, user, notAfter]);
            return user && granted.has(hid) ? `token-${hid}` : undefined;
        };
        pluginServiceProxy(fastify, (safeName) => apps.get(safeName), mintToken);
        await fastify.ready();
    });

    beforeEach(() => {
        granted.clear();
        minted.length = 0;
    });

    afterAll(async () => {
        await fastify.close();
        await app.close();
    });

    it('reaches an app that was installed after the api came up, ui and api alike', async () => {
        apps.set('ordermanagement-herp-app', { hid: ORDERS_HID, name: 'ordermanagement.herp.app', host: '127.0.0.1', port: app.port });

        const ui = await fastify.inject({ method: 'GET', url: '/apps/ordermanagement-herp-app/ui/widgets/widgets.js?v=0.1.3' });
        expect(ui.statusCode).toBe(200);
        expect(ui.json()).toEqual({ path: '/widgets/widgets.js?v=0.1.3', prefix: '/apps/ordermanagement-herp-app/ui', caller: null });

        const api = await fastify.inject({ method: 'POST', url: '/apps/ordermanagement-herp-app/api/price-provider', payload: { probe: true } });
        expect(api.statusCode).toBe(200);
        expect(api.json()).toEqual({ path: '/api/price-provider', prefix: '/apps/ordermanagement-herp-app/api', caller: null });
    });

    it('tells the app its public prefix on a request herp Cloud routed to it, and its proxy path otherwise', async () => {
        apps.set('gateway-herp-app', { hid: ORDERS_HID, name: 'gateway.herp.app', host: '127.0.0.1', port: app.port, publicApiPrefix: 'shop' });
        const routed = await fastify.inject({ method: 'GET', url: '/apps/gateway-herp-app/api/orders', headers: { 'x-test-envelope-app': 'gateway-herp-app' } });
        expect(routed.json()).toMatchObject({ path: '/api/orders', prefix: '/shop' });
        const local = await fastify.inject({ method: 'GET', url: '/apps/gateway-herp-app/api/orders' });
        expect(local.json()).toMatchObject({ prefix: '/apps/gateway-herp-app/api' });
    });

    it('forwards the authenticated user under its own header and drops what a client claimed', async () => {
        apps.set('ordermanagement-herp-app', { hid: ORDERS_HID, name: 'ordermanagement.herp.app', host: '127.0.0.1', port: app.port });
        const claimed = await fastify.inject({ method: 'POST', url: '/apps/ordermanagement-herp-app/api/price-provider', headers: { 'x-herp-caller': 'Content__system__users.ffffffffffffffffffffffff' } });
        expect(claimed.json().caller).toBeNull();

        const withUser = await fastify.inject({ method: 'POST', url: '/apps/ordermanagement-herp-app/api/price-provider', headers: { 'x-test-user': 'Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa' } });
        expect(withUser.json().caller).toBe('Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa');
    });

    it('keeps the user\'s core credentials from the app: no login cookie, no bearer token', async () => {
        apps.set('ordermanagement-herp-app', { hid: ORDERS_HID, name: 'ordermanagement.herp.app', host: '127.0.0.1', port: app.port });
        const response = await fastify.inject({
            method: 'GET',
            url: '/apps/ordermanagement-herp-app/api/orders',
            headers: {
                authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.e30.signature',
                cookie: 'x-refreshToken=refresh; app-session=own; x-accessToken=access',
            },
        });
        expect(response.json().cookie).toBe('app-session=own');
        expect(response.json().authorization).toBeUndefined();

        const onlyCore = await fastify.inject({ method: 'GET', url: '/apps/ordermanagement-herp-app/ui/index.html', headers: { cookie: 'x-refreshToken=refresh' } });
        expect(onlyCore.json().cookie).toBeUndefined();
    });

    it('passes an authorization the app checks itself, such as Basic', async () => {
        apps.set('webdav-herp-app', { hid: WEBDAV_HID, name: 'webdav.herp.app', host: '127.0.0.1', port: app.port });
        const response = await fastify.inject({ method: 'GET', url: '/apps/webdav-herp-app/api/files', headers: { authorization: 'Basic dXNlcjprZXk=' } });
        expect(response.json().authorization).toBe('Basic dXNlcjprZXk=');
    });

    it('answers 404 for an app the core does not know', async () => {
        const response = await fastify.inject({ method: 'GET', url: '/apps/nobody/ui/widgets.js' });
        expect(response.statusCode).toBe(404);
    });

    it('answers 503 for an app record without a running instance', async () => {
        apps.set('backup-herp-app', { hid: BACKUP_HID, name: 'backup.herp.app' });
        const response = await fastify.inject({ method: 'GET', url: '/apps/backup-herp-app/api/status' });
        expect(response.statusCode).toBe(503);
    });

    it('lets the ui only read: any other method answers 405', async () => {
        apps.set('pdf-herp-app', { hid: PDF_HID, name: 'pdf.herp.app', host: '127.0.0.1', port: app.port });
        for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
            const response = await fastify.inject({ method, url: '/apps/pdf-herp-app/ui/widgets/widgets.js', payload: {} });
            expect(response.statusCode).toBe(405);
        }
        const head = await fastify.inject({ method: 'HEAD', url: '/apps/pdf-herp-app/ui/widgets/widgets.js' });
        expect(head.statusCode).toBe(200);
    });

    it('never reaches the routes an app serves the core through the ui', async () => {
        apps.set('pdf-herp-app', { hid: PDF_HID, name: 'pdf.herp.app', host: '127.0.0.1', port: app.port, corePaths: ['/sync/all', '/render/createPdf'] });
        const blocked = [
            '/install',
            '/api/preview',
            '/api',
            '/nodes/createPdf',
            '/files/abc',
            '/sync/all',
            '/render/createPdf',
            // The same paths spelled so a plain prefix check would miss them.
            '/INSTALL',
            '//install',
            '/widgets/../install',
            '/widgets/%2e%2e/install',
            '/%69nstall',
            '/widgets%2F..%2Finstall',
            '/widgets\\..\\install',
            '/install?x=1',
        ];
        for (const path of blocked) {
            const response = await fastify.inject({ method: 'GET', url: `/apps/pdf-herp-app/ui${path}` });
            expect({ path, status: response.statusCode }).toEqual({ path, status: 404 });
        }
        const page = await fastify.inject({ method: 'GET', url: '/apps/pdf-herp-app/ui/installer.html' });
        expect(page.statusCode).toBe(200);
    });

    // The SDK answers the core its readme and docs under /install/docs, so the ui never reaches
    // them. An app's own /docs page (the gateway app has one) stays reachable.
    it('keeps the docs the SDK answers the core off the ui, and lets the app\'s own /docs through', async () => {
        apps.set('pdf-herp-app', { hid: PDF_HID, name: 'pdf.herp.app', host: '127.0.0.1', port: app.port });

        const sdkDocs = await fastify.inject({ method: 'GET', url: '/apps/pdf-herp-app/ui/install/docs' });
        expect(sdkDocs.statusCode).toBe(404);

        const ownDocs = await fastify.inject({ method: 'GET', url: '/apps/pdf-herp-app/ui/docs' });
        expect(ownDocs.statusCode).toBe(200);
        expect(ownDocs.json().path).toBe('/docs');
    });

    it('keeps the api kind under the app\'s /api', async () => {
        apps.set('pdf-herp-app', { hid: PDF_HID, name: 'pdf.herp.app', host: '127.0.0.1', port: app.port });
        for (const path of ['/../install', '/%2e%2e/install', '/x/../../nodes/createPdf']) {
            const response = await fastify.inject({ method: 'POST', url: `/apps/pdf-herp-app/api${path}`, payload: {} });
            expect({ path, status: response.statusCode }).toEqual({ path, status: 404 });
        }
    });

    it('follows an app that moved to another address', async () => {
        const moved = await startApp();
        apps.set('ordermanagement-herp-app', { hid: ORDERS_HID, name: 'ordermanagement.herp.app', host: '127.0.0.1', port: moved.port });
        const response = await fastify.inject({ method: 'GET', url: '/apps/ordermanagement-herp-app/ui/index.html' });
        expect(response.statusCode).toBe(200);
        expect(response.json().path).toBe('/index.html');
        await moved.close();
    });

    describe('user token (actAsUser)', () => {
        beforeEach(() => {
            apps.set('ordermanagement-herp-app', { hid: ORDERS_HID, name: 'ordermanagement.herp.app', host: '127.0.0.1', port: app.port });
            apps.set('mail-herp-app', { hid: MAIL_HID, name: 'mail.herp.app', host: '127.0.0.1', port: app.port });
        });

        it('drops a user token a client sent, with and without a user', async () => {
            const anonymous = await fastify.inject({ method: 'POST', url: '/apps/ordermanagement-herp-app/api/price-provider', headers: { 'x-herp-user-token': 'forged' } });
            expect(anonymous.json().userToken).toBeUndefined();

            const withUser = await fastify.inject({ method: 'POST', url: '/apps/ordermanagement-herp-app/api/price-provider', headers: { 'x-test-user': ALICE, 'x-herp-user-token': 'forged' } });
            expect(withUser.json().userToken).toBeUndefined();

            // A granted app gets the one the proxy minted, never the client's.
            granted.add(ORDERS_HID);
            const replaced = await fastify.inject({ method: 'POST', url: '/apps/ordermanagement-herp-app/api/price-provider', headers: { 'x-test-user': ALICE, 'x-herp-user-token': 'forged' } });
            expect(replaced.json().userToken).toBe(`token-${ORDERS_HID}`);
        });

        it('hands a granted app a token of the user, minted for the record the request is routed to', async () => {
            granted.add(ORDERS_HID);
            const response = await fastify.inject({ method: 'POST', url: '/apps/ordermanagement-herp-app/api/price-provider', headers: { 'x-test-user': ALICE } });
            expect(response.json()).toEqual({
                path: '/api/price-provider',
                prefix: '/apps/ordermanagement-herp-app/api',
                caller: ALICE,
                userToken: `token-${ORDERS_HID}`,
            });
            expect(minted).toHaveLength(1);
            expect(minted[0][0]).toBe(ORDERS_HID);
            expect(minted[0][1]?._hid).toBe(ALICE);
        });

        it('hands an app without the grant no token, only the caller', async () => {
            const response = await fastify.inject({ method: 'POST', url: '/apps/ordermanagement-herp-app/api/price-provider', headers: { 'x-test-user': ALICE } });
            expect(response.json().caller).toBe(ALICE);
            expect(response.json().userToken).toBeUndefined();
            expect(minted.map(([hid]) => hid)).toEqual([ORDERS_HID]);
        });

        it('mints nothing on the ui kind, even with a user', async () => {
            granted.add(ORDERS_HID);
            const response = await fastify.inject({ method: 'GET', url: '/apps/ordermanagement-herp-app/ui/index.html', headers: { 'x-test-user': ALICE } });
            expect(response.statusCode).toBe(200);
            expect(response.json().userToken).toBeUndefined();
            expect(minted).toHaveLength(0);
        });

        it('mints for the app called, not the app calling: /apps/<b>/api gets a token for b', async () => {
            // App A (CALLING_APP_HID), acting for Alice, calls app b through the proxy.
            granted.add(CALLING_APP_HID);
            granted.add(MAIL_HID);
            const response = await fastify.inject({
                method: 'POST',
                url: '/apps/mail-herp-app/api/send',
                headers: { 'x-test-user': ALICE, 'x-test-delegated-exp': '1900000000' },
            });
            expect(response.json().userToken).toBe(`token-${MAIL_HID}`);
            expect(minted.map(([hid]) => hid)).toEqual([MAIL_HID]);
        });

        it('caps a token minted on from a delegated request at that request\'s token expiry', async () => {
            granted.add(ORDERS_HID);
            await fastify.inject({ method: 'POST', url: '/apps/ordermanagement-herp-app/api/price-provider', headers: { 'x-test-user': ALICE, 'x-test-delegated-exp': '1900000000' } });
            await fastify.inject({ method: 'POST', url: '/apps/ordermanagement-herp-app/api/price-provider', headers: { 'x-test-user': ALICE } });
            expect(minted.map(([, , notAfter]) => notAfter)).toEqual([1900000000, undefined]);
        });

        it('passes no app signature on, while Basic still passes', async () => {
            const signed = await fastify.inject({
                method: 'GET',
                url: '/apps/ordermanagement-herp-app/api/orders',
                headers: { authorization: 'Signature keyId="key",algorithm="hmac-sha256",headers="(request-target) host",signature="c2ln"' },
            });
            expect(signed.json().authorization).toBeUndefined();

            const basic = await fastify.inject({ method: 'GET', url: '/apps/ordermanagement-herp-app/api/orders', headers: { authorization: 'Basic dXNlcjprZXk=' } });
            expect(basic.json().authorization).toBe('Basic dXNlcjprZXk=');
        });
    });

    it('withoutCoreCredentials drops the caller, the user token and an app signature', () => {
        expect(withoutCoreCredentials({
            'x-herp-caller': ALICE,
            'x-herp-user-token': 'forged',
            authorization: 'signature keyId="key",signature="c2ln"',
            accept: 'application/json',
        })).toEqual({ accept: 'application/json' });
    });
});

describe('app proxy: an answer written in pieces', () => {
    const STREAM_HID = 'App.ffffffffffffffffffffffff';
    const fastify = Fastify();
    /** Lets the fake app write its second piece. */
    let release: () => void = () => undefined;
    let upstream: http.Server;
    let proxyPort = 0;

    beforeAll(async () => {
        // A fake app that writes one event, then waits until the spec lets it write the second.
        upstream = http.createServer((_req, res) => {
            res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' });
            res.write('data: one\n\n');
            release = () => res.end('data: two\n\n');
        });
        await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
        const { port } = upstream.address() as AddressInfo;
        pluginServiceProxy(
            fastify,
            (safeName) => (safeName === 'stream-herp-app' ? { hid: STREAM_HID, name: 'stream.herp.app', host: '127.0.0.1', port } : undefined),
            () => undefined,
        );
        // A real socket: inject hands out an answer only when it is complete.
        await fastify.listen({ port: 0, host: '127.0.0.1' });
        proxyPort = (fastify.server.address() as AddressInfo).port;
    });

    afterAll(async () => {
        release();
        await fastify.close();
        await new Promise<void>((resolve) => upstream.close(() => resolve()));
    });

    it('delivers the first piece before the app writes the second, with the stream headers kept', async () => {
        const pieces: string[] = [];
        let second = false;

        await new Promise<void>((resolve, reject) => {
            const request = http.get({ host: '127.0.0.1', port: proxyPort, path: '/apps/stream-herp-app/api/turns/1/stream' }, (response) => {
                expect(response.statusCode).toBe(200);
                expect(response.headers['content-type']).toBe('text/event-stream');
                expect(response.headers['cache-control']).toBe('no-cache, no-transform');
                expect(response.headers['x-accel-buffering']).toBe('no');
                response.setEncoding('utf8');
                response.on('data', (piece: string) => {
                    pieces.push(piece);
                    // The app holds its second piece until now: a proxy that waited for the whole
                    // answer would never get here.
                    if (!second) {
                        second = true;
                        release();
                    }
                });
                response.on('end', resolve);
                response.on('error', reject);
            });
            request.on('error', reject);
        });

        expect(pieces).toEqual(['data: one\n\n', 'data: two\n\n']);
    }, 10_000);
});

describe('app proxy: a caller that goes away', () => {
    const HOLD_HID = 'App.999999999999999999999999';
    const GONE_HID = 'App.888888888888888888888888';
    const fastify = Fastify();
    let upstream: http.Server;
    let proxyPort = 0;
    /** Each waits for the next request the fake app holds and gets the promise of its close. */
    const heldWaiters: Array<(held: { closed: Promise<void> }) => void> = [];
    /** The path of every request that reached the fake app. */
    const reached: string[] = [];

    /** A port nothing listens on: an app there cannot be reached. */
    async function freePort(): Promise<number> {
        const probe = http.createServer();
        await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
        const { port } = probe.address() as AddressInfo;
        await new Promise<void>((resolve) => probe.close(() => resolve()));
        return port;
    }

    /** Whether a promise settles within `ms`. */
    function within(promise: Promise<void>, ms: number): Promise<'closed' | 'still open'> {
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<'still open'>((resolve) => { timer = setTimeout(() => resolve('still open'), ms); });
        return Promise.race([promise.then(() => 'closed' as const), timeout]).finally(() => clearTimeout(timer));
    }

    /** Posts through the proxy on a socket of its own, waits until the app holds the request, then goes away. */
    async function leaveWhileHeld(): Promise<{ closed: Promise<void> }> {
        const held = new Promise<{ closed: Promise<void> }>((resolve) => heldWaiters.push(resolve));
        const request = http.request({
            host: '127.0.0.1',
            port: proxyPort,
            method: 'POST',
            path: '/apps/hold-herp-app/api/hold',
            headers: { 'content-type': 'application/json' },
            agent: false,
        });
        // Going away ends the caller's own request with an error; that is the point here.
        request.on('error', () => undefined);
        request.end(JSON.stringify({ tool: 'long' }));
        const app = await held;
        request.destroy();
        return app;
    }

    /** Posts through the proxy on a socket of its own and reads the whole answer. */
    function post(path: string, body: string): Promise<{ status: number; body: string }> {
        return new Promise((resolve, reject) => {
            const request = http.request(
                { host: '127.0.0.1', port: proxyPort, method: 'POST', path, headers: { 'content-type': 'application/json' }, agent: false },
                (response) => {
                    let text = '';
                    response.setEncoding('utf8');
                    response.on('data', (piece: string) => { text += piece; });
                    response.on('end', () => resolve({ status: response.statusCode ?? 0, body: text }));
                    response.on('error', reject);
                },
            );
            request.on('error', reject);
            request.end(body);
        });
    }

    beforeAll(async () => {
        // A fake app. Under /api/hold it never answers (like a long tool call) and tells when the
        // proxy closes the request. Anything else answers at once with the names of the headers
        // it received and the body.
        upstream = http.createServer((req, res) => {
            reached.push(req.url ?? '');
            if (req.url === '/api/hold') {
                const closed = new Promise<void>((resolve) => res.on('close', () => resolve()));
                heldWaiters.shift()?.({ closed });
                return;
            }
            let body = '';
            req.setEncoding('utf8');
            req.on('data', (piece: string) => { body += piece; });
            req.on('end', () => {
                res.setHeader('content-type', 'application/json');
                res.end(JSON.stringify({ headers: Object.keys(req.headers).sort(), body }));
            });
        });
        await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
        const { port } = upstream.address() as AddressInfo;
        const deadPort = await freePort();
        // Stands in for the core's own work before the proxy (authentication): it takes as long
        // as x-test-busy says.
        fastify.addHook('onRequest', async (request) => {
            const busy = Number(request.headers['x-test-busy'] ?? 0);
            if (busy > 0) { await new Promise((resolve) => setTimeout(resolve, busy)); }
        });
        pluginServiceProxy(
            fastify,
            (safeName) => {
                if (safeName === 'hold-herp-app') { return { hid: HOLD_HID, name: 'hold.herp.app', host: '127.0.0.1', port }; }
                if (safeName === 'gone-herp-app') { return { hid: GONE_HID, name: 'gone.herp.app', host: '127.0.0.1', port: deadPort }; }
                return undefined;
            },
            () => undefined,
        );
        // A real socket: a caller of inject cannot go away.
        await fastify.listen({ port: 0, host: '127.0.0.1' });
        proxyPort = (fastify.server.address() as AddressInfo).port;
    });

    beforeEach(() => {
        logged.length = 0;
        reached.length = 0;
    });

    afterAll(async () => {
        upstream.closeAllConnections();
        await fastify.close();
        await new Promise<void>((resolve) => upstream.close(() => resolve()));
    });

    it('ends its request to the app as soon as the caller goes away', async () => {
        const { closed } = await leaveWhileHeld();
        expect(await within(closed, 2_000)).toBe('closed');
    }, 10_000);

    it('logs no app failure for a caller that went away', async () => {
        const { closed } = await leaveWhileHeld();
        expect(await within(closed, 2_000)).toBe('closed');
        // The proxy's error path runs while the request to the app ends; give it a moment.
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(logged).toEqual([]);
    }, 10_000);

    it('never calls the app for a caller that left while the core was still busy with its request', async () => {
        const request = http.get({ host: '127.0.0.1', port: proxyPort, path: '/apps/hold-herp-app/api/busy', headers: { 'x-test-busy': '150' }, agent: false });
        request.on('error', () => undefined);
        await new Promise((resolve) => setTimeout(resolve, 30));
        request.destroy();
        // Long enough for the core to finish its work and pass the request on, if it still did.
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(reached).toEqual([]);
        expect(logged).toEqual([]);
    }, 10_000);

    it('gives a caller that stays the whole answer, and the app only the headers it always got', async () => {
        const response = await post('/apps/hold-herp-app/api/echo', '{"probe":true}');
        expect(response.status).toBe(200);
        // The exact list: no internal header of the proxy reaches the app.
        expect(JSON.parse(response.body)).toEqual({
            headers: ['connection', 'content-length', 'content-type', 'host', 'x-forwarded-host', 'x-forwarded-prefix', 'x-forwarded-proto'],
            body: '{"probe":true}',
        });
        expect(logged).toEqual([]);
    });

    it('still answers and logs an app it cannot reach', async () => {
        const response = await fastify.inject({ method: 'GET', url: '/apps/gone-herp-app/api/anything' });
        expect(response.statusCode).toBeGreaterThanOrEqual(500);
        expect(response.json().message).toContain('App "gone.herp.app" is not reachable');
        expect(logged).toHaveLength(1);
        expect(logged[0].variant).toBe('error');
        expect(logged[0].message).toContain('App proxy to "gone.herp.app"');
    });
});

describe('app proxy: a caller through inject (the herp Cloud tunnel)', () => {
    const TUNNEL_HID = 'App.777777777777777777777777';
    const fastify = Fastify();
    let upstream: http.Server;
    /** Each waits for the next request the fake app holds and gets the promise of its close. */
    const heldWaiters: Array<(held: { closed: Promise<void> }) => void> = [];
    /** The raw response of each request the tunnel injects, so a spec can give it up as the tunnel does. */
    const injectedResponses: http.ServerResponse[] = [];
    /** The signal the proxy handed undici for each request to the app. */
    let dispatched: Array<AbortSignal | undefined> = [];

    beforeAll(async () => {
        // A fake app. Under /api/hold it never answers and tells when the proxy closes the request;
        // anything else answers at once.
        upstream = http.createServer((req, res) => {
            if (req.url === '/api/hold') {
                const closed = new Promise<void>((resolve) => res.on('close', () => resolve()));
                heldWaiters.shift()?.({ closed });
                return;
            }
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ path: req.url }));
        });
        await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
        const { port } = upstream.address() as AddressInfo;
        fastify.addHook('onRequest', (_request, reply, done) => {
            injectedResponses.push(reply.raw);
            done();
        });
        pluginServiceProxy(
            fastify,
            (safeName) => (safeName === 'tunnel-herp-app' ? { hid: TUNNEL_HID, name: 'tunnel.herp.app', host: '127.0.0.1', port } : undefined),
            () => undefined,
        );
        await fastify.ready();
    });

    beforeEach(() => {
        logged.length = 0;
        injectedResponses.length = 0;
        dispatched = [];
        // The proxy's agent hands undici the caller's signal; the spec reads it on the way.
        const undiciRequest = Agent.prototype.request as unknown as (this: Agent, ...args: unknown[]) => unknown;
        jest.spyOn(Agent.prototype, 'request').mockImplementation(function (this: Agent, ...args: unknown[]) {
            const signal = (args[0] as Dispatcher.RequestOptions).signal;
            dispatched.push(signal instanceof AbortSignal ? signal : undefined);
            return undiciRequest.apply(this, args);
        } as unknown as Agent['request']);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    afterAll(async () => {
        upstream.closeAllConnections();
        await fastify.close();
        await new Promise<void>((resolve) => upstream.close(() => resolve()));
    });

    it('does not fire the caller signal for a request that finished normally', async () => {
        const response = await fastify.inject({ method: 'GET', url: '/apps/tunnel-herp-app/api/orders' });
        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ path: '/api/orders' });
        // The injected answer closes right after it ended.
        await new Promise((resolve) => setImmediate(resolve));

        expect(dispatched).toHaveLength(1);
        expect(dispatched[0]?.aborted).toBe(false);
        expect(logged).toEqual([]);
    });

    it('still ends its request to the app when the tunnel gives the answer up', async () => {
        const held = new Promise<{ closed: Promise<void> }>((resolve) => heldWaiters.push(resolve));
        const injecting = fastify.inject({ method: 'POST', url: '/apps/tunnel-herp-app/api/hold', payload: { tool: 'long' } })
            .then(() => undefined, () => undefined);
        const { closed } = await held;
        // As abandonInjectedResponse does it.
        injectedResponses[0].destroy();

        await closed;
        await injecting;
        expect(dispatched[0]?.aborted).toBe(true);
    }, 10_000);
});
