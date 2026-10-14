import { jest } from '@jest/globals';
import Fastify from 'fastify';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AppUpstream } from './appProxy.js';
import type User from '../../../system/user/User.js';

// The proxy's error path logs through the system log service, which needs the whole
// system up; these specs never hit it, the import alone must not boot anything.
jest.unstable_mockModule('../../../system/systemLogMessages/SystemLogMessageService.js', () => ({
    default: { getInstance: () => ({ log: () => undefined }) },
}));
jest.unstable_mockModule('../../../system/apps/AppService.js', () => ({
    default: { getInstance: () => ({ getApps: () => ({ data: [], length: 0 }) }) },
}));

const { pluginServiceProxy } = await import('./appProxy.js');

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
    const fastify = Fastify();
    let app: Awaited<ReturnType<typeof startApp>>;

    beforeAll(async () => {
        app = await startApp();
        // Stands in for the api's authentication, which sets the verified user on the request.
        fastify.addHook('onRequest', (request, _reply, done) => {
            const hid = request.headers['x-test-user'];
            if (typeof hid === 'string') request.User = { _hid: hid } as unknown as User;
            done();
        });
        pluginServiceProxy(fastify, (safeName) => apps.get(safeName));
        await fastify.ready();
    });

    afterAll(async () => {
        await fastify.close();
        await app.close();
    });

    it('reaches an app that was installed after the api came up, ui and api alike', async () => {
        apps.set('ordermanagement-herp-app', { name: 'ordermanagement.herp.app', host: '127.0.0.1', port: app.port });

        const ui = await fastify.inject({ method: 'GET', url: '/apps/ordermanagement-herp-app/ui/widgets/widgets.js?v=0.1.3' });
        expect(ui.statusCode).toBe(200);
        expect(ui.json()).toEqual({ path: '/widgets/widgets.js?v=0.1.3', prefix: '/apps/ordermanagement-herp-app/ui', caller: null });

        const api = await fastify.inject({ method: 'POST', url: '/apps/ordermanagement-herp-app/api/price-provider', payload: { probe: true } });
        expect(api.statusCode).toBe(200);
        expect(api.json()).toEqual({ path: '/api/price-provider', prefix: '/apps/ordermanagement-herp-app/api', caller: null });
    });

    it('forwards the authenticated user under its own header and drops what a client claimed', async () => {
        apps.set('ordermanagement-herp-app', { name: 'ordermanagement.herp.app', host: '127.0.0.1', port: app.port });
        const claimed = await fastify.inject({ method: 'POST', url: '/apps/ordermanagement-herp-app/api/price-provider', headers: { 'x-herp-caller': 'Content__system__users.ffffffffffffffffffffffff' } });
        expect(claimed.json().caller).toBeNull();

        const withUser = await fastify.inject({ method: 'POST', url: '/apps/ordermanagement-herp-app/api/price-provider', headers: { 'x-test-user': 'Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa' } });
        expect(withUser.json().caller).toBe('Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa');
    });

    it('keeps the user\'s core credentials from the app: no login cookie, no bearer token', async () => {
        apps.set('ordermanagement-herp-app', { name: 'ordermanagement.herp.app', host: '127.0.0.1', port: app.port });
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
        apps.set('webdav-herp-app', { name: 'webdav.herp.app', host: '127.0.0.1', port: app.port });
        const response = await fastify.inject({ method: 'GET', url: '/apps/webdav-herp-app/api/files', headers: { authorization: 'Basic dXNlcjprZXk=' } });
        expect(response.json().authorization).toBe('Basic dXNlcjprZXk=');
    });

    it('answers 404 for an app the core does not know', async () => {
        const response = await fastify.inject({ method: 'GET', url: '/apps/nobody/ui/widgets.js' });
        expect(response.statusCode).toBe(404);
    });

    it('answers 503 for an app record without a running instance', async () => {
        apps.set('backup-herp-app', { name: 'backup.herp.app' });
        const response = await fastify.inject({ method: 'GET', url: '/apps/backup-herp-app/api/status' });
        expect(response.statusCode).toBe(503);
    });

    it('follows an app that moved to another address', async () => {
        const moved = await startApp();
        apps.set('ordermanagement-herp-app', { name: 'ordermanagement.herp.app', host: '127.0.0.1', port: moved.port });
        const response = await fastify.inject({ method: 'GET', url: '/apps/ordermanagement-herp-app/ui/index.html' });
        expect(response.statusCode).toBe(200);
        expect(response.json().path).toBe('/index.html');
        await moved.close();
    });
});
