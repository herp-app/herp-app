import * as Path from 'path';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import { FIXTURE_FEATURE, FIXTURE_FEATURE_HID, fixtureHid } from '../../../test/configTree/configTree.js';
import { DESIGNER_BUNDLE, DESIGNER_CASES, useDesignerTree, type IDesignerCase } from '../../../test/configTypes/designerCases.js';
import { ofFeature } from '../../../test/configTypes/featureKeyField.js';
import type { IValues } from '../fields/BaseCollection.js';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { carriesFeatureKey } from './defineConfigType.js';

/**
 * @file The key `feature` in a designer save. A document of a bundle names the feature it belongs
 * to in `feature`. A designer never sets the key: its save hands none on to the writer, and the
 * schema field is protected. A client may send the key, also the value it holds. The server keeps
 * the stored one. So a save can neither give a document a feature nor take it out of one. Every
 * type a designer saves is held here, through the resolver of the type, into a real
 * MigrationService and ConfigMigrationAdapter on a temp tree (the harness of
 * test/configTypes/designerCases.ts).
 *
 * A document of a feature is made the way a delivery leaves it: its yml lies below the folder of
 * the feature and holds the key right after `bundle`. The service loads it, and then the designer
 * saves it: the whole document, the document without the key, with null, with an empty text and
 * with the hid of another feature. Each save changes the label, so the writer writes the document.
 * After each save the yml holds the key, the file lies where it lay, the tree holds no other file
 * and the service holds the key. The same holds after a reload, and no write back of that reload
 * changes the key.
 *
 * A create writes no key and files the document in the core folder, whether it sends a feature or
 * not. A save that brings a first feature to a document of the core writes none. Both pin that a
 * designer cannot set the key: no save hands it on to the writer, and a writer leaves alone a key
 * it is not sent. A save that brings a first feature may show it in the held document until the
 * next reload. That gap is known and not held here.
 */

const FEATURE = FIXTURE_FEATURE_HID;
const OTHER_FEATURE = fixtureHid('Feature', 'featureSibling');
const BUNDLE_FILE = `${DESIGNER_BUNDLE}/${DESIGNER_BUNDLE}.bundle.yml`;
const FEATURE_FOLDER = `${DESIGNER_BUNDLE}/features/${FIXTURE_FEATURE}`;
const FEATURE_FILE = `${FEATURE_FOLDER}/${FIXTURE_FEATURE}.feature.yml`;

const REGISTRY = ConfigTypeRegistry.getInstance();

function carriesTheKey(type: string): boolean {
    const descriptor = REGISTRY.get(type);
    return descriptor !== undefined && carriesFeatureKey(descriptor);
}

/** The types a designer saves that carry the key. The bundle has a designer save and carries none. */
const CASES = DESIGNER_CASES.filter((c) => carriesTheKey(c.type));

/** The types that carry the key and have no designer save: nothing here can hold them. */
const WITHOUT_A_DESIGNER_SAVE = ['counter', 'fieldWidgetType', 'layoutEmbedded'];

/** What a designer may send for the key of a document that holds one. None of it may change the stored value. */
const SAVES: ReadonlyArray<[title: string, sent: (held: IValues) => IValues]> = [
    ['the whole document', (held) => held],
    ['the document without the key', (held) => _.omit(held, 'feature')],
    ['null', (held) => ({ ...held, feature: null })],
    ['an empty text', (held) => ({ ...held, feature: '' })],
    ['the hid of another feature', (held) => ({ ...held, feature: OTHER_FEATURE })],
];


describe('the key feature in a designer save', () => {

    const tree = useDesignerTree('herp-feature-key-save-');
    /** The yml of the feature, hand-written with a comment, so any write to it shows. */
    let featureYml = '';

    beforeEach(async () => {
        featureYml = [
            '# A feature of the bundle of the designer cases.',
            `_hid: ${FEATURE}`,
            'type: feature',
            `bundle: ${tree.bundle._hid.toString()}`,
            `name: ${FIXTURE_FEATURE}`,
            'label: Tracking',
            '',
        ].join('\n');
        await tree.write({ [FEATURE_FILE]: featureYml });
    });

    /** Where the yml of a case lies when its document belongs to the feature. */
    function inFeature(file: string): string {
        return `${FEATURE_FOLDER}/${file.slice(`${DESIGNER_BUNDLE}/`.length)}`;
    }

    /**
     * Makes the created document one of the feature, the way a delivery leaves it: its yml lies
     * below the folder of the feature and holds the key right after `bundle`. Then its service
     * loads it from there.
     */
    async function moveIntoFeature(c: IDesignerCase): Promise<void> {
        const document = ofFeature(await tree.readYml(c.file), FEATURE);
        await tree.remove(c.file);
        await tree.write({ [inFeature(c.file)]: yaml.dump(document) });
        await tree.reload(c.type);
    }

    /** The key of the document as its service holds it: its value, or 'no key'. */
    async function heldKey(type: string, hid: string): Promise<unknown> {
        const held = await tree.held(type, hid);
        return 'feature' in held ? held.feature : 'no key';
    }

    /** The key of the document in a yml: its value, or 'no key', or 'no file' when the yml is not there. */
    async function ymlKey(file: string): Promise<unknown> {
        if (!(await tree.paths()).includes(file)) {
            return 'no file';
        }
        const stored = await tree.readYml(file);
        return 'feature' in stored ? stored.feature : 'no key';
    }

    /**
     * The writes back of a reload that would change the key of a document in its yml: per such write,
     * the key the written document holds, or 'no key'. A load may write a document back for a reason
     * of its own (an asset type gets its empty `fields` map). Such a write has to hold the key as it is.
     */
    function changedAtWriteBack(hid: string): Array<unknown> {
        const calls = tree.test.mocks.ConfigurationDAO.set.mock.calls as Array<[IValues]>;
        return calls.map(([document]) => document).filter((document) => String(document._hid) === hid)
            .map((document) => ('feature' in document ? document.feature : 'no key')).filter((key) => key !== FEATURE);
    }


    it('holds a case of every type that carries the key and has a designer save', () => {
        const carrying = REGISTRY.list().filter(carriesFeatureKey).map((descriptor) => descriptor.type).sort();
        expect([...CASES.map((c) => c.type), ...WITHOUT_A_DESIGNER_SAVE].sort()).toEqual(carrying);
    });

    describe.each(CASES.map((c) => [c.type, c] as const))('%s', (_type, c) => {

        it('a create writes no key and files the document in the core folder, whether it sends a feature or not', async () => {
            const user = tree.user();
            const document = c.document(tree.context());
            // A second document of the type, which sends a feature.
            const second = { ...document, name: 'second', label: 'Second', feature: FEATURE };
            const secondFile = `${Path.posix.dirname(c.file)}/second.${c.type}.yml`;

            const hid = String((await c.create(document, user))._hid);
            const secondHid = String((await c.create(second, user))._hid);

            expect({ yml: await ymlKey(c.file), second: await ymlKey(secondFile), paths: await tree.paths() })
                .toEqual({ yml: 'no key', second: 'no key', paths: [BUNDLE_FILE, FEATURE_FILE, c.file, secondFile].sort() });
            // A reload reads the ymls: both are documents of the core.
            await tree.reload(c.type);
            expect({ held: await heldKey(c.type, hid), second: await heldKey(c.type, secondHid) }).toEqual({ held: 'no key', second: 'no key' });
            expect(await tree.read(FEATURE_FILE)).toBe(featureYml);
        });

        it('a save never changes the key of a document of a feature: the yml keeps it, the file stays, the held document keeps it, also after a reload', async () => {
            const user = tree.user();
            const hid = String((await c.create(c.document(tree.context()), user))._hid);
            await moveIntoFeature(c);
            const file = inFeature(c.file);
            const paths = [BUNDLE_FILE, FEATURE_FILE, file].sort();
            expect({ loaded: await heldKey(c.type, hid), yml: await ymlKey(file), paths: await tree.paths() }).toEqual({ loaded: FEATURE, yml: FEATURE, paths });

            for (const [title, sent] of SAVES) {
                // Another label with every save, so the writer writes the document.
                const label = `Saved with ${title}`;
                await c.update(hid, { ...sent(await tree.held(c.type, hid)), label }, user);
                expect({ save: title, label: (await tree.readYml(file)).label, yml: await ymlKey(file), held: await heldKey(c.type, hid), paths: await tree.paths() })
                    .toEqual({ save: title, label, yml: FEATURE, held: FEATURE, paths });
            }

            tree.test.mocks.ConfigurationDAO.set.mockClear();
            await tree.reload(c.type);
            expect({ reloaded: await heldKey(c.type, hid), yml: await ymlKey(file), paths: await tree.paths(), changedAtWriteBack: changedAtWriteBack(hid) })
                .toEqual({ reloaded: FEATURE, yml: FEATURE, paths, changedAtWriteBack: [] });
            expect(await tree.read(FEATURE_FILE)).toBe(featureYml);
        });

        it('a save that brings a first feature to a document of the core writes none', async () => {
            const user = tree.user();
            const hid = String((await c.create(c.document(tree.context()), user))._hid);
            const paths = [BUNDLE_FILE, FEATURE_FILE, c.file].sort();

            await c.update(hid, { ...(await tree.held(c.type, hid)), feature: FEATURE, label: 'Brings a feature' }, user);

            expect({ label: (await tree.readYml(c.file)).label, yml: await ymlKey(c.file), paths: await tree.paths() }).toEqual({ label: 'Brings a feature', yml: 'no key', paths });
            // The yml says where the document belongs: after a reload it is one of the core again.
            await tree.reload(c.type);
            expect({ reloaded: await heldKey(c.type, hid), yml: await ymlKey(c.file), paths: await tree.paths() }).toEqual({ reloaded: 'no key', yml: 'no key', paths });
            expect(await tree.read(FEATURE_FILE)).toBe(featureYml);
        });
    });
});
