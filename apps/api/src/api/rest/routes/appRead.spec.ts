import Fastify from 'fastify';
import type { IApp } from '../../../system/apps/model/App.js';
import type User from '../../../system/user/User.js';
import TestSetup from '../../../../test/TestSetup.js';
import ContentGenerator from '../../../../test/ContentGenerator.js';
import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import AppService from '../../../system/apps/AppService.js';
import { errorHandling } from '../general/errorHandling.js';
import { routeApps } from './app.js';

/**
 * @file Spec of the app read over its routes, through the real resolver and the records the app
 * service loads: one app (`GET /api/apps/:id`) and the list (`GET /api/apps`) carry `hasFeatures`,
 * whether the consented package ships features, and leave it out where the record has none.
 */

describe('the app read', () => {
    const test = new TestSetup();
    const fastify = Fastify();
    const featured: IApp = { ...ConfigurationGenerator.apps.app(), installed: true, hasFeatures: true };
    const plain: IApp = { ...ConfigurationGenerator.apps.app(), installed: true };
    let reader: User;

    beforeAll(async () => {
        test.addConfiguration(ContentGenerator.users.user());
        test.addConfiguration(featured);
        test.addConfiguration(plain);
        await test.beforeAll();
        await AppService.getInstance().init();
        reader = test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission('App', ['read'])]));

        errorHandling(fastify);
        // Stands in for the authentication, which sets the verified user.
        fastify.addHook('onRequest', (request, _reply, done) => {
            request.User = reader;
            done();
        });
        routeApps(fastify);
        await fastify.ready();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await fastify.close();
        await test.afterAll();
    });

    it('answers one app and the list with whether the consented package ships features', async () => {
        const one = await fastify.inject({ method: 'GET', url: `/api/apps/${String(featured._hid)}` });
        const other = await fastify.inject({ method: 'GET', url: `/api/apps/${String(plain._hid)}` });
        const list = await fastify.inject({ method: 'GET', url: '/api/apps' });

        expect(one.statusCode).toBe(200);
        expect(one.json()).toMatchObject({ _hid: String(featured._hid), hasFeatures: true });
        expect(other.json()).not.toHaveProperty('hasFeatures');
        const listed = list.json<{ data: Array<Partial<IApp>> }>().data;
        expect(listed.find((app) => app._hid === featured._hid)).toMatchObject({ hasFeatures: true });
        expect(listed.find((app) => app._hid === plain._hid)).not.toHaveProperty('hasFeatures');
    });
});
