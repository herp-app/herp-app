import { jest } from '@jest/globals';
import Fastify from 'fastify';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AppUpstream } from './appProxy.js';
import type User from '../../../system/user/User.js';

/**
 * @file The app proxy over a fake app that echoes what it received: per-request lookup (an app
 * installed or moved after boot), the core credentials it never forwards (login cookies, bearer
 * tokens, an app's signature, client-sent caller and user-token headers), the caller header, and the
 * user token minted for exactly the routed record — on the api kind only, capped by the token a
 * delegated request came with — and the ui kind refusing writes and the app's core routes (the
 * SDK's `/install/docs` too, while an app's own `/docs` passes). A
 * request herp Cloud routed by an app's public prefix tells the app that prefix as its own.
 */

// The proxy's error path logs through the system log service, which needs the whole
// system up; these specs never hit it, the import alone must not boot anything.
jest.unstable_mockModule('../../../system/systemLogMessages/SystemLogMessageService.js', () => ({
    default: { getInstance: () => ({ log: () => undefined }) },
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
