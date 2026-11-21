import type { FastifyInstance, HTTPMethods } from 'fastify';
import nconf from 'nconf';
import { CLOUD_TRANSFER_ROUTES } from 'herp-types/cloud';
import { buildRestApp } from '../../../../test/restHarness.js';
import { CLOUD_TUNNEL_ROUTES, isCloudTunnelAppPath, isCloudTunnelAppRoute, isCloudTunnelContentAccess, isCloudTunnelPath, isCloudTunnelRoute } from './tunnelRoutes.js';

/**
 * @file Spec of the cloud tunnel's route allowlist: what passes, and what never does — the admin
 * plane, unauthenticated routes, app settings, local apps and every encoding trick. An app's public
 * prefix reaches only that app's api proxy route. Every transfer route is on the list.
 */

/** A concrete path of a route pattern, every parameter filled with `value`. */
function concrete(url: string, value: string = 'x'): string {
    return url.split('/').map((segment) => (segment.startsWith(':') ? value : segment)).join('/');
}

/**
 * The tunnel's path allowlist: the data plane only, matched by method and route, and nothing an
 * encoding could turn into another route.
 */
describe('tunnelRoutes', () => {

    it('lists every transfer route, so a large file never reaches a route the envelope could not', () => {
        for (const route of CLOUD_TRANSFER_ROUTES) {
            expect(CLOUD_TUNNEL_ROUTES).toContainEqual({ method: route.method, url: route.url });
        }
    });

    describe('the listed routes', () => {
        let app: FastifyInstance;

        beforeAll(async () => {
            nconf.set('cloud', { enabled: true });
            app = await buildRestApp();
        });

        afterAll(async () => {
            nconf.set('cloud', undefined);
            await app?.close();
        });

        it('are routes the REST stack registers, each once', () => {
            const missing = CLOUD_TUNNEL_ROUTES.filter((route) => !app.hasRoute({ method: route.method as HTTPMethods, url: route.url }));
            expect(missing).toEqual([]);
            const keys = CLOUD_TUNNEL_ROUTES.map((route) => `${route.method} ${route.url}`);
            expect(new Set(keys).size).toBe(keys.length);
        });

        it('all authenticate a user: none answers without credentials', async () => {
            for (const route of CLOUD_TUNNEL_ROUTES) {
                const response = await app.inject({ method: route.method, url: concrete(route.url) });
                expect({ route: `${route.method} ${route.url}`, status: response.statusCode }).toEqual({ route: `${route.method} ${route.url}`, status: 401 });
            }
        });

        it('include the app api proxy route a public prefix is routed to', () => {
            for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) {
                expect(app.hasRoute({ method, url: '/apps/:app/api/*' })).toBe(true);
            }
        });

        it('stay under /api and away from the admin plane', () => {
            const adminPlane = /^\/api\/(cloud|apps|install|configuration|permissions|bundles|entities|fields|fieldWidgets|forms|views|displays|dashboards|layouts|menus|personas|contexts|translations|assetTypes|system-log-messages|collaboration|formsCollaboration|notifications)(\/|$)|^\/api\/system\/(?!version$)|^\/api\/users\/(?!info$)|^\/api\/workflows\/(?!:id\/trigger(-info)?$)|^\/api\/timelines\/(?!:id\/feed\/:parentHid$)/;
            for (const route of CLOUD_TUNNEL_ROUTES) {
                expect(route.url.startsWith('/api/')).toBe(true);
                expect({ url: route.url, adminPlane: adminPlane.test(route.url) }).toEqual({ url: route.url, adminPlane: false });
            }
        });
    });

    describe('isCloudTunnelPath', () => {
        it.each([
            ['GET', '/api/users/info'],
            ['GET', '/api/system/version'],
            ['GET', '/api/content/his/order'],
            ['POST', '/api/content/his/order'],
            ['GET', '/api/content/system/users/Content__system__users.6ace02129dfd2ab0d4abfe30'],
            ['PUT', '/api/content/his/order/Content__his__order.6ace02123af550b0a7846545'],
            ['DELETE', '/api/content/his/order/Content__his__order.6ace02123af550b0a7846545'],
            ['GET', '/api/content/his/order/filter-schema'],
            ['POST', '/api/content/search'],
            ['GET', '/api/assets/Asset.6ace02123af550b0a7846545/blob'],
            ['PATCH', '/api/vocabularies/colours/terms/red'],
            ['POST', '/api/comments/Content__his__order.6ace02123af550b0a7846545'],
            ['POST', '/api/workflows/Workflow.6ace02123af550b0a7846545/trigger'],
            ['GET', '/api/content/his/order/a%20b'],
        ])('lets %s %s through', (method, path) => {
            expect(isCloudTunnelPath(method, path)).toBe(true);
        });

        it.each([
            // The admin plane and Cloud Connect itself.
            ['GET', '/api/cloud/status'],
            ['POST', '/api/cloud/claim'],
            ['GET', '/api/system/update'],
            ['POST', '/api/system/restart'],
            ['POST', '/api/system/migrations/x/run'],
            ['POST', '/api/apps/managed'],
            // App settings: the admin's and the app's own — both stay local.
            ['GET', '/api/apps/App.6ace02123af550b0a7846545/settings'],
            ['PUT', '/api/apps/App.6ace02123af550b0a7846545/settings'],
            ['GET', '/api/apps/self/settings'],
            ['POST', '/api/configuration/reload'],
            ['PUT', '/api/workflows/Workflow.6ace02123af550b0a7846545'],
            ['GET', '/api/permissions'],
            // Routes that authenticate nobody.
            ['POST', '/api/users/login'],
            ['POST', '/api/users/refresh'],
            ['POST', '/api/install'],
            ['POST', '/api/apps/register'],
            ['GET', '/api/health'],
            ['POST', '/api/system/update/report'],
            // Local apps and the UI.
            ['GET', '/apps/mcp/api/tools'],
            ['GET', '/apps/x/ui'],
            ['GET', '/'],
            ['GET', '/index.html'],
            ['GET', '/documentation'],
            // A listed path with another method.
            ['POST', '/api/users/info'],
            ['DELETE', '/api/content/search'],
            // Case, slashes and dot segments.
            ['GET', '/API/users/info'],
            ['GET', '/api/Users/info'],
            ['GET', '/api/users/info/'],
            ['GET', '/api//users/info'],
            ['GET', '//api/users/info'],
            ['GET', '/api/content/his//order'],
            ['GET', '/api/content/his/order/../../cloud/status'],
            ['GET', '/api/content/./his/order'],
            ['GET', '/api/content\\his/order'],
            ['GET', 'api/users/info'],
            // Encodings the router would decode into a parameter.
            ['GET', '/api/content/his/order/%2e%2e'],
            ['GET', '/api/content/his/order/%2E'],
            ['GET', '/api/content/his/a%2Fb'],
            ['GET', '/api/content/his/a%2fb'],
            ['GET', '/api/content/his/a%5Cb'],
            ['GET', '/api/content/his/a%00b'],
            ['GET', '/api/content/his/a%0Ab'],
            ['GET', '/api/content/his/%zz'],
            ['GET', '/api/content/his/%'],
            ['GET', '/api/users/%69nfo'],
        ])('refuses %s %s', (method, path) => {
            expect(isCloudTunnelPath(method, path)).toBe(false);
        });
    });

    describe('isCloudTunnelContentAccess', () => {
        it.each([
            ['GET', 'system', 'users'],
            ['GET', 'system', 'userApiKeys'],
            ['GET', 'system', 'roles'],
            ['POST', 'his', 'order'],
            ['PUT', 'his', 'users'],
            ['DELETE', 'other', 'userApiKeys'],
            ['PUT', 'System', 'users'],
            // Routes that name no content type.
            ['POST', undefined, undefined],
            ['PATCH', undefined, 'users'],
        ])('lets %s on %s/%s through', (method, bundleName, entityName) => {
            expect(isCloudTunnelContentAccess(method, bundleName, entityName)).toBe(true);
        });

        it.each([
            ['PUT', 'system', 'users'],
            ['POST', 'system', 'users'],
            ['DELETE', 'system', 'users'],
            ['POST', 'system', 'roles'],
            ['PUT', 'system', 'tenants'],
            ['POST', 'system', 'userApiKeys'],
            ['PUT', 'system', 'userApiKeys'],
            ['DELETE', 'system', 'userApiKeys'],
            ['DELETE', 'system', 'userDevicesLoggedIn'],
            ['PATCH', 'system', 'users'],
        ])('refuses %s on %s/%s: the guarded system entities are read-only', (method, bundleName, entityName) => {
            expect(isCloudTunnelContentAccess(method, bundleName, entityName)).toBe(false);
        });
    });

    describe('isCloudTunnelRoute', () => {
        it('takes the listed method and pattern only, and no route at all is no listed route', () => {
            expect(isCloudTunnelRoute('GET', '/api/content/:bundleName/:entityName/:id')).toBe(true);
            expect(isCloudTunnelRoute('POST', '/api/content/:bundleName/:entityName/:id')).toBe(false);
            expect(isCloudTunnelRoute('GET', '/api/content/:bundle/:entity/:id')).toBe(false);
            expect(isCloudTunnelRoute('GET', '/:asset')).toBe(false);
            expect(isCloudTunnelRoute('GET', '/*')).toBe(false);
            expect(isCloudTunnelRoute('GET', undefined)).toBe(false);
        });
    });

    describe('public app paths', () => {
        it.each(['', '/orders', '/orders/42', '/a%20b'])('lets the rest %p through', (rest) => {
            expect(isCloudTunnelAppPath(rest)).toBe(true);
        });

        it.each(['orders', '/', '/orders/', '//orders', '/a%2Fb', '/a%5Cb', '/a\\b', '/..', '/%2e%2e', '/a%00'])('refuses the rest %p', (rest) => {
            expect(isCloudTunnelAppPath(rest)).toBe(false);
        });

        it('accepts only the api proxy route of the routed app', () => {
            expect(isCloudTunnelAppRoute('/apps/:app/api/*', { app: 'gateway', '*': 'orders' }, 'gateway')).toBe(true);
            expect(isCloudTunnelAppRoute('/apps/:app/api', { app: 'gateway' }, 'gateway')).toBe(true);
            expect(isCloudTunnelAppRoute('/apps/:app/api/*', { app: 'mcp' }, 'gateway')).toBe(false);
            expect(isCloudTunnelAppRoute('/apps/:app/ui/*', { app: 'gateway' }, 'gateway')).toBe(false);
            expect(isCloudTunnelAppRoute('/api/users/info', {}, 'gateway')).toBe(false);
            expect(isCloudTunnelAppRoute(undefined, { app: 'gateway' }, 'gateway')).toBe(false);
        });
    });
});
