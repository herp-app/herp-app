import type { IConfigTypeInfo } from 'herp-types';
import { CONFIG_TYPES } from 'herp-types';
import Fastify from 'fastify';
import { registerRoutes } from './index.js';

/**
 * @file Ties the REST paths of the config type table to the routes the api registers: every row with
 * a `restPath` has a GET list route and a GET-by-hid route at exactly that path, so the web can build
 * its fetch paths from the table. Only the routing table is read, no route is called.
 */

const ROWS: ReadonlyArray<IConfigTypeInfo> = CONFIG_TYPES;

const SERVED_BY_HID = ROWS.flatMap(({ type, restPath }) => (restPath === undefined ? [] : [{ type, restPath }]));

describe('config type routes', () => {
    const fastify = Fastify();

    /** Whether the api has a GET route with exactly this url. */
    const hasGetRoute = (url: string): boolean => fastify.hasRoute({ method: 'GET', url });

    beforeAll(async () => {
        registerRoutes(fastify);
        await fastify.ready();
    });

    afterAll(async () => {
        await fastify.close();
    });

    it.each(SERVED_BY_HID)('$type has a GET list route at $restPath', ({ restPath }) => {
        expect(hasGetRoute(`/api${restPath}`)).toBe(true);
    });

    it.each(SERVED_BY_HID)('$type has a GET-by-hid route below $restPath', ({ restPath }) => {
        expect(hasGetRoute(`/api${restPath}/:id`)).toBe(true);
    });

    // Served by something other than their hid, if at all: translation by language, appSettings by
    // app id, counter by name; appInstance, list and feature have no route (a feature is maintained
    // in the yml and read by server code only).
    it('names the rows without a restPath', () => {
        const withoutRestPath = ROWS.filter(({ restPath }) => restPath === undefined).map(({ type }) => type);

        expect(withoutRestPath).toEqual(['translation', 'appInstance', 'appSettings', 'list', 'counter', 'feature']);
    });

    // Routes are case-sensitive, and these paths are not the lower-case plural of their type.
    it.each([
        { type: 'fieldWidget', restPath: '/fieldWidgets', guess: '/fieldwidgets' },
        { type: 'fieldWidgetType', restPath: '/fieldWidgets/types', guess: '/fieldwidgettypes' },
        { type: 'layoutEmbedded', restPath: '/layouts/embedded', guess: '/layoutembeddeds' },
    ])('pins $type at exactly $restPath', ({ type, restPath, guess }) => {
        expect(ROWS.find((row) => row.type === type)?.restPath).toBe(restPath);
        expect(hasGetRoute(`/api${guess}`)).toBe(false);
        expect(hasGetRoute(`/api${guess}/:id`)).toBe(false);
    });
});
