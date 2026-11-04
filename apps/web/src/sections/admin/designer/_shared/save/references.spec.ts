import { describe, expect, it } from 'vitest';
import { ENDPOINTS, type ResourceType } from './references';

/**
 * @file Pins the endpoints DesignerSave writes to, key by key: they are read
 * from the CONFIG_TYPES rows, and a row must not move a save target unnoticed.
 */

const EXPECTED: Record<ResourceType, string> = {
    field: '/fields',
    form: '/forms',
    layout: '/layouts',
    display: '/displays',
    dashboard: '/dashboards',
    menu: '/menus',
    inputWidget: '/fieldWidgets',
    displayWidget: '/fieldWidgets',
    entity: '/entities',
    assetType: '/asset-types',
    layoutEmbedded: '/layouts/embedded',
    view: '/views',
    workflow: '/workflows',
};

describe('ENDPOINTS', () => {
    it.each(Object.entries(EXPECTED))('%s saves to %s', (type, endpoint) => {
        expect(ENDPOINTS).toHaveProperty(type, endpoint);
    });

    it('has an endpoint for exactly those resource types', () => {
        expect(Object.keys(ENDPOINTS).sort()).toEqual(Object.keys(EXPECTED).sort());
    });
});
