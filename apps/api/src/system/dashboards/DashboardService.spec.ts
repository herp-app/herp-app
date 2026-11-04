import { jest } from '@jest/globals';
import TestSetup from '../../../test/TestSetup.js';
import { legacyDashboardParams } from '../../../test/configTypes/legacyDescriptors.js';
import type { LayoutField } from '../layout/Layout.js';
import MigrationService from '../migrations/MigrationService.js';
import type { IDashboard } from './Dashboard.js';
import DashboardService from './DashboardService.js';

/**
 * @file DashboardService builds the `ensureDashboard` params of a create and an update through the
 * registered Dashboard descriptor (ConfigTypeRegistry.toParams) — the object its former
 * hand-written builder built (legacyDashboardParams), key order included.
 */

const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
const DASHBOARD = 'Dashboard.6ae8687eab91ce7bb7cce506';
const LAYOUT = 'Layout.6ae8688f37e3bb445485d01b';
// The api's ILayoutConfiguration still types a slot element as a hid; the schema builds the element block.
const LAYOUTS = [{ layout: LAYOUT, slots: [{ slotId: 'main', element: { text: { body: 'Parcels of the day', wrapper: 'plain' } } }] }] as unknown as LayoutField;

describe('DashboardService', () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it('a create and an update hand the migration the params the former builder built, key order included', async () => {
        const service = DashboardService.getInstance();
        await service.init();
        // TestSetup's stand-in: spying on it again hands back the very spy, typed.
        const migrate = jest.spyOn(MigrationService.getInstance(), 'createAndApplyMigration');
        // The params of the one operation the last save handed MigrationService.
        const lastParams = () => {
            const calls = migrate.mock.calls;
            return calls[calls.length - 1][3][0].params;
        };
        const dashboard: IDashboard = {
            _hid: DASHBOARD,
            type: 'dashboard',
            bundle: SYSTEM_BUNDLE,
            name: 'parcelsOverview',
            label: 'Parcels',
            description: 'The parcels of the day',
            layouts: LAYOUTS,
        };

        const created = await service.createDashboard(dashboard);
        const createParams = lastParams();
        expect(Object.entries(createParams)).toEqual(Object.entries(legacyDashboardParams(created.values, 'system')));
        expect(createParams).toStrictEqual(legacyDashboardParams(created.values, 'system'));
        expect(createParams).toMatchObject({ _hid: DASHBOARD, bundle: 'system', bundleHid: SYSTEM_BUNDLE, label: 'Parcels', description: 'The parcels of the day' });

        const updated = await service.updateDashboard(DASHBOARD, { ...dashboard, label: 'Open parcels', description: undefined });
        const updateParams = lastParams();
        expect(Object.entries(updateParams)).toEqual(Object.entries(legacyDashboardParams(updated.values, 'system')));
        expect(updateParams).toStrictEqual(legacyDashboardParams(updated.values, 'system'));
        expect(updateParams).toMatchObject({ _hid: DASHBOARD, label: 'Open parcels' });
    });
});
