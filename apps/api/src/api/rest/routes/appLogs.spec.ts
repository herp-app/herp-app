import { jest } from '@jest/globals';
import type { FastifyInstance } from 'fastify';
import type { IAppLogLine } from 'herp-types';
import type User from '../../../system/user/User.js';
import Fastify from 'fastify';
import { buildRestApp } from '../../../../test/restHarness.js';
import { errorHandling } from '../general/errorHandling.js';
import { routeApps } from './app.js';
import AppResolver from '../../../resolvers/AppResolver.js';
import AppError from '../../../system/apps/AppError.js';
import PermissionError from '../../../system/permissions/PermissionError.js';

/**
 * @file Spec of the route of the container log of an app (`GET /api/apps/:id/logs`): it needs
 * credentials, hands the tail (1 to 5000, 200 when not sent) and the since time to the resolver,
 * is never cached, reads only the app container, and maps a refusal and a failed read to a status.
 */

const APP_ID = 'App.6af998f8bf433d40ecfbd13b';
const LINES: Array<IAppLogLine> = [{ stream: 'stdout', time: '2026-11-15T10:00:00.000000000Z', line: 'started' }];

describe('app logs route', () => {

    describe('on the real REST stack', () => {
        let app: FastifyInstance;

        beforeAll(async () => {
            app = await buildRestApp();
        });

        afterAll(async () => {
            await app?.close();
        });

        it('is registered and does not answer without credentials', async () => {
            expect(app.hasRoute({ method: 'GET', url: '/api/apps/:id/logs' })).toBe(true);
            const response = await app.inject({ method: 'GET', url: `/api/apps/${APP_ID}/logs` });
            expect(response.statusCode).toBe(401);
        });
    });

    describe('routing', () => {
        const fastify = Fastify();

        beforeAll(async () => {
            errorHandling(fastify);
            // Stands in for the authentication, which sets the verified user.
            fastify.addHook('onRequest', (request, _reply, done) => {
                request.User = { _hid: 'Content__system__users.6af998f84babed72d2c23d86' } as unknown as User;
                done();
            });
            routeApps(fastify);
            await fastify.ready();
        });

        afterAll(async () => {
            await fastify.close();
        });

        afterEach(() => {
            jest.restoreAllMocks();
        });

        const get = (query = '') => fastify.inject({ method: 'GET', url: `/api/apps/${APP_ID}/logs${query}` });

        it('answers the list of the resolver and is never cached', async () => {
            const logs = jest.spyOn(AppResolver.getInstance(), 'getLogs').mockResolvedValue({ data: LINES, length: 1 });

            const response = await get('?tail=1000&since=2026-11-15T10:00:00.000000000Z');

            expect(response.statusCode).toBe(200);
            expect(response.json()).toEqual({ data: LINES, length: 1 });
            expect(response.headers['cache-control']).toBe('no-store');
            expect(logs).toHaveBeenCalledWith(APP_ID, { tail: 1000, since: '2026-11-15T10:00:00.000000000Z' }, expect.anything());
        });

        it('reads the last 200 lines when no tail is sent', async () => {
            const logs = jest.spyOn(AppResolver.getInstance(), 'getLogs').mockResolvedValue({ data: [], length: 0 });

            await get();

            expect(logs).toHaveBeenCalledWith(APP_ID, { tail: 200 }, expect.anything());
        });

        it('keeps the tail between 1 and 5000', async () => {
            const logs = jest.spyOn(AppResolver.getInstance(), 'getLogs').mockResolvedValue({ data: [], length: 0 });

            await get('?tail=0');
            await get('?tail=-5');
            await get('?tail=999999');

            expect(logs.mock.calls.map(([, query]) => query.tail)).toEqual([1, 1, 5000]);
        });

        it('refuses a tail that is no whole number, and a container other than the app', async () => {
            const logs = jest.spyOn(AppResolver.getInstance(), 'getLogs').mockResolvedValue({ data: [], length: 0 });

            expect((await get('?tail=many')).statusCode).toBe(400);
            expect((await get('?container=gotenberg')).statusCode).toBe(400);
            expect((await get('?container=app')).statusCode).toBe(200);
            expect(logs).toHaveBeenCalledTimes(1);
        });

        it('answers a viewer without App logs 403', async () => {
            jest.spyOn(AppResolver.getInstance(), 'getLogs').mockRejectedValue(new PermissionError({
                label: 'Read the container log of an app', type: 'allow', schema: 'App', actions: ['logs'],
            }));

            expect((await get()).statusCode).toBe(403);
        });

        it('answers an app without a container 400 and a log that cannot be read 503, each with the reason', async () => {
            const logs = jest.spyOn(AppResolver.getInstance(), 'getLogs');

            logs.mockRejectedValueOnce(new AppError('badData', 'App pdf is not core-managed; its container cannot be controlled.'));
            const unmanaged = await get();
            logs.mockRejectedValueOnce(new AppError('runtimeError', 'Could not read logs of pdf: configured logging driver does not support reading'));
            const unreadable = await get();

            expect(unmanaged.statusCode).toBe(400);
            expect(unmanaged.json()).toMatchObject({ message: 'App pdf is not core-managed; its container cannot be controlled.' });
            expect(unreadable.statusCode).toBe(503);
            expect(unreadable.json()).toMatchObject({ message: expect.stringMatching(/logging driver/) });
        });
    });
});
