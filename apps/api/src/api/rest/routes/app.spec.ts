import { jest } from '@jest/globals';
import type User from '../../../system/user/User.js';
import Fastify from 'fastify';
import { errorHandling } from '../general/errorHandling.js';
import { routeApps } from './app.js';
import AppResolver from '../../../resolvers/AppResolver.js';
import AppError from '../../../system/apps/AppError.js';

/**
 * @file Spec of the app routes' refusals: the install and register routes answer an app's refusal
 * (AppError: no review yet, a name another app holds) with its reason instead of a 500.
 */

const APP_ID = 'App.6ad000000000000000000001';

describe('app routes', () => {
    const fastify = Fastify();

    beforeAll(async () => {
        errorHandling(fastify);
        // Stands in for the authentication, which sets the verified user.
        fastify.addHook('onRequest', (request, _reply, done) => {
            request.User = { _hid: 'Content__system__users.6ad000000000000000000009' } as unknown as User;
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

    // An install the review never armed is refused with a reason the wizard shows.
    it('answers a refused install with the reason, not a 500', async () => {
        jest.spyOn(AppResolver.getInstance(), 'installApp').mockRejectedValue(new AppError('noPreinstallCheck', 'The installation was not checked before'));

        const response = await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}` });

        expect(response.statusCode).toBe(400);
        expect(response.json()).toMatchObject({ message: 'The installation was not checked before' });
    });

    // A registration under a name another app holds is refused for a reason the app's author has
    // to see, not as an unknown server error logged with its stack on every retry.
    it('answers a refused registration with the reason, not a 500', async () => {
        jest.spyOn(AppResolver.getInstance(), 'registerApp').mockRejectedValue(new AppError('badData', 'An app named "pdf" already exists.'));

        const response = await fastify.inject({ method: 'POST', url: '/api/apps/register', payload: { name: 'pdf' } });

        expect(response.statusCode).toBe(400);
        expect(response.json()).toMatchObject({ message: 'An app named "pdf" already exists.' });
    });
});
