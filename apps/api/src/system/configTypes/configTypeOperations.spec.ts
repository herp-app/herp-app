import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import type { IMigrationOperationParams } from 'herp-types';
import FileAdapter from '../../adapters/FileAdapter.js';
import { FIXTURE_BUNDLE, FIXTURE_BUNDLE_FILE, FIXTURE_BUNDLE_HID, FIXTURE_BUNDLE_PATH, fixtureHid, type FixtureHexName } from '../../../test/configTree/configTree.js';
import { TIMELINE_COUNT_KEYS } from '../../../test/configTypes/legacyDesignerParams.js';
import { tempBase, writeTree, type TreeFiles } from '../../../test/configTree/treeFiles.js';
import { menuConfigType } from '../menu/menu.configType.js';
import { timelineConfigType } from '../timelines/timeline.configType.js';
import { changeKindOf, ensureConfig } from './configTypeOperations.js';
import type { IConfigTypeDescriptor } from './defineConfigType.js';

/**
 * @file The generic `ensure<Type>` and change detection held to two key contracts over every shape a
 * param can take (absent, undefined, null, "", 0, false, true, [], {}, a list, an object, a string, a
 * value), on a create, over a stored value and over a document without the key, with the change kind
 * before and after: the four counts of a timeline (0 is a valid count, a cleared one, null or "", is
 * never written on a create and deletes the key on an update, so the schema default applies again)
 * and the prefill of a menu (a non-empty list is written on a create and an update, anything else is
 * never written on a create and deletes the key on an update); a value not sent leaves the key alone.
 * A create of a type without a file name of its own makes only the row folder. A name that holds a
 * folder fails there and writes nothing.
 */

type Values = Record<string, unknown>;

/** A type under test: its production descriptor, the document's fixture hex and a realistic value of its keys. */
interface ITypeCase {
    descriptor: IConfigTypeDescriptor;
    doc: FixtureHexName;
    full: Values;
}

const TIMELINE: ITypeCase = { descriptor: timelineConfigType, doc: 'timeline', full: {} };
const MENU: ITypeCase = { descriptor: menuConfigType, doc: 'menuDoc', full: { prefill: [{ field: 'customer', source: '{{contentId}}' }] } };

/** The shapes a param can take; `ABSENT` leaves the key out of the params altogether. */
const ABSENT = Symbol('absent');
const SHAPES: Array<[string, unknown]> = [
    ['absent', ABSENT], ['undefined', undefined], ['null', null], ['""', ''], ['0', 0], ['false', false], ['true', true],
    ['[]', []], ['{}', {}], ['[1]', [1]], ['{a}', { a: 1 }], ['"v"', 'v'], ['value', 'VALUE'],
];

const IDENTITY: IMigrationOperationParams = { name: 'probe', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID };

function folderOf(c: ITypeCase): string {
    const folder = c.descriptor.info.folder;
    return 'bundle' in folder ? folder.bundle : '';
}

function ownFile(c: ITypeCase): string {
    return `${FIXTURE_BUNDLE}/${folderOf(c)}/probe.${c.descriptor.type}.yml`;
}

function hidOf(c: ITypeCase): string {
    return fixtureHid(c.descriptor.prefix, c.doc);
}

/** The stored document under test; `undefined` values drop a key from the dump. */
function stored(c: ITypeCase, values: Values): Values {
    return { _hid: hidOf(c), type: c.descriptor.type, bundle: FIXTURE_BUNDLE_HID, name: 'probe', label: 'Probe', ...values };
}

function withShape(c: ITypeCase, key: string, shape: unknown, realistic: boolean): IMigrationOperationParams {
    const params: Values = { ...IDENTITY, _hid: hidOf(c) };
    if (shape !== ABSENT) {
        params[key] = shape === 'VALUE' ? (realistic && key in c.full ? c.full[key] : 'v2') : shape;
    }
    return params as IMigrationOperationParams;
}

/** One step through the generic operations, rendered: `kind <kind>`, `ensure ok` or the error. */
async function step(run: () => Promise<string>, kind: 'changeKind' | 'ensure'): Promise<string> {
    try {
        return await run();
    } catch (error) {
        return `${kind} error: ${error instanceof Error ? error.message : String(error)}`;
    }
}


describe('generic config operations: the timeline counts and the menu prefill over the whole value matrix', () => {
    let root: string;

    /** A fresh tree: the change kind, the ensure, the change kind again, and what the document holds under `key` then. */
    async function ensureOn(c: ITypeCase, seed: TreeFiles, key: string, params: IMigrationOperationParams): Promise<string> {
        await Fs.promises.rm(root, { recursive: true, force: true });
        await Fs.promises.mkdir(root, { recursive: true });
        await writeTree(root, seed);
        const ctx = { configurationsPath: root, fileAdapter: FileAdapter.getInstance() };
        const changeKind = () => step(async () => `kind ${await changeKindOf(ctx, c.descriptor, _.cloneDeep(params))}`, 'changeKind');
        const before = await changeKind();
        const result = await step(async () => {
            await ensureConfig(ctx, c.descriptor, _.cloneDeep(params));
            return 'ensure ok';
        }, 'ensure');
        const after = await changeKind();
        const document = yaml.load(await Fs.promises.readFile(Path.join(root, ownFile(c)), 'utf-8')) as Values;
        return `${before} · ${result} · ${after} · ${key in document ? `${key}: ${JSON.stringify(document[key])}` : 'no key'}`;
    }

    beforeAll(async () => {
        root = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-config-operations-'));
    });

    afterAll(async () => {
        await Fs.promises.rm(root, { recursive: true, force: true });
    });


    // The counts of a timeline. 0 is a valid count, so a create writes every value but a cleared one
    // (null or ""), which it never writes as null; an update deletes the key for a cleared value, so
    // the schema default applies again; a value not sent leaves the key alone. Held over every shape,
    // on a create, over a stored count and over a document without one, with the change kinds before
    // and after.
    describe('the counts of a timeline over the whole value matrix', () => {
        const c = TIMELINE;
        const NOT_SENT = new Set(['absent', 'undefined']);
        const CLEARED = new Set(['null', '""']);
        /** Shapes the shared change detection takes for a cleared value: unchanged over an absent key, though the writer writes [] and {}. */
        const DETECTOR_CLEARED = new Set(['null', '""', '[]', '{}']);
        const bundle = { [FIXTURE_BUNDLE_PATH]: FIXTURE_BUNDLE_FILE };

        it.each([...TIMELINE_COUNT_KEYS])('%s', async (key) => {
            const actual: Array<string> = [];
            const expected: Array<string> = [];
            const seeds: Array<[string, TreeFiles]> = [
                ['create', bundle],
                ['update of a stored 7', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, { [key]: 7 })) }],
                ['update without the key', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, {})) }],
            ];
            for (const [seedTitle, seed] of seeds) {
                for (const [shapeTitle, shape] of SHAPES) {
                    const params = withShape(c, key, shape, false);
                    const sent = !NOT_SENT.has(shapeTitle);
                    const cleared = CLEARED.has(shapeTitle);
                    const written = `${key}: ${JSON.stringify(params[key])}`;
                    let outcome: string;
                    if (seedTitle === 'create') {
                        outcome = `kind create · ensure ok · kind unchanged · ${sent && !cleared ? written : 'no key'}`;
                    } else if (seedTitle === 'update of a stored 7') {
                        outcome = `kind ${sent ? 'update' : 'unchanged'} · ensure ok · kind unchanged · ${!sent ? `${key}: 7` : cleared ? 'no key' : written}`;
                    } else {
                        outcome = `kind ${sent && !DETECTOR_CLEARED.has(shapeTitle) ? 'update' : 'unchanged'} · ensure ok · kind unchanged · ${sent && !cleared ? written : 'no key'}`;
                    }
                    const cellTitle = `${seedTitle}, ${key}=${shapeTitle}: `;
                    expected.push(cellTitle + outcome);
                    actual.push(cellTitle + await ensureOn(c, seed, key, params));
                }
            }
            expect(actual).toEqual(expected);
        });
    });


    // A menu's prefill is a list, as a designer sends it (MenuSchema): a create writes a non-empty
    // one and leaves anything else out, an update writes a non-empty one and deletes the key for
    // anything else — the [] a designer empties it to above all; a value not sent leaves the key
    // alone. Held over every shape, on a create, over a stored prefill and over a document without
    // one, with the change kinds before and after.
    describe('the prefill of a menu over the whole value matrix', () => {
        const c = MENU;
        const key = 'prefill';
        const STORED = [{ field: 'status', source: 'open' }];
        const NOT_SENT = new Set(['absent', 'undefined']);
        const LISTS = new Set(['[1]', 'value']);
        /** Shapes the shared change detection takes for a cleared value: unchanged over an absent key. Any other non-list stays an update, for nothing writes it. */
        const DETECTOR_CLEARED = new Set(['null', '""', '[]', '{}']);
        const bundle = { [FIXTURE_BUNDLE_PATH]: FIXTURE_BUNDLE_FILE };

        it('a non-empty list is written, anything else is not, and deletes a stored one', async () => {
            const actual: Array<string> = [];
            const expected: Array<string> = [];
            const seeds: Array<[string, TreeFiles]> = [
                ['create', bundle],
                ['update of a stored prefill', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, { [key]: STORED })) }],
                ['update without the key', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, {})) }],
            ];
            for (const [seedTitle, seed] of seeds) {
                for (const [shapeTitle, shape] of SHAPES) {
                    const params = withShape(c, key, shape, true);
                    const sent = !NOT_SENT.has(shapeTitle);
                    const list = LISTS.has(shapeTitle);
                    const after = sent && !list && !DETECTOR_CLEARED.has(shapeTitle) ? 'update' : 'unchanged';
                    const written = `${key}: ${JSON.stringify(params[key])}`;
                    let outcome: string;
                    if (seedTitle === 'create') {
                        outcome = `kind create · ensure ok · kind ${after} · ${list ? written : 'no key'}`;
                    } else if (seedTitle === 'update of a stored prefill') {
                        outcome = `kind ${sent ? 'update' : 'unchanged'} · ensure ok · kind ${after} · ${!sent ? `${key}: ${JSON.stringify(STORED)}` : list ? written : 'no key'}`;
                    } else {
                        outcome = `kind ${sent && !DETECTOR_CLEARED.has(shapeTitle) ? 'update' : 'unchanged'} · ensure ok · kind ${after} · ${list ? written : 'no key'}`;
                    }
                    const cellTitle = `${seedTitle}, ${key}=${shapeTitle}: `;
                    expected.push(cellTitle + outcome);
                    actual.push(cellTitle + await ensureOn(c, seed, key, params));
                }
            }
            expect(actual).toEqual(expected);
        });
    });
});


describe('generic config operations: the folder a create makes', () => {
    let root: string;

    beforeEach(async () => {
        root = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-config-operations-folder-'));
        await writeTree(root, { [FIXTURE_BUNDLE_PATH]: FIXTURE_BUNDLE_FILE });
    });

    afterEach(async () => {
        await Fs.promises.rm(root, { recursive: true, force: true });
    });

    /** Types whose descriptor states no file name of its own. */
    const WITHOUT_FILE_NAME: Array<[string, ITypeCase]> = [['timeline', TIMELINE], ['menu', MENU]];

    // No name leads below the row folder: ConfigMigrationAdapter refuses `sub/probe` as no config
    // name before a create. This is the second guard, for a name that got past the first one.
    // A type with a file name of its own gets the folder of its file (feature.configType.spec.ts).
    it.each(WITHOUT_FILE_NAME)('a %s has no file name of its own: a name with a folder fails and writes nothing below the row folder', async (_title, c) => {
        const ctx = { configurationsPath: root, fileAdapter: FileAdapter.getInstance() };
        const params: IMigrationOperationParams = { ...IDENTITY, name: 'sub/probe', _hid: hidOf(c) };
        await expect(ensureConfig(ctx, c.descriptor, params)).rejects.toThrow('ENOENT');
        expect(await Fs.promises.readdir(Path.join(root, FIXTURE_BUNDLE, folderOf(c)))).toEqual([]);
    });
});
