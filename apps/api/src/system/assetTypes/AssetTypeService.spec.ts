import { jest } from '@jest/globals';
import TestSetup from '../../../test/TestSetup.js';
import { fixtureHid } from '../../../test/configSafetyNet/configTree.js';
import MigrationService from '../migrations/MigrationService.js';
import type { IAssetType } from './AssetType.js';
import AssetTypeService from './AssetTypeService.js';

/**
 * @file AssetTypeService, a registered configuration type, keeps its hand-written `ensureAssetType`
 * params: their key order (the description before `allowed`) is what a written migration file shows,
 * and `toParams` would change it.
 */

const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
const ASSET_TYPE = fixtureHid('AssetType', 'assetType');
const PARAM_ORDER = [
    '_hid', 'name', 'bundle', 'bundleHid', 'label', 'description', 'allowed', 'fields', 'viewer', 'previewService', 'constraints', 'versioning',
];

describe('AssetTypeService', () => {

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

    it('a create and an update hand the migration its own params, the description before `allowed`', async () => {
        const service = AssetTypeService.getInstance();
        // TestSetup's stand-in: spying on it again hands back the very spy, typed.
        const migrate = jest.spyOn(MigrationService.getInstance(), 'createAndApplyMigration');
        // The operation the last save handed MigrationService.
        const lastOperation = () => {
            const calls = migrate.mock.calls;
            return calls[calls.length - 1][3][0];
        };
        const assetType: IAssetType = {
            _hid: ASSET_TYPE,
            type: 'assetType',
            bundle: SYSTEM_BUNDLE,
            name: 'deliveryNotes',
            label: 'Delivery notes',
            description: 'Signed delivery notes',
            allowed: { extensions: ['pdf'] },
        };

        const created = await service.createAssetType(assetType);
        expect(lastOperation().action).toBe('ensureAssetType');
        expect(Object.keys(lastOperation().params)).toEqual(PARAM_ORDER);
        expect(lastOperation().params).toMatchObject({
            _hid: ASSET_TYPE, name: 'deliveryNotes', bundle: 'system', bundleHid: SYSTEM_BUNDLE, label: 'Delivery notes',
            description: 'Signed delivery notes', allowed: created.values.allowed,
        });

        await service.updateAssetType(ASSET_TYPE, { ...assetType, label: 'Notes', allowed: { extensions: ['pdf', 'png'] } });
        expect(lastOperation().action).toBe('ensureAssetType');
        expect(Object.keys(lastOperation().params)).toEqual(PARAM_ORDER);
        expect(lastOperation().params).toMatchObject({ _hid: ASSET_TYPE, label: 'Notes', allowed: { extensions: ['pdf', 'png'] } });
    });
});
