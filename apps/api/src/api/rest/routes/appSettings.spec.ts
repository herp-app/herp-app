import { jest } from '@jest/globals';
import type { FastifyInstance } from 'fastify';
import type { RequestCredential } from '../../../system/user/UserService.js';
import type User from '../../../system/user/User.js';
import type { IAppSettingsViewData } from '../../../system/apps/settings/AppSettingsService.js';
import Fastify from 'fastify';
import { buildRestApp } from '../../../../test/restHarness.js';
import { errorHandling } from '../general/errorHandling.js';
import { routeApps } from './app.js';
import AppResolver from '../../../resolvers/AppResolver.js';
import AppError from '../../../system/apps/AppError.js';

/**
 * @file Spec of the app settings routes: `/api/apps/self/settings` is its own route (never read as
 * an app id), authenticated like every other, and maps the resolver's refusals to statuses; the
 * admin routes reach the admin methods, and a save requires `values` and drops any other key.
 */

const APP_ID = 'App.6ad000000000000000000001';

const VIEW: IAppSettingsViewData = {
    schema: {},
    values: { url: 'http://pdf:3000' },
};

describe('app settings routes', () => {

    describe('on the real REST stack', () => {
        let app: FastifyInstance;

        beforeAll(async () => {
            app = await buildRestApp();
        });

        afterAll(async () => {
            await app?.close();
        });

        it('are registered, and none of them answers without credentials', async () => {
            expect(app.hasRoute({ method: 'GET', url: '/api/apps/self/settings' })).toBe(true);
            expect(app.hasRoute({ method: 'GET', url: '/api/apps/:id/settings' })).toBe(true);
            expect(app.hasRoute({ method: 'PUT', url: '/api/apps/:id/settings' })).toBe(true);

            for (const [method, url] of [
                ['GET', '/api/apps/self/settings'],
                ['GET', `/api/apps/${APP_ID}/settings`],
                ['PUT', `/api/apps/${APP_ID}/settings`],
            ] as const) {
                const response = await app.inject({ method, url, payload: method === 'GET' ? undefined : {} });
                expect({ method, url, status: response.statusCode }).toEqual({ method, url, status: 401 });
            }
        });
    });

    describe('routing', () => {
        const fastify = Fastify();
        let credential: RequestCredential | undefined;

        beforeAll(async () => {
            errorHandling(fastify);
            // Stands in for the authentication, which sets the verified user and credential.
            fastify.addHook('onRequest', (request, _reply, done) => {
                request.User = { _hid: 'Content__system__users.6ad000000000000000000009' } as unknown as User;
                request.credential = credential;
                done();
            });
            routeApps(fastify);
            await fastify.ready();
        });

        afterAll(async () => {
            await fastify.close();
        });

        beforeEach(() => {
            credential = { kind: 'apiKey' };
        });

        afterEach(() => {
            jest.restoreAllMocks();
        });

        it('routes /self/settings to the app\'s own settings — "self" is never read as an app id', async () => {
            const own = jest.spyOn(AppResolver.getInstance(), 'getOwnSettings').mockResolvedValue({ values: { url: 'x' } });
            const admin = jest.spyOn(AppResolver.getInstance(), 'getSettings').mockResolvedValue(VIEW);

            const response = await fastify.inject({ method: 'GET', url: '/api/apps/self/settings' });

            expect(response.statusCode).toBe(200);
            expect(response.json()).toEqual({ values: { url: 'x' } });
            expect(response.headers['cache-control']).toBe('no-store');
            expect(own).toHaveBeenCalledWith(expect.anything(), { kind: 'apiKey' });
            expect(admin).not.toHaveBeenCalled();
        });

        it('routes /:id/settings to the admin view of that app', async () => {
            const own = jest.spyOn(AppResolver.getInstance(), 'getOwnSettings');
            const admin = jest.spyOn(AppResolver.getInstance(), 'getSettings').mockResolvedValue(VIEW);

            const response = await fastify.inject({ method: 'GET', url: `/api/apps/${APP_ID}/settings` });

            expect(response.statusCode).toBe(200);
            expect(admin).toHaveBeenCalledWith(APP_ID, expect.anything());
            expect(own).not.toHaveBeenCalled();
        });

        it('hands a save to the resolver as sent, requires values and drops any other key', async () => {
            const save = jest.spyOn(AppResolver.getInstance(), 'setSettings').mockResolvedValue(VIEW);
            const update = { values: { url: 'y' } };

            const saved = await fastify.inject({ method: 'PUT', url: `/api/apps/${APP_ID}/settings`, payload: update });
            const withoutValues = await fastify.inject({ method: 'PUT', url: `/api/apps/${APP_ID}/settings`, payload: {} });

            expect(saved.statusCode).toBe(200);
            expect(saved.headers['cache-control']).toBe('no-store');
            expect(save).toHaveBeenCalledWith(APP_ID, update, expect.anything());
            expect(withoutValues.statusCode).toBe(400);
            expect(save).toHaveBeenCalledTimes(1);

            // Unknown body keys are dropped by the route's schema, never handed on.
            const withMore = await fastify.inject({ method: 'PUT', url: `/api/apps/${APP_ID}/settings`, payload: { values: {}, extra: 1 } });
            expect(withMore.statusCode).toBe(200);
            expect(save).toHaveBeenLastCalledWith(APP_ID, { values: {} }, expect.anything());
        });

        it('answers a save for an app without settings with the reason, not a 500', async () => {
            jest.spyOn(AppResolver.getInstance(), 'setSettings').mockRejectedValue(new AppError('badData', 'The app "pdf" declares no settings'));

            const response = await fastify.inject({ method: 'PUT', url: `/api/apps/${APP_ID}/settings`, payload: { values: {} } });

            expect(response.statusCode).toBe(400);
            expect(response.json()).toMatchObject({ message: 'The app "pdf" declares no settings' });
        });

        it('answers a person on the self route 403, and an app that is not installed 401', async () => {
            const own = jest.spyOn(AppResolver.getInstance(), 'getOwnSettings');

            own.mockResolvedValueOnce({ refused: 'credential' });
            expect((await fastify.inject({ method: 'GET', url: '/api/apps/self/settings' })).statusCode).toBe(403);
            own.mockResolvedValueOnce({ refused: 'identity' });
            expect((await fastify.inject({ method: 'GET', url: '/api/apps/self/settings' })).statusCode).toBe(403);
            own.mockResolvedValueOnce({ refused: 'notInstalled' });
            expect((await fastify.inject({ method: 'GET', url: '/api/apps/self/settings' })).statusCode).toBe(401);
        });

        it('answers an app whose stored settings do not fit with the reason, never with values', async () => {
            jest.spyOn(AppResolver.getInstance(), 'getOwnSettings').mockRejectedValue(
                new AppError('badData', 'The stored settings do not fit the settings schema (retries: must be a number) — an administrator has to save them again'));

            const response = await fastify.inject({ method: 'GET', url: '/api/apps/self/settings' });

            expect(response.statusCode).toBe(400);
            expect(response.headers['cache-control']).toBe('no-store');
            expect(response.json()).not.toHaveProperty('values');
        });
    });
});
