import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import type { IMigrationOperation } from 'herp-types';
import { SAFETY_BUNDLE, SAFETY_BUNDLE_FILE, SAFETY_BUNDLE_HID, SAFETY_BUNDLE_PATH, fixtureHid } from '../../../test/configSafetyNet/configTree.js';
import { tempBase, writeTree } from '../../../test/configTypes/twinTrees.js';
import { LEGACY_PAIRS, menuDescriptor, timelineSinceB3cPair } from '../../../test/configTypes/legacyDescriptors.js';
import { everyRowProbe } from '../../../test/configTypes/probeDescriptors.js';
import {
    captureDelivery, captureTree, copySource, pairedOperations, readDocuments, replay, textsOf, type IReplayResult,
} from '../../../test/configTypes/replay.js';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { defineConfigType, type IMigrationPersistence } from './defineConfigType.js';

/**
 * @file Replay proof of the generic configuration operations (D5): every bundle of a configuration
 * tree is captured and its timeline, view, assetType, menu, workflow, fieldWidgetType and
 * layoutEmbedded operations are applied through the legacy writers and through the generic
 * operations, onto an empty tree and onto a copy of the tree itself; app deliveries likewise, grouped
 * per bundle as an installation groups them. Both sides must leave identical trees, results, change
 * kinds and log lines; the capture itself must stay the same with every migration type registered in
 * ConfigTypeRegistry as its CONFIG_TYPES row states it (B2c). B3c: a tree's timelines replayed
 * onto the tree itself by Timeline as it stood before B3c and as it is leave the same tree — their
 * ymls hold the counts the load saved back (H1), so writing the counts changes nothing a tree holds;
 * only a delivered value that differs shows. Always runs on a small fixture tree (mixed
 * multi-document file, hand-written key order, soft-deleted documents, a delivered soft-deleted
 * menu); real trees are local and opt in:
 *
 *   HERP_CONFIG_REPLAY_TREES=<tree>[:<tree>…]   installed trees, e.g. apps/api/configurations/his
 *   HERP_CONFIG_REPLAY_APPS=<dir>[:<dir>…]      app config folders, delivered onto the first tree
 *
 * Sources are only read (copied into the OS temp folder first).
 */

const TREES = (process.env.HERP_CONFIG_REPLAY_TREES ?? '').split(Path.delimiter).filter(Boolean);
const APPS = (process.env.HERP_CONFIG_REPLAY_APPS ?? '').split(Path.delimiter).filter(Boolean);
const TIMEOUT = 30 * 60 * 1000;

const ENTITY = fixtureHid('Entity', 'entity');
const doc = (type: string, prefix: string, hex: Parameters<typeof fixtureHid>[1], name: string, values: Record<string, unknown> = {}): string => (
    yaml.dump({ _hid: fixtureHid(prefix, hex), type, bundle: SAFETY_BUNDLE_HID, name, label: name, ...values })
);

/** A bundle holding every replayed type in the shapes a real tree has them. */
const FIXTURE = {
    [SAFETY_BUNDLE_PATH]: SAFETY_BUNDLE_FILE,
    [`${SAFETY_BUNDLE}/views/parcels.view.yml`]: [
        '# A view with its menus, as his keeps them',
        doc('view', 'View', 'viewDoc', 'parcels', { entity: ENTITY, defaultLimit: 0, predefinedFilters: [] }),
        doc('menu', 'Menu', 'menuDoc', 'parcels', { weight: 2, action: { link: fixtureHid('View', 'viewDoc') } }),
        doc('menu', 'Menu', 'menuSibling', 'parcelsOpen', { parent: fixtureHid('Menu', 'menuDoc'), deleted: true }),
    ].join('---\n'),
    [`${SAFETY_BUNDLE}/timelines/parcel.timeline.yml`]: [
        'type: timeline',
        `_hid: ${fixtureHid('Timeline', 'timeline')}`,
        `bundle: ${SAFETY_BUNDLE_HID}`,
        'name: parcel',
        'pageSize: 50 # written back at load',
        `target: ${ENTITY}`,
        'label: Parcel',
        '',
    ].join('\n'),
    [`${SAFETY_BUNDLE}/assetTypes/notes.assetType.yml`]: doc('assetType', 'AssetType', 'assetType', 'notes', { allowed: { extensions: ['pdf'] }, versioning: {} }),
    [`${SAFETY_BUNDLE}/workflows/notify.workflow.yml`]: doc('workflow', 'Workflow', 'workflow', 'notify', { debug: false, nodes: [{ id: 'a' }], edges: [] }),
    [`${SAFETY_BUNDLE}/fieldWidgetTypes/price.fieldWidgetType.yml`]: doc('fieldWidgetType', 'FieldWidgetType', 'fieldWidgetType', 'price', { multiple: false, description: '' }),
    [`${SAFETY_BUNDLE}/layouts/actions.layoutEmbedded.yml`]: doc('layoutEmbedded', 'LayoutEmbedded', 'layoutEmbedded', 'actions', { embeddedType: null }),
};

/** An app delivery of the fixture's timeline with another page size (B3c). */
const TIMELINE_DELIVERY = {
    'config/timelines/parcel.timeline.yml': doc('timeline', 'Timeline', 'timeline', 'parcel', { label: 'Parcel', pageSize: 20, target: ENTITY }),
};

/** An app delivery: a menu shipped soft-deleted into the fixture's bundle (backup's dashboard menu, C1). */
const DELIVERY = {
    'config/menus/backupDashboard.menu.yml': doc('menu', 'Menu', 'neighbourMenu', 'backupDashboard', { deleted: true }),
    'config/views/parcels.view.yml': doc('view', 'View', 'viewDoc', 'parcels', { label: 'Delivered', description: 'From the app' }),
};

/**
 * Replay `sourceRoot` (an installed tree, or an app delivery onto `target`) onto an empty tree and
 * onto the target (the tree itself when none). A fixture must yield operations; a local tree may
 * hold none of the replayed types.
 */
async function expectReplay(sourceRoot: string, installed: boolean, target: string | undefined, knownBundles: Array<Record<string, unknown>>, fixture: boolean): Promise<void> {
    const source = await copySource(sourceRoot);
    const targetCopy = target ? await copySource(target) : undefined;
    try {
        const documents = await readDocuments(source, installed);
        const capture = (): Array<IMigrationOperation> => (installed ? captureTree(documents) : captureDelivery(documents, knownBundles));
        const captured = capture();
        ConfigTypeRegistry.getInstance().resetForTests(everyRowProbe());
        try {
            expect(capture()).toEqual(captured);
        } finally {
            ConfigTypeRegistry.getInstance().resetForTests();
        }
        const operations = pairedOperations(captured);
        if (fixture) {
            expect(operations.length).toBeGreaterThan(0);
        }
        const known = [...await textsOf(source), ...(targetCopy ? await textsOf(targetCopy) : [])];
        const ontoEmpty = await replay(operations, undefined, known);
        expect(ontoEmpty.difference).toBeUndefined();
        const ontoTree = await replay(operations, targetCopy ?? source, known);
        expect(ontoTree.difference).toBeUndefined();
    } finally {
        await Fs.promises.rm(source, { recursive: true, force: true });
        if (targetCopy) {
            await Fs.promises.rm(targetCopy, { recursive: true, force: true });
        }
    }
}

/**
 * B3c: the timelines `operations` write, applied onto a copy of `target` (an empty tree when
 * undefined) by Timeline before B3c (legacy side) and since (generic side).
 */
async function replayTimelinesSinceB3c(operations: Array<IMigrationOperation>, target: string | undefined, knownTexts: Array<string>): Promise<IReplayResult> {
    const timelines = operations.filter((operation) => operation.action === 'ensureTimeline' || operation.action === 'removeTimeline');
    return replay(timelines, target, knownTexts, timelineSinceB3cPair);
}

/** B3c: every bundle of the installed tree `sourceRoot` captured, its timelines replayed onto the tree itself. */
async function expectTimelinesKeptSinceB3c(sourceRoot: string, fixture: boolean): Promise<void> {
    const source = await copySource(sourceRoot);
    try {
        const operations = captureTree(await readDocuments(source, true));
        const result = await replayTimelinesSinceB3c(operations, source, await textsOf(source));
        if (fixture) {
            expect(result.operations).toBeGreaterThan(0);
        }
        expect(result.difference).toBeUndefined();
    } finally {
        await Fs.promises.rm(source, { recursive: true, force: true });
    }
}

async function fixtureTree(files: Record<string, string>): Promise<string> {
    const root = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-replay-fixture-'));
    await writeTree(root, files);
    return root;
}


describe('generic config operations replay real captures like the legacy writers (D5 replay)', () => {

    it('the fixture tree: every bundle\'s capture onto an empty tree and onto itself', async () => {
        const root = await fixtureTree(FIXTURE);
        try {
            await expectReplay(root, true, undefined, [], true);
        } finally {
            await Fs.promises.rm(root, { recursive: true, force: true });
        }
    });

    it('an app delivery with a soft-deleted menu onto the fixture tree', async () => {
        const tree = await fixtureTree(FIXTURE);
        const app = await fixtureTree(DELIVERY);
        try {
            const bundles = (await readDocuments(tree, true)).filter((document) => document.type === 'bundle');
            await expectReplay(Path.join(app, 'config'), false, tree, bundles, true);
        } finally {
            await Fs.promises.rm(tree, { recursive: true, force: true });
            await Fs.promises.rm(app, { recursive: true, force: true });
        }
    });

    it('tells a wrong descriptor apart (the replay can fail)', async () => {
        const tree = await fixtureTree(FIXTURE);
        const app = await fixtureTree(DELIVERY);
        try {
            const bundles = (await readDocuments(tree, true)).filter((document) => document.type === 'bundle');
            const operations = pairedOperations(captureDelivery(await readDocuments(Path.join(app, 'config'), false), bundles));
            const persistence = menuDescriptor.persistence as IMigrationPersistence;
            const legacy = LEGACY_PAIRS.find((pair) => pair.descriptor === menuDescriptor)?.legacy;
            if (!legacy) throw new Error('no menu pair');
            // `deleted` written on create: the delivered soft-deleted menu would be created soft-deleted,
            // which the change kind after the create already tells apart (legacy: update, G17).
            const wrong = defineConfigType({ ...menuDescriptor, persistence: { ...persistence, keys: persistence.keys.map((rule) => (rule.key === 'deleted' ? { key: 'deleted' } : rule)) } });
            const result = await replay(operations, undefined, await textsOf(app), { descriptor: wrong, legacy });
            expect(result.difference).toContain('ensureMenu backupDashboard: kind create · ensure ok · kind update');
        } finally {
            await Fs.promises.rm(tree, { recursive: true, force: true });
            await Fs.promises.rm(app, { recursive: true, force: true });
        }
    });

    it('B3c: the fixture\'s timeline, which holds its page size, replayed onto the tree by Timeline before and since B3c leaves the same tree', async () => {
        const root = await fixtureTree(FIXTURE);
        try {
            await expectTimelinesKeptSinceB3c(root, true);
            // Onto an empty tree the counts are what B3c changes: before it, a capture lost them (G1).
            const operations = captureTree(await readDocuments(root, true));
            const ontoEmpty = await replayTimelinesSinceB3c(operations, undefined, await textsOf(root));
            expect(ontoEmpty.difference).toContain('pageSize: 50');
        } finally {
            await Fs.promises.rm(root, { recursive: true, force: true });
        }
    });

    it('B3c: a delivered timeline whose page size differs is the one difference a tree shows', async () => {
        const tree = await fixtureTree(FIXTURE);
        const app = await fixtureTree(TIMELINE_DELIVERY);
        try {
            const bundles = (await readDocuments(tree, true)).filter((document) => document.type === 'bundle');
            const operations = captureDelivery(await readDocuments(Path.join(app, 'config'), false), bundles);
            const result = await replayTimelinesSinceB3c(operations, tree, [...await textsOf(app), ...await textsOf(tree)]);
            // Before B3c the delivery had nothing to write; since, it updates the page size.
            expect(result.difference).toContain('--- legacy\nensureTimeline parcel: kind unchanged · ensure ok · kind unchanged');
            expect(result.difference).toContain('--- generic\nensureTimeline parcel: kind update · ensure ok · kind unchanged');
        } finally {
            await Fs.promises.rm(tree, { recursive: true, force: true });
            await Fs.promises.rm(app, { recursive: true, force: true });
        }
    });

    for (const tree of TREES) {
        it(`local tree ${tree}`, async () => {
            await expectReplay(tree, true, undefined, [], false);
        }, TIMEOUT);

        it(`local tree ${tree}: its timelines replayed onto it by Timeline before and since B3c leave the same tree`, async () => {
            await expectTimelinesKeptSinceB3c(tree, false);
        }, TIMEOUT);
    }

    for (const app of APPS) {
        it(`local app delivery ${app}${TREES[0] ? ` onto ${TREES[0]}` : ''}`, async () => {
            const target = TREES[0];
            const bundles = target ? (await readDocuments(target, true)).filter((document) => document.type === 'bundle') : [];
            await expectReplay(app, false, target, bundles, false);
        }, TIMEOUT);
    }
});
