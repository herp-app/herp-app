import { jest } from '@jest/globals';
import type User from '../../../system/user/User.js';
import type { IApp } from '../../../system/apps/model/App.js';
import Fastify from 'fastify';
import { errorHandling } from '../general/errorHandling.js';
import { routeApps } from './app.js';
import AppResolver from '../../../resolvers/AppResolver.js';
import AppError from '../../../system/apps/AppError.js';

/**
 * @file Spec of the app routes' refusals: the install, register and docs routes answer an app's
 * refusal (AppError: no review yet, a name another app holds, a broken package) with its reason
 * instead of a 500. The docs route only calls the resolver. The install takes an optional body with
 * the choice of optional sidecars, and a published port may name its sidecar. The choice can change
 * later over its own route, which only calls the resolver. The marketplace route answers from the
 * resolver, and an unreachable marketplace with 503. The palette entries of the user come from the
 * resolver as a list, on a path the `:id` route does not take.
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

    it('installs without a body, and hands a choice of sidecars to the resolver', async () => {
        const install = jest.spyOn(AppResolver.getInstance(), 'installApp').mockResolvedValue({
            installed: true, user: 'pdf@herp.app', password: '', apiKey: 'k', apiSecret: 's',
        });

        expect((await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}` })).statusCode).toBe(200);
        expect(install).toHaveBeenLastCalledWith(APP_ID, expect.anything(), undefined);

        const chosen = await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}`, payload: { sidecars: { samba: true } } });
        expect(chosen.statusCode).toBe(200);
        expect(install).toHaveBeenLastCalledWith(APP_ID, expect.anything(), { sidecars: { samba: true } });

        const wrong = await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}`, payload: { sidecars: { samba: 'yes' } } });
        expect(wrong.statusCode).toBe(400);
    });

    it('hands the choice not to grant the default user role anything to the resolver', async () => {
        const install = jest.spyOn(AppResolver.getInstance(), 'installApp').mockResolvedValue({
            installed: true, user: 'pdf@herp.app', password: '', apiKey: 'k', apiSecret: 's',
        });

        const declined = await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}`, payload: { userRolePermissions: false } });
        expect(declined.statusCode).toBe(200);
        expect(install).toHaveBeenLastCalledWith(APP_ID, expect.anything(), { userRolePermissions: false });

        const wrong = await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}`, payload: { userRolePermissions: 'no' } });
        expect(wrong.statusCode).toBe(400);
    });

    it('takes the sidecar of a published port', async () => {
        const setPorts = jest.spyOn(AppResolver.getInstance(), 'setPorts').mockResolvedValue({ _hid: APP_ID } as IApp);
        const ports = [{ container: 445, host: 445, sidecar: 'samba' }];

        const response = await fastify.inject({ method: 'PUT', url: `/api/apps/${APP_ID}/ports`, payload: { ports } });

        expect(response.statusCode).toBe(200);
        expect(setPorts).toHaveBeenCalledWith(APP_ID, ports, expect.anything());
    });

    it('hands a new choice of optional sidecars to the resolver and refuses a choice that is not true or false', async () => {
        const setChoices = jest.spyOn(AppResolver.getInstance(), 'setSidecarChoices').mockResolvedValue({ _hid: APP_ID } as IApp);

        const response = await fastify.inject({ method: 'PUT', url: `/api/apps/${APP_ID}/sidecars`, payload: { sidecars: { samba: false } } });
        expect(response.statusCode).toBe(200);
        expect(setChoices).toHaveBeenCalledWith(APP_ID, { samba: false }, expect.anything());

        const wrong = await fastify.inject({ method: 'PUT', url: `/api/apps/${APP_ID}/sidecars`, payload: { sidecars: { samba: 'no' } } });
        expect(wrong.statusCode).toBe(400);
        expect(setChoices).toHaveBeenCalledTimes(1);
    });

    // A registration under a name another app holds is refused for a reason the app's author has
    // to see, not as an unknown server error logged with its stack on every retry.
    it('answers a refused registration with the reason, not a 500', async () => {
        jest.spyOn(AppResolver.getInstance(), 'registerApp').mockRejectedValue(new AppError('badData', 'An app named "pdf" already exists.'));

        const response = await fastify.inject({ method: 'POST', url: '/api/apps/register', payload: { name: 'pdf' } });

        expect(response.statusCode).toBe(400);
        expect(response.json()).toMatchObject({ message: 'An app named "pdf" already exists.' });
    });

    it('answers the docs of an app from the resolver', async () => {
        const docs = jest.spyOn(AppResolver.getInstance(), 'getDocs').mockResolvedValue({ readme: { name: 'README.md', body: '# Hi' }, images: [] });

        const response = await fastify.inject({ method: 'GET', url: `/api/apps/${APP_ID}/docs` });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ readme: { name: 'README.md', body: '# Hi' }, images: [] });
        expect(docs).toHaveBeenCalledWith(APP_ID, expect.objectContaining({ _hid: 'Content__system__users.6ad000000000000000000009' }));
    });

    // A fixed path next to `/api/apps/:id`: it must not be read as the id of an app.
    it('answers the palette entries of the user from the resolver, as a list', async () => {
        const entry = { id: `${APP_ID}/ask`, app: APP_ID, appName: 'helper', name: 'ask', label: 'Ask', url: '/apps/helper/ui/palette.js?v=1.0.0' };
        const entries = jest.spyOn(AppResolver.getInstance(), 'getPaletteEntries').mockResolvedValue({ data: [entry], length: 1 });
        const byId = jest.spyOn(AppResolver.getInstance(), 'getAppById');

        const response = await fastify.inject({ method: 'GET', url: '/api/apps/palette-entries' });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ data: [entry], length: 1 });
        expect(entries).toHaveBeenCalledWith(expect.objectContaining({ _hid: 'Content__system__users.6ad000000000000000000009' }));
        expect(byId).not.toHaveBeenCalled();
    });

    // A declared readme or docs folder that is missing: the page shows the reason in place.
    it('answers a broken package on the docs route with the reason, not a 500', async () => {
        jest.spyOn(AppResolver.getInstance(), 'getDocs').mockRejectedValue(new AppError('badData', '"manifest.yml" declares readme as "INFO.md", but that file does not exist'));

        const response = await fastify.inject({ method: 'GET', url: `/api/apps/${APP_ID}/docs` });

        expect(response.statusCode).toBe(400);
        expect(response.json()).toMatchObject({ message: '"manifest.yml" declares readme as "INFO.md", but that file does not exist', readableOnUi: false });
    });

    it('answers the marketplace from the resolver, not as the app with the id "marketplace"', async () => {
        const entries = { data: [{ id: 'email', title: { en: 'E-Mail' }, description: { en: 'Mail.' }, icon: 'https://herp.app/e.svg', image: 'herpapp/email:latest' }], length: 1, canInstall: true };
        const marketplace = jest.spyOn(AppResolver.getInstance(), 'getMarketplace').mockResolvedValue(entries);

        const response = await fastify.inject({ method: 'GET', url: '/api/apps/marketplace' });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual(entries);
        expect(marketplace).toHaveBeenCalledWith(expect.objectContaining({ _hid: 'Content__system__users.6ad000000000000000000009' }));
    });

    // herp.app not reachable and no copy of the catalog: the marketplace shows the reason.
    it('answers an unreachable marketplace with 503 and the reason', async () => {
        jest.spyOn(AppResolver.getInstance(), 'getMarketplace').mockRejectedValue(new AppError('noConnection', 'The marketplace is not reachable: offline'));

        const response = await fastify.inject({ method: 'GET', url: '/api/apps/marketplace' });

        expect(response.statusCode).toBe(503);
        expect(response.json()).toMatchObject({ message: 'The marketplace is not reachable: offline' });
    });
});
