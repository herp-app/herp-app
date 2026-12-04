import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import type { IMigrationOperation } from 'herp-types';
import FileAdapter from '../../../adapters/FileAdapter.js';
import {
    ConfigTree, FIXTURE_BUNDLE, FIXTURE_BUNDLE_HID, FIXTURE_FEATURE, FIXTURE_FEATURE_FILE, FIXTURE_FEATURE_HID, FIXTURE_FEATURE_PATH, fixtureHid,
} from '../../../../test/configTree/configTree.js';
import ConfigMigrationAdapter from '../ConfigMigrationAdapter.js';
import MigrationExecutor from '../MigrationExecutor.js';
import MigrationTracker from '../MigrationTracker.js';
import { featureFolderOf } from './helpers.js';
import type { ConfigOperationContext } from './types.js';

/**
 * @file The tree scan of the feature lookup, once per run. A create of a document of
 * a feature asks featureFolderOf for the folder of the feature, and that reads the whole tree. A
 * run of operations (MigrationExecutor) remembers what that read found, so 200 creates of one
 * feature read the tree for it once. Only a read that found the feature is remembered. An
 * `ensureFeature` or `removeFeature` of the run forgets it, so a feature it writes or removes is
 * looked up again. Outside a run nothing is remembered, and each lookup reads the tree.
 *
 * The count: FileAdapter.findFile reads the whole tree through readFilesInDirectory too (the
 * writers find their document and the bundle that way). The feature lookup is the only other
 * reader of the whole tree here. So the reads of the tree root that no findFile made are the reads
 * of the feature lookup.
 */

const SECOND_BUNDLE = 'parcels';
const SECOND_BUNDLE_HID = fixtureHid('Bundle', 'secondBundle');
/** A second feature hid. In one row it lies in the second bundle first, then the run writes it into the fixture bundle. */
const SECOND_FEATURE_HID = fixtureHid('Feature', 'featureSibling');
const SECOND_FEATURE = 'customs';
/** Where the second feature lies when it belongs to the fixture bundle. */
const SECOND_FEATURE_PATH = `${FIXTURE_BUNDLE}/features/${SECOND_FEATURE}/${SECOND_FEATURE}.feature.yml`;
const SECOND_FEATURE_FILE = yaml.dump({
    _hid: SECOND_FEATURE_HID, type: 'feature', bundle: FIXTURE_BUNDLE_HID, name: SECOND_FEATURE, label: 'Customs',
});

/** A run of the executor over the config adapter of the tree, the way MigrationService wires it. */
function executorOf(tree: ConfigTree): MigrationExecutor {
    const executor = new MigrationExecutor(new MigrationTracker());
    executor.registerAdapter(new ConfigMigrationAdapter(tree.root));
    return executor;
}

/** A new menu of the fixture bundle, of the core or of a feature. */
function menu(name: string, feature?: string): IMigrationOperation {
    return { action: 'ensureMenu', params: { name, bundle: FIXTURE_BUNDLE, ...(feature ? { feature } : {}) } };
}

/** Counts the reads of the whole tree the feature lookup makes (see the file comment). */
function countFeatureScans(root: string): () => number {
    const adapter = FileAdapter.getInstance();
    const reads = jest.spyOn(adapter, 'readFilesInDirectory');
    const finds = jest.spyOn(adapter, 'findFile');
    return () => {
        const rootReads = reads.mock.calls.filter(([path]) => path === root).length;
        const rootFinds = finds.mock.calls.filter(([path]) => path === root).length;
        return rootReads - rootFinds;
    };
}

describe('the feature lookup reads the tree once per run', () => {
    let tree: ConfigTree;

    beforeEach(async () => {
        tree = await ConfigTree.create({ [FIXTURE_FEATURE_PATH]: FIXTURE_FEATURE_FILE });
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await tree.dispose();
    });

    it('counts no read for documents of the core', async () => {
        const scans = countFeatureScans(tree.root);
        await executorOf(tree).applyOperations([menu('first'), menu('second'), menu('third')]);
        expect(scans()).toBe(0);
    });

    it('reads the tree once for 200 creates of one feature in one run', async () => {
        const scans = countFeatureScans(tree.root);
        const operations = Array.from({ length: 200 }, (_unused, index) => menu(`probe${index}`, FIXTURE_FEATURE_HID));
        await executorOf(tree).applyOperations(operations);
        expect(scans()).toBe(1);
        const files = [...(await tree.snapshot()).keys()].filter((path) => path.startsWith(`${FIXTURE_BUNDLE}/features/${FIXTURE_FEATURE}/menus/`));
        expect(files).toHaveLength(200);
    }, 120_000);

    it('reads the tree once for a migration of three creates of one feature', async () => {
        const tracker = new MigrationTracker();
        jest.spyOn(tracker, 'markApplied').mockResolvedValue(undefined);
        const executor = new MigrationExecutor(tracker);
        executor.registerAdapter(new ConfigMigrationAdapter(tree.root));
        const scans = countFeatureScans(tree.root);
        const applied = await executor.execute([{
            _mid: 'probe', source: 'config', sequence: 1, bundle: FIXTURE_BUNDLE, label: 'Probe',
            operations: [menu('first', FIXTURE_FEATURE_HID), menu('second', FIXTURE_FEATURE_HID), menu('third', FIXTURE_FEATURE_HID)],
        }]);
        expect(applied).toBe(1);
        expect(scans()).toBe(1);
    });

    it('remembers nothing from one run to the next', async () => {
        const scans = countFeatureScans(tree.root);
        const executor = executorOf(tree);
        await executor.applyOperations([menu('first', FIXTURE_FEATURE_HID)]);
        await executor.applyOperations([menu('second', FIXTURE_FEATURE_HID)]);
        await executor.applyOperations([menu('third', FIXTURE_FEATURE_HID)]);
        expect(scans()).toBe(3);
    });

    it('reads the tree on every lookup outside a run', async () => {
        const scans = countFeatureScans(tree.root);
        const ctx: ConfigOperationContext = { configurationsPath: tree.root, fileAdapter: FileAdapter.getInstance() };
        expect(await featureFolderOf(ctx, FIXTURE_FEATURE_HID, FIXTURE_BUNDLE_HID)).toBe(`features/${FIXTURE_FEATURE}`);
        expect(await featureFolderOf(ctx, FIXTURE_FEATURE_HID, FIXTURE_BUNDLE_HID)).toBe(`features/${FIXTURE_FEATURE}`);
        expect(scans()).toBe(2);
    });

    it('finds the folder of a feature that an ensureFeature of the same run wrote', async () => {
        await executorOf(tree).applyOperations([
            menu('first', FIXTURE_FEATURE_HID),
            { action: 'ensureFeature', params: { _hid: SECOND_FEATURE_HID, name: SECOND_FEATURE, bundle: FIXTURE_BUNDLE, label: 'Customs' } },
            menu('second', SECOND_FEATURE_HID),
        ]);
        const files = [...(await tree.snapshot()).keys()];
        expect(files).toContain(`${FIXTURE_BUNDLE}/features/${FIXTURE_FEATURE}/menus/first.menu.yml`);
        expect(files).toContain(`${FIXTURE_BUNDLE}/features/${SECOND_FEATURE}/menus/second.menu.yml`);
    });

    it('forgets what it read after an ensureFeature of the run', async () => {
        // The first read finds the second feature only in the second bundle. The ensureFeature then
        // writes it into the fixture bundle. Remembered, the lookup would still see the copy of the
        // second bundle only and refuse the create.
        await tree.write({
            [`${SECOND_BUNDLE}/${SECOND_BUNDLE}.bundle.yml`]: yaml.dump({ _hid: SECOND_BUNDLE_HID, type: 'bundle', name: SECOND_BUNDLE, label: 'Parcels' }),
            [`${SECOND_BUNDLE}/features/${SECOND_FEATURE}/${SECOND_FEATURE}.feature.yml`]: yaml.dump({
                _hid: SECOND_FEATURE_HID, type: 'feature', bundle: SECOND_BUNDLE_HID, name: SECOND_FEATURE, label: 'Customs of parcels',
            }),
        });
        await executorOf(tree).applyOperations([
            menu('first', FIXTURE_FEATURE_HID),
            { action: 'ensureFeature', params: { _hid: SECOND_FEATURE_HID, name: SECOND_FEATURE, bundle: FIXTURE_BUNDLE, label: 'Customs' } },
            menu('second', SECOND_FEATURE_HID),
        ]);
        const files = [...(await tree.snapshot()).keys()];
        expect(files).toContain(`${FIXTURE_BUNDLE}/features/${SECOND_FEATURE}/${SECOND_FEATURE}.feature.yml`);
        expect(files).toContain(`${FIXTURE_BUNDLE}/features/${SECOND_FEATURE}/menus/second.menu.yml`);
    });

    it('answers each feature of one read with its own folder', async () => {
        // Both features lie in the tree from the start, so the first read holds both. A lookup of
        // one of them must answer its own yml from that read, not the other one.
        await tree.write({ [SECOND_FEATURE_PATH]: SECOND_FEATURE_FILE });
        const scans = countFeatureScans(tree.root);
        await executorOf(tree).applyOperations([
            menu('first', FIXTURE_FEATURE_HID),
            menu('second', SECOND_FEATURE_HID),
            menu('third', FIXTURE_FEATURE_HID),
        ]);
        expect(scans()).toBe(1);
        const files = [...(await tree.snapshot()).keys()].filter((path) => path.includes('/menus/'));
        expect(files.sort()).toEqual([
            `${FIXTURE_BUNDLE}/features/${SECOND_FEATURE}/menus/second.menu.yml`,
            `${FIXTURE_BUNDLE}/features/${FIXTURE_FEATURE}/menus/first.menu.yml`,
            `${FIXTURE_BUNDLE}/features/${FIXTURE_FEATURE}/menus/third.menu.yml`,
        ].sort());
    });

    it('reads the tree again for a feature the remembered read did not find', async () => {
        // Another writer files the yml of the second feature after the first read of the run. The
        // run never remembers a miss, so the create of the second feature still finds it.
        const operations = [menu('first', FIXTURE_FEATURE_HID), menu('second', SECOND_FEATURE_HID)];
        await executorOf(tree).applyOperations(operations, (event) => {
            if (event.index === 1 && event.status === 'done') {
                const path = Path.join(tree.root, SECOND_FEATURE_PATH);
                Fs.mkdirSync(Path.dirname(path), { recursive: true });
                Fs.writeFileSync(path, SECOND_FEATURE_FILE);
            }
        });
        const files = [...(await tree.snapshot()).keys()];
        expect(files).toContain(`${FIXTURE_BUNDLE}/features/${FIXTURE_FEATURE}/menus/first.menu.yml`);
        expect(files).toContain(`${FIXTURE_BUNDLE}/features/${SECOND_FEATURE}/menus/second.menu.yml`);
    });

    it('forgets what it read after a removeFeature of the run', async () => {
        // removeFeature unlinks the yml. Remembered, the lookup would still hand out its folder.
        const run = executorOf(tree).applyOperations([
            menu('first', FIXTURE_FEATURE_HID),
            { action: 'removeFeature', params: { name: FIXTURE_FEATURE, bundle: FIXTURE_BUNDLE } },
            menu('second', FIXTURE_FEATURE_HID),
        ]);
        await expect(run).rejects.toThrow('the yml of a feature must lie in the configuration tree before a document of it is created');
        const files = [...(await tree.snapshot()).keys()];
        expect(files).toContain(`${FIXTURE_BUNDLE}/features/${FIXTURE_FEATURE}/menus/first.menu.yml`);
        expect(files).not.toContain(FIXTURE_FEATURE_PATH);
        expect(files).not.toContain(`${FIXTURE_BUNDLE}/features/${FIXTURE_FEATURE}/menus/second.menu.yml`);
    });
});
