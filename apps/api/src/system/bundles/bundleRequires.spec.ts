import { jest } from '@jest/globals';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import type { IMigrationOperationParams } from 'herp-types';
import { ConfigTree, FIXTURE_BUNDLE_HID, fixtureHid } from '../../../test/configTree/configTree.js';
import contentSystemConfiguration from "../content/ContentSystemConfigurations.js";
import FieldService from "../fields/FieldService.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import BundleSchema from "./BundleSchema.js";

/**
 * @file What the core of a bundle needs (`requires`). The bundle schema keeps the list as it stands
 * in the yml, takes an empty key (null) as no list, replaces the list as a whole in an update build
 * and refuses a broken one. `ensureBundle` writes it, deletes it for a cleared list and leaves it
 * alone when a save does not send it (a designer save never does). Its change detection sees a
 * cleared list only on a bundle that holds one.
 */

type Document = Record<string, unknown>;

const PARCELS_HID = fixtureHid('Bundle', 'secondBundle');
const FEATURE_HID = fixtureHid('Feature', 'feature');
/** A third bundle, only named in a list (generated with `herp-cli hid`). */
const THIRD_BUNDLE_HID = 'Bundle.6b0caa2b4c5f7b35b2f04b96';
const PARCELS_PATH = 'parcels/parcels.bundle.yml';

const REQUIRES = [
    { bundle: FIXTURE_BUNDLE_HID, label: 'Safety net' },
    { bundle: FIXTURE_BUNDLE_HID, feature: FEATURE_HID },
];

describe('bundle requires: the schema', () => {
    let schema: BundleSchema;

    beforeAll(async () => {
        contentSystemConfiguration();
        jest.spyOn(ConfigurationService.getInstance(), "getConfigurationsByType").mockResolvedValue([]);
        jest.spyOn(ConfigurationDAO.getInstance(), "set").mockResolvedValue(undefined);
        await FieldService.getInstance().init();
        schema = new BundleSchema();
    });

    afterAll(() => {
        jest.restoreAllMocks();
    });

    it('keeps what the core needs', () => {
        const bundle = schema.build({ _hid: PARCELS_HID, type: 'bundle', name: 'parcels', label: 'Parcels', requires: REQUIRES });
        expect(bundle.values.requires).toEqual(REQUIRES);
    });

    it('keeps the list out of a document that has none, also in a build without defaults', () => {
        const values = { _hid: PARCELS_HID, type: 'bundle' as const, name: 'parcels', label: 'Parcels' };
        expect(schema.build(values, undefined, { applyDefaults: false }).values).toEqual(values);
    });

    it('builds an unchanged list as it stands in the file, so a load writes nothing back', () => {
        const document = { _hid: PARCELS_HID, type: 'bundle' as const, name: 'parcels', label: 'Parcels', requires: REQUIRES };
        // A load compares this way: a generated key or an undefined one would count as a change.
        expect(_.isEqual(schema.build(document, undefined, { applyDefaults: false }).values, document)).toBe(true);
    });

    it('replaces the list in an update build: no entry takes keys of the stored entry at its place', () => {
        const values = { _hid: PARCELS_HID, type: 'bundle' as const, name: 'parcels', label: 'Parcels' };
        const stored = { ...values, requires: [{ bundle: FIXTURE_BUNDLE_HID, feature: FEATURE_HID, label: 'x' }] };
        const updated = schema.build({ ...values, requires: [{ bundle: THIRD_BUNDLE_HID }] }, stored);
        expect(updated.values.requires).toStrictEqual([{ bundle: THIRD_BUNDLE_HID }]);
    });

    it('keeps the stored list in an update build that does not send it', () => {
        const values = { _hid: PARCELS_HID, type: 'bundle' as const, name: 'parcels', label: 'Parcels' };
        const updated = schema.build({ ...values, label: 'Parcels renamed' }, { ...values, requires: REQUIRES });
        expect(updated.values.requires).toStrictEqual(REQUIRES);
    });

    it('takes an empty `requires:` key of a yml (null) as no list', () => {
        const values = { _hid: PARCELS_HID, type: 'bundle' as const, name: 'parcels', label: 'Parcels' };
        expect(Object.keys(schema.build({ ...values, requires: null }).values)).not.toContain('requires');
        // The build a load compares the file with.
        expect(schema.build({ ...values, requires: null }, undefined, { applyDefaults: false }).values).toStrictEqual(values);
    });

    it('empties the list for a null in an update build', () => {
        const values = { _hid: PARCELS_HID, type: 'bundle' as const, name: 'parcels', label: 'Parcels' };
        const updated = schema.build({ ...values, requires: null }, { ...values, requires: REQUIRES });
        expect(updated.values.requires).toBeUndefined();
    });

    it('refuses a requirement that names no bundle hid', () => {
        expect(() => schema.build({ type: 'bundle', name: 'parcels', label: 'Parcels', requires: [{ bundle: 'safety' }] })).toThrow(/is not the hid of a bundle/);
    });

    it('refuses an entry with a key it does not know, which the build alone would drop without a word', () => {
        const entry = { bundle: FIXTURE_BUNDLE_HID, version: '1.0.0' };
        expect(() => schema.build({ _hid: PARCELS_HID, type: 'bundle', name: 'parcels', label: 'Parcels', requires: [entry] })).toThrow(/unknown key "version"/);
    });

    it('refuses a core that needs itself', () => {
        expect(() => schema.build({ _hid: PARCELS_HID, type: 'bundle', name: 'parcels', label: 'Parcels', requires: [{ bundle: PARCELS_HID }] }))
            .toThrow(/names the unit itself/);
    });
});

describe('bundle requires: ensureBundle', () => {
    let tree: ConfigTree;

    const IDENTITY: IMigrationOperationParams = { name: 'parcels', _hid: PARCELS_HID };

    async function parcels(): Promise<Document> {
        return yaml.load(await tree.read(PARCELS_PATH) ?? '') as Document;
    }

    beforeEach(async () => {
        tree = await ConfigTree.create();
    });

    afterEach(async () => {
        await tree.dispose();
    });

    it('writes the list with a new bundle', async () => {
        const params = { ...IDENTITY, label: 'Parcels', requires: REQUIRES };
        expect(await tree.classify('ensureBundle', params)).toBe('create');
        expect(await tree.apply('ensureBundle', params)).toBe('ok');
        expect(await parcels()).toEqual({ _hid: PARCELS_HID, type: 'bundle', name: 'parcels', label: 'Parcels', requires: REQUIRES });
        expect(await tree.classify('ensureBundle', params)).toBe('unchanged');
    });

    it('writes no empty list with a new bundle', async () => {
        expect(await tree.apply('ensureBundle', { ...IDENTITY, label: 'Parcels', requires: [] })).toBe('ok');
        expect(await parcels()).toEqual({ _hid: PARCELS_HID, type: 'bundle', name: 'parcels', label: 'Parcels' });
    });

    it('changes the list of a bundle, and a review sees it', async () => {
        expect(await tree.apply('ensureBundle', { ...IDENTITY, label: 'Parcels', requires: REQUIRES })).toBe('ok');
        const changed = { ...IDENTITY, requires: [REQUIRES[0]] };
        expect(await tree.classify('ensureBundle', changed)).toBe('update');
        expect(await tree.apply('ensureBundle', changed)).toBe('ok');
        expect((await parcels()).requires).toEqual([REQUIRES[0]]);
    });

    it('deletes the list for a cleared one, and a review sees the clear', async () => {
        expect(await tree.apply('ensureBundle', { ...IDENTITY, label: 'Parcels', requires: REQUIRES })).toBe('ok');
        expect(await tree.classify('ensureBundle', { ...IDENTITY, requires: [] })).toBe('update');
        expect(await tree.apply('ensureBundle', { ...IDENTITY, requires: [] })).toBe('ok');
        expect(await parcels()).toEqual({ _hid: PARCELS_HID, type: 'bundle', name: 'parcels', label: 'Parcels' });
        expect(await tree.classify('ensureBundle', { ...IDENTITY, requires: [] })).toBe('unchanged');

        expect(await tree.apply('ensureBundle', { ...IDENTITY, requires: REQUIRES })).toBe('ok');
        expect(await tree.classify('ensureBundle', { ...IDENTITY, requires: null })).toBe('update');
        expect(await tree.apply('ensureBundle', { ...IDENTITY, requires: null })).toBe('ok');
        expect(await parcels()).toEqual({ _hid: PARCELS_HID, type: 'bundle', name: 'parcels', label: 'Parcels' });
        expect(await tree.classify('ensureBundle', { ...IDENTITY, requires: null })).toBe('unchanged');
    });

    it('sees no change in a cleared list for a bundle that never had one', async () => {
        expect(await tree.apply('ensureBundle', { ...IDENTITY, label: 'Parcels' })).toBe('ok');
        expect(await tree.classify('ensureBundle', { ...IDENTITY, requires: [] })).toBe('unchanged');
        expect(await tree.classify('ensureBundle', { ...IDENTITY, requires: null })).toBe('unchanged');
    });

    it('classifies a value that is no list as a cleared one', async () => {
        // The writer deletes the list for anything but a list with an entry, so the review says the same.
        expect(await tree.apply('ensureBundle', { ...IDENTITY, label: 'Parcels' })).toBe('ok');
        expect(await tree.classify('ensureBundle', { ...IDENTITY, requires: 'x' })).toBe('unchanged');

        expect(await tree.apply('ensureBundle', { ...IDENTITY, requires: REQUIRES })).toBe('ok');
        expect(await tree.classify('ensureBundle', { ...IDENTITY, requires: 'x' })).toBe('update');
    });

    it('leaves the list alone when a save does not send it', async () => {
        expect(await tree.apply('ensureBundle', { ...IDENTITY, label: 'Parcels', requires: REQUIRES })).toBe('ok');
        // What a designer save sends: name, label, description, icon and the hid.
        expect(await tree.apply('ensureBundle', { ...IDENTITY, label: 'Parcels renamed', description: 'The parcels', icon: 'inventory' })).toBe('ok');
        expect(await parcels()).toMatchObject({ label: 'Parcels renamed', requires: REQUIRES });
    });
});
