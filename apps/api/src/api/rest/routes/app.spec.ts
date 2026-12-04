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
 * resolver as a list, on a path the `:id` route does not take. The choice of features: the install
 * body and the update body take a list of Feature hids, both reviews take it as the query `features`,
 * and the later activation has its own review and run, which needs at least one feature. A refused
 * install review answers 400 and an unreachable app 503, both with the reason. A review query with
 * another key or a feature named twice is refused, and a choice is capped in length and entries.
 */

const APP_ID = 'App.6ad000000000000000000001';
const FEATURE_ID = 'Feature.6b0eae6078459840967c35fc';
const OTHER_FEATURE_ID = 'Feature.6b0eae611b3cb1a37ccfe86e';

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

    // The install body carries the choice of features, a list of Feature hids to switch on.
    it('hands a choice of features to the resolver and refuses a choice that is no list of strings', async () => {
        const install = jest.spyOn(AppResolver.getInstance(), 'installApp').mockResolvedValue({
            installed: true, user: 'pdf@herp.app', password: '', apiKey: 'k', apiSecret: 's',
        });

        const chosen = await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}`, payload: { features: [FEATURE_ID] } });
        expect(chosen.statusCode).toBe(200);
        expect(install).toHaveBeenLastCalledWith(APP_ID, expect.anything(), { features: [FEATURE_ID] });

        // An explicit empty list is a choice of its own: no feature, not the default.
        const none = await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}`, payload: { features: [] } });
        expect(none.statusCode).toBe(200);
        expect(install).toHaveBeenLastCalledWith(APP_ID, expect.anything(), { features: [] });

        const both = await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}`, payload: { sidecars: { samba: true }, features: [FEATURE_ID] } });
        expect(both.statusCode).toBe(200);
        expect(install).toHaveBeenLastCalledWith(APP_ID, expect.anything(), { sidecars: { samba: true }, features: [FEATURE_ID] });

        const calls = install.mock.calls.length;
        expect((await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}`, payload: { features: FEATURE_ID } })).statusCode).toBe(400);
        expect((await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}`, payload: { features: [1] } })).statusCode).toBe(400);
        expect((await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}`, payload: { features: [FEATURE_ID, FEATURE_ID] } })).statusCode).toBe(400);
        expect((await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}`, payload: { feature: [FEATURE_ID] } })).statusCode).toBe(400);
        expect(install).toHaveBeenCalledTimes(calls);
    });

    it('hands the choice of features of an install review and an update review to the resolver', async () => {
        const installInfo = jest.spyOn(AppResolver.getInstance(), 'getInstallInfos').mockResolvedValue({ changes: [] });
        const updateInfo = jest.spyOn(AppResolver.getInstance(), 'getUpdateInfos').mockResolvedValue({ changes: [] });

        expect((await fastify.inject({ method: 'GET', url: `/api/apps/install/${APP_ID}` })).statusCode).toBe(200);
        expect(installInfo).toHaveBeenLastCalledWith(APP_ID, expect.anything(), undefined);
        expect((await fastify.inject({ method: 'GET', url: `/api/apps/install/${APP_ID}?features=${FEATURE_ID}&features=${OTHER_FEATURE_ID}` })).statusCode).toBe(200);
        expect(installInfo).toHaveBeenLastCalledWith(APP_ID, expect.anything(), [FEATURE_ID, OTHER_FEATURE_ID]);
        // An empty value is the explicit choice of no feature.
        expect((await fastify.inject({ method: 'GET', url: `/api/apps/install/${APP_ID}?features=` })).statusCode).toBe(200);
        expect(installInfo).toHaveBeenLastCalledWith(APP_ID, expect.anything(), []);

        expect((await fastify.inject({ method: 'GET', url: `/api/apps/${APP_ID}/update/review` })).statusCode).toBe(200);
        expect(updateInfo).toHaveBeenLastCalledWith(APP_ID, expect.anything(), undefined);
        expect((await fastify.inject({ method: 'GET', url: `/api/apps/${APP_ID}/update/review?features=${FEATURE_ID}` })).statusCode).toBe(200);
        expect(updateInfo).toHaveBeenLastCalledWith(APP_ID, expect.anything(), [FEATURE_ID]);
    });

    // A refused plan is a condition of the request, not an unreachable app.
    it('answers a refused install review with 400 and its reason, and an unreachable app with 503', async () => {
        const installInfo = jest.spyOn(AppResolver.getInstance(), 'getInstallInfos');

        installInfo.mockRejectedValueOnce(new AppError('badData', 'The app cannot be delivered as asked: no such feature'));
        const refused = await fastify.inject({ method: 'GET', url: `/api/apps/install/${APP_ID}?features=${FEATURE_ID}` });
        expect(refused.statusCode).toBe(400);
        expect(refused.json()).toEqual({ message: 'The app cannot be delivered as asked: no such feature', readableOnUi: false });

        installInfo.mockRejectedValueOnce(new AppError('noConnection', 'no connection to app'));
        const unreachable = await fastify.inject({ method: 'GET', url: `/api/apps/install/${APP_ID}` });
        expect(unreachable.statusCode).toBe(503);
        expect(unreachable.json()).toEqual({ message: 'no connection to app', readableOnUi: false });
    });

    // A review must not quietly review another choice than the one the caller meant.
    it('refuses a review query with another key than features or a feature named twice', async () => {
        const installInfo = jest.spyOn(AppResolver.getInstance(), 'getInstallInfos').mockResolvedValue({ changes: [] });
        const updateInfo = jest.spyOn(AppResolver.getInstance(), 'getUpdateInfos').mockResolvedValue({ changes: [] });
        const featureInfo = jest.spyOn(AppResolver.getInstance(), 'getFeatureInfos').mockResolvedValue({ changes: [], features: [] });
        const reviews = [`/api/apps/install/${APP_ID}`, `/api/apps/${APP_ID}/update/review`, `/api/apps/${APP_ID}/features/review`];
        const loose = [
            `feature=${FEATURE_ID}`,
            `features[]=${FEATURE_ID}`,
            `Features=${FEATURE_ID}`,
            `features=${FEATURE_ID}&other=1`,
            `features=${FEATURE_ID}&features=${FEATURE_ID}`,
        ];

        for (const review of reviews) {
            for (const query of loose) {
                const response = await fastify.inject({ method: 'GET', url: `${review}?${query}` });
                expect({ review, query, status: response.statusCode }).toEqual({ review, query, status: 400 });
                expect(response.json()).toMatchObject({ readableOnUi: false });
            }
        }
        expect((await fastify.inject({ method: 'GET', url: `${reviews[0]}?other=1` })).json().message).toContain('"other"');
        expect(installInfo).not.toHaveBeenCalled();
        expect(updateInfo).not.toHaveBeenCalled();
        expect(featureInfo).not.toHaveBeenCalled();
    });

    // A bundle has a handful of features. A longer list or a longer entry is no choice.
    it('refuses a choice of features with too many entries or an entry too long for a hid', async () => {
        const install = jest.spyOn(AppResolver.getInstance(), 'installApp').mockResolvedValue({
            installed: true, user: 'pdf@herp.app', password: '', apiKey: 'k', apiSecret: 's',
        });
        const installInfo = jest.spyOn(AppResolver.getInstance(), 'getInstallInfos').mockResolvedValue({ changes: [] });
        const many = Array.from({ length: 257 }, (_, index) => `Feature.${index.toString(16).padStart(24, '0')}`);
        const long = `Feature.${'a'.repeat(100)}`;

        expect((await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}`, payload: { features: many } })).statusCode).toBe(400);
        expect((await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}`, payload: { features: [long] } })).statusCode).toBe(400);
        expect((await fastify.inject({ method: 'POST', url: `/api/apps/${APP_ID}/features`, payload: { features: many } })).statusCode).toBe(400);
        expect((await fastify.inject({ method: 'GET', url: `/api/apps/install/${APP_ID}?${many.map((hid) => `features=${hid}`).join('&')}` })).statusCode).toBe(400);
        expect((await fastify.inject({ method: 'GET', url: `/api/apps/install/${APP_ID}?features=${long}` })).statusCode).toBe(400);
        expect(install).not.toHaveBeenCalled();
        expect(installInfo).not.toHaveBeenCalled();

        // The cap leaves room for every real package.
        expect((await fastify.inject({ method: 'POST', url: `/api/apps/install/${APP_ID}`, payload: { features: many.slice(0, 256) } })).statusCode).toBe(200);
    });

    it('updates with and without a choice of features, and refuses a body that is no choice', async () => {
        const update = jest.spyOn(AppResolver.getInstance(), 'updateApp').mockResolvedValue({ updated: true, version: '1.2.0' });

        expect((await fastify.inject({ method: 'POST', url: `/api/apps/${APP_ID}/update` })).statusCode).toBe(200);
        expect(update).toHaveBeenLastCalledWith(APP_ID, expect.anything(), undefined);

        const chosen = await fastify.inject({ method: 'POST', url: `/api/apps/${APP_ID}/update`, payload: { features: [FEATURE_ID] } });
        expect(chosen.statusCode).toBe(200);
        expect(update).toHaveBeenLastCalledWith(APP_ID, expect.anything(), { features: [FEATURE_ID] });

        const calls = update.mock.calls.length;
        expect((await fastify.inject({ method: 'POST', url: `/api/apps/${APP_ID}/update`, payload: { features: 'all' } })).statusCode).toBe(400);
        expect((await fastify.inject({ method: 'POST', url: `/api/apps/${APP_ID}/update`, payload: { sidecars: { samba: true } } })).statusCode).toBe(400);
        expect(update).toHaveBeenCalledTimes(calls);
    });

    it('reviews and runs the later activation of features, which needs at least one feature', async () => {
        const review = jest.spyOn(AppResolver.getInstance(), 'getFeatureInfos').mockResolvedValue({ changes: [], features: [] });
        const activate = jest.spyOn(AppResolver.getInstance(), 'activateFeatures').mockResolvedValue({ activated: [FEATURE_ID] });

        expect((await fastify.inject({ method: 'GET', url: `/api/apps/${APP_ID}/features/review` })).statusCode).toBe(200);
        expect(review).toHaveBeenLastCalledWith(APP_ID, expect.anything(), undefined);
        expect((await fastify.inject({ method: 'GET', url: `/api/apps/${APP_ID}/features/review?features=${FEATURE_ID}` })).statusCode).toBe(200);
        expect(review).toHaveBeenLastCalledWith(APP_ID, expect.anything(), [FEATURE_ID]);

        const activated = await fastify.inject({ method: 'POST', url: `/api/apps/${APP_ID}/features`, payload: { features: [FEATURE_ID] } });
        expect(activated.statusCode).toBe(200);
        expect(activated.json()).toEqual({ activated: [FEATURE_ID] });
        expect(activate).toHaveBeenLastCalledWith(APP_ID, expect.anything(), [FEATURE_ID]);

        for (const payload of [{ features: [] }, {}, { features: [FEATURE_ID], sidecars: {} }, { features: [2] }]) {
            expect((await fastify.inject({ method: 'POST', url: `/api/apps/${APP_ID}/features`, payload })).statusCode).toBe(400);
        }
        expect((await fastify.inject({ method: 'POST', url: `/api/apps/${APP_ID}/features` })).statusCode).toBe(400);
        expect(activate).toHaveBeenCalledTimes(1);
    });

    // A package that no longer matches the consent is an answer with its reason, not a 500.
    it('answers a refused activation with the reason, not a 500', async () => {
        jest.spyOn(AppResolver.getInstance(), 'activateFeatures').mockRejectedValue(new AppError('invalidChecksum', 'A newer version of this app is waiting. Update first.'));

        const response = await fastify.inject({ method: 'POST', url: `/api/apps/${APP_ID}/features`, payload: { features: [FEATURE_ID] } });

        expect(response.statusCode).toBe(400);
        expect(response.json()).toMatchObject({ message: 'A newer version of this app is waiting. Update first.', readableOnUi: false });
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
