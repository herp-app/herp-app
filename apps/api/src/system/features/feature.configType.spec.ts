import * as yaml from 'js-yaml';
import type { IMigrationOperationParams } from 'herp-types';
import { ConfigTree, FIXTURE_BUNDLE, FIXTURE_BUNDLE_HID, fixtureHid } from '../../../test/configTree/configTree.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';

/**
 * @file Feature as a configuration type, through the migration executor: `ensureFeature` files a new
 * feature in a folder of its own (`<bundle>/features/<name>/<name>.feature.yml`), updates one in
 * place wherever its file lies, and treats a cleared value like a missing key. An update picks the
 * document by bundle, name and type, so a namesake of another bundle in the same file is left alone.
 * `removeFeature` unlinks the file. A capture emits a feature before every other document type.
 */

type Document = Record<string, unknown>;

const FEATURE_HID = fixtureHid('Feature', 'feature');
const SIBLING_HID = fixtureHid('Feature', 'featureSibling');
const NAMESAKE_HID = fixtureHid('Feature', 'featureNamesake');
const SECOND_BUNDLE_HID = fixtureHid('Bundle', 'secondBundle');

const FEATURE_PATH = `${FIXTURE_BUNDLE}/features/supplierData/supplierData.feature.yml`;

const IDENTITY: IMigrationOperationParams = { name: 'supplierData', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID };

const FULL: IMigrationOperationParams = {
    ...IDENTITY,
    _hid: FEATURE_HID,
    label: 'Supplier data',
    description: 'Supplier prices and delivery times per variant.',
    enabledByDefault: true,
    requires: [
        { bundle: SECOND_BUNDLE_HID, label: 'Parcels' },
        { bundle: FIXTURE_BUNDLE_HID, feature: SIBLING_HID },
    ],
};

describe('feature as a configuration type', () => {
    let tree: ConfigTree;

    async function documentAt(path: string): Promise<Document | undefined> {
        const content = await tree.read(path);
        return content === undefined ? undefined : yaml.load(content) as Document;
    }

    beforeEach(async () => {
        tree = await ConfigTree.create();
    });

    afterEach(async () => {
        await tree.dispose();
    });

    it('is written and removed through migration operations of its own', () => {
        expect(tree.supports('ensureFeature')).toBe(true);
        expect(tree.supports('removeFeature')).toBe(true);
    });

    it('is the first document type a capture emits', () => {
        expect(ConfigTypeRegistry.getInstance().captureEntries()[0]).toEqual({ type: 'feature', action: 'ensureFeature', order: 5 });
    });

    it('files a new feature in a folder of its own', async () => {
        expect(await tree.classify('ensureFeature', FULL)).toBe('create');
        expect(await tree.apply('ensureFeature', FULL)).toBe('ok');

        const document = await documentAt(FEATURE_PATH);
        expect(document).toEqual({
            _hid: FEATURE_HID,
            type: 'feature',
            bundle: FIXTURE_BUNDLE_HID,
            name: 'supplierData',
            label: 'Supplier data',
            description: 'Supplier prices and delivery times per variant.',
            enabledByDefault: true,
            requires: [
                { bundle: SECOND_BUNDLE_HID, label: 'Parcels' },
                { bundle: FIXTURE_BUNDLE_HID, feature: SIBLING_HID },
            ],
        });
        expect(Object.keys(document ?? {})).toEqual(['_hid', 'type', 'bundle', 'name', 'label', 'description', 'enabledByDefault', 'requires']);
        expect(await tree.classify('ensureFeature', FULL)).toBe('unchanged');
    });

    it('writes only what holds a value', async () => {
        expect(await tree.apply('ensureFeature', { ...IDENTITY, _hid: FEATURE_HID, description: '', enabledByDefault: false, requires: [] })).toBe('ok');
        expect(await documentAt(FEATURE_PATH)).toEqual({
            _hid: FEATURE_HID, type: 'feature', bundle: FIXTURE_BUNDLE_HID, name: 'supplierData', label: 'supplierData',
        });
        // A cleared value equals a missing key, so sending it again is no change.
        expect(await tree.classify('ensureFeature', { ...IDENTITY, description: '', enabledByDefault: false, requires: [] })).toBe('unchanged');
    });

    it('updates a feature in place, wherever its file lies', async () => {
        const handFiled = `${FIXTURE_BUNDLE}/extras/supplier.yml`;
        await tree.write({
            [handFiled]: yaml.dump({ _hid: FEATURE_HID, type: 'feature', bundle: FIXTURE_BUNDLE_HID, name: 'supplierData', label: 'Old label', enabledByDefault: true }),
        });

        const changed = { ...IDENTITY, label: 'Supplier data', description: 'Now with a description.' };
        expect(await tree.classify('ensureFeature', changed)).toBe('update');
        expect(await tree.apply('ensureFeature', changed)).toBe('ok');

        expect(await documentAt(handFiled)).toEqual({
            _hid: FEATURE_HID, type: 'feature', bundle: FIXTURE_BUNDLE_HID, name: 'supplierData', label: 'Supplier data',
            enabledByDefault: true, description: 'Now with a description.',
        });
        // The writer never moves a file: no second document in the folder of the feature.
        expect(await tree.read(FEATURE_PATH)).toBeUndefined();
    });

    it('deletes a key for a cleared value and leaves a key alone that is not sent', async () => {
        expect(await tree.apply('ensureFeature', FULL)).toBe('ok');

        const cleared = { ...IDENTITY, description: '', enabledByDefault: false, requires: [] };
        expect(await tree.classify('ensureFeature', cleared)).toBe('update');
        expect(await tree.apply('ensureFeature', cleared)).toBe('ok');
        expect(await documentAt(FEATURE_PATH)).toEqual({
            _hid: FEATURE_HID, type: 'feature', bundle: FIXTURE_BUNDLE_HID, name: 'supplierData', label: 'Supplier data',
        });

        expect(await tree.apply('ensureFeature', FULL)).toBe('ok');
        expect(await tree.apply('ensureFeature', { ...IDENTITY, label: 'Renamed' })).toBe('ok');
        expect(await documentAt(FEATURE_PATH)).toMatchObject({ label: 'Renamed', enabledByDefault: true, description: FULL.description, requires: FULL.requires });
    });

    it('keeps a feature of the same name in another bundle apart', async () => {
        await tree.write({
            'parcels/parcels.bundle.yml': yaml.dump({ _hid: SECOND_BUNDLE_HID, type: 'bundle', name: 'parcels', label: 'Parcels' }),
        });
        expect(await tree.apply('ensureFeature', FULL)).toBe('ok');
        expect(await tree.apply('ensureFeature', { name: 'supplierData', bundle: 'parcels', bundleHid: SECOND_BUNDLE_HID, _hid: NAMESAKE_HID, label: 'Supplier data of parcels' })).toBe('ok');

        expect(await documentAt(FEATURE_PATH)).toMatchObject({ _hid: FEATURE_HID, bundle: FIXTURE_BUNDLE_HID, label: 'Supplier data' });
        expect(await documentAt('parcels/features/supplierData/supplierData.feature.yml')).toMatchObject({ _hid: NAMESAKE_HID, bundle: SECOND_BUNDLE_HID, label: 'Supplier data of parcels' });
    });

    it('writes a feature back by its bundle too: a namesake of another bundle in the same file stays as it is', async () => {
        // One hand-built file holds both documents. The namesake of the other bundle comes first.
        const shared = `${FIXTURE_BUNDLE}/shared/features.yml`;
        const namesake = yaml.dump({ _hid: NAMESAKE_HID, type: 'feature', bundle: SECOND_BUNDLE_HID, name: 'supplierData', label: 'Supplier data of parcels' });
        const own = { _hid: FEATURE_HID, type: 'feature', bundle: FIXTURE_BUNDLE_HID, name: 'supplierData', label: 'Old label' };
        await tree.write({ [shared]: `${namesake}---\n${yaml.dump(own)}` });

        expect(await tree.apply('ensureFeature', { ...IDENTITY, label: 'Supplier data' })).toBe('ok');

        // The rewrite leads every document with a separator. The bytes of the namesake are the same.
        expect(await tree.read(shared)).toBe(`\n---\n${namesake}\n---\n${yaml.dump({ ...own, label: 'Supplier data' })}`);
    });

    it('removes a feature by unlinking its file', async () => {
        expect(await tree.apply('ensureFeature', FULL)).toBe('ok');
        expect(await tree.apply('removeFeature', IDENTITY)).toBe('ok');
        expect(await tree.read(FEATURE_PATH)).toBeUndefined();
        expect(await tree.apply('removeFeature', IDENTITY)).toBe('error: Adapter "config" failed on action "removeFeature": Feature "supplierData" not found');
    });
});
