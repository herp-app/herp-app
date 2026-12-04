import { jest } from '@jest/globals';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import type { IMigrationOperationParams, MigrationAction } from 'herp-types';
import FileAdapter from '../../adapters/FileAdapter.js';
import {
    ConfigTree, FIXTURE_BUNDLE, FIXTURE_BUNDLE_FILE, FIXTURE_BUNDLE_HID, FIXTURE_BUNDLE_PATH, FIXTURE_FEATURE, FIXTURE_FEATURE_FILE,
    FIXTURE_FEATURE_FOLDER, FIXTURE_FEATURE_HID, FIXTURE_FEATURE_PATH, fixtureHid, type TreeFiles,
} from '../../../test/configTree/configTree.js';
import { featureFolderOf } from '../migrations/configOperations/helpers.js';
import type { ConfigOperationContext } from '../migrations/configOperations/types.js';
import MigrationLoader from '../migrations/MigrationLoader.js';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { createdFilePath } from './configTypeOperations.js';
import { carriesFeatureKey, type IConfigTypeDescriptor } from './defineConfigType.js';
import { missingDockTarget } from './keyRules.js';

/**
 * @file The key `feature` in the writers of the configuration tree.
 *
 * The folder of a feature (featureFolderOf): a new document of a feature is filed under
 * `<bundle>/features/<name>/`, before its type folder. The writer finds that folder by looking the
 * yml of the feature up in the tree, by its hid and the bundle of the document. A yml of the own
 * bundle is taken before a copy in another bundle, and one that is not marked deleted before one
 * that is. The folder comes from the name of the feature, not from where its yml lies. A feature
 * named `migrations` has a folder like any other. A document of the core has no such folder. A
 * create is refused when the feature is not in the tree, belongs to another bundle or has a name
 * that cannot be a folder. The lookup never writes.
 *
 * The generic writer (configTypeOperations), held for every type it writes with the key, by its
 * descriptor. One rule for all of them: a Feature hid sets the key, null or "" deletes it, a
 * missing param leaves it alone, and under an owner delivery a missing param means the core and
 * deletes it. A dock never touches it. A create writes the key right after `bundle` and files the
 * document under the folder of its feature. An update changes the document in place: the file
 * stays where it is, a new key is appended, and the other documents of the file stay as they are.
 * The change detection answers for the same rule. A type that opts out (feature, bundle) writes no
 * key. When one update brings the key and another new key, every writer appends the key last.
 *
 * The entity writer (entityMigrationOperations) follows the same rule over the same matrix. It
 * never touches the `fields` map or another key of the entity for it. An entity of a feature
 * needs its bundle in the tree: the writer does not create the bundle on its way then.
 * `createEntity` writes the key and files the entity the same way.
 *
 * The field writer (fieldMigrationOperations, fieldFiles) follows the same rule for a standalone
 * field. A field passes most params through into its yml as sent, but not this key: a cleared one
 * deletes it, so no yml holds `feature: null`. A field that is created with an entity (`ensureField`
 * with an entity, `addField`) is filed under its feature too. Docking it writes the entity yml, and
 * that never touches the key of the entity. A dock never says what a document belongs to, so a
 * field a dock has to create is a field of the core, whatever `feature` it sends. The two writers
 * a designer changes a field of an entity with (`changeFieldType`, `renameField`) rewrite the field
 * yml where it lies and keep its key.
 *
 * The translation writer (translationMigrationOperations) is pinned to stay out of it: a
 * translation is one document per bundle and language for the core and all features, so
 * `ensureTranslation` neither writes nor compares the key, and a key set by hand stays.
 */

const SECOND_BUNDLE = 'parcels';
const SECOND_BUNDLE_HID = fixtureHid('Bundle', 'secondBundle');
const SIBLING_HID = fixtureHid('Feature', 'featureSibling');
const NAMESAKE_HID = fixtureHid('Feature', 'featureNamesake');

/** The yml of a feature of the fixture bundle. */
function featureYml(hid: string, name: unknown, extra: Record<string, unknown> = {}): string {
    return yaml.dump({ _hid: hid, type: 'feature', bundle: FIXTURE_BUNDLE_HID, name, label: 'A feature', ...extra });
}

/** A second bundle with a feature of the same name as the fixture feature. */
const SECOND_BUNDLE_FILES: TreeFiles = {
    [`${SECOND_BUNDLE}/${SECOND_BUNDLE}.bundle.yml`]: yaml.dump({ _hid: SECOND_BUNDLE_HID, type: 'bundle', name: SECOND_BUNDLE, label: 'Parcels' }),
    [`${SECOND_BUNDLE}/features/${FIXTURE_FEATURE}/${FIXTURE_FEATURE}.feature.yml`]: yaml.dump({
        _hid: NAMESAKE_HID, type: 'feature', bundle: SECOND_BUNDLE_HID, name: FIXTURE_FEATURE, label: 'Tracking of parcels',
    }),
};


// ── the writers over the whole matrix ─────────────────────────────────

type Doc = Record<string, unknown>;

/** The two features of the fixture bundle the rows write: A is `tracking`, B is `returns`. */
const FEATURE_A = FIXTURE_FEATURE_HID;
const FEATURE_B = SIBLING_HID;
const FEATURE_B_PATH = `${FIXTURE_BUNDLE}/features/returns/returns.feature.yml`;

/** The folder of each feature below the folder of the bundle. */
const FEATURE_FOLDERS: Readonly<Record<string, string>> = { [FEATURE_A]: FIXTURE_FEATURE_FOLDER, [FEATURE_B]: 'features/returns' };

/** The ymls of both features. Every tree of a writer row starts with them. */
const FEATURE_FILES: TreeFiles = { [FIXTURE_FEATURE_PATH]: FIXTURE_FEATURE_FILE, [FEATURE_B_PATH]: featureYml(FEATURE_B, 'returns') };

/** The files no writer row may change: the bundle and the two features. */
const FIXTURE_FILES: TreeFiles = { [FIXTURE_BUNDLE_PATH]: FIXTURE_BUNDLE_FILE, ...FEATURE_FILES };

/** A param that is left out of the operation. */
const ABSENT = Symbol('absent');
type FeatureShape = typeof ABSENT | null | string;
type ShapeTitle = 'absent' | 'null' | '""' | 'A' | 'B';
const SHAPES: ReadonlyArray<[ShapeTitle, FeatureShape]> = [['absent', ABSENT], ['null', null], ['""', ''], ['A', FEATURE_A], ['B', FEATURE_B]];

type Delivery = 'owner' | 'dock';
type DeliveryTitle = 'no delivery' | Delivery;
const DELIVERIES: ReadonlyArray<[DeliveryTitle, Delivery | undefined]> = [['no delivery', undefined], ['owner', 'owner'], ['dock', 'dock']];

type SeedTitle = 'no document' | 'stored without the key' | 'stored with A';
const SEEDS: ReadonlyArray<SeedTitle> = ['no document', 'stored without the key', 'stored with A'];

/**
 * The settled rule, written out: what a writer does with the key for each delivery and each shape
 * of the param. `skip` leaves the key alone, `delete` takes it out, `write` sets the sent hid.
 */
const RULE: Readonly<Record<DeliveryTitle, Readonly<Record<ShapeTitle, 'skip' | 'delete' | 'write'>>>> = {
    'no delivery': { absent: 'skip', null: 'delete', '""': 'delete', A: 'write', B: 'write' },
    owner: { absent: 'delete', null: 'delete', '""': 'delete', A: 'write', B: 'write' },
    dock: { absent: 'skip', null: 'skip', '""': 'skip', A: 'skip', B: 'skip' },
};

/** A type under test: how its document is named, what a create writes and where. */
interface IWriterCase {
    type: string;
    action: MigrationAction;
    /** The params that name the document under test, without `feature` and `delivery`. */
    naming: IMigrationOperationParams;
    /** The document a create with these params writes, with the key or without it, in its key order. */
    created: (feature?: string) => Doc;
    /** A second document of the type, to share a file with the first one. */
    neighbour: Doc;
    /** The file of a created document, below the folder of its bundle or of its feature. */
    file: string;
    /** What a dock answers when the document is not there. */
    missingForDock: string;
}

function paramsOf(c: IWriterCase, shape: FeatureShape, delivery?: Delivery): IMigrationOperationParams {
    const params: IMigrationOperationParams = { ...c.naming };
    if (shape !== ABSENT) {
        params.feature = shape;
    }
    if (delivery) {
        params.delivery = delivery;
    }
    return params;
}

/** The keys of a document in their order. The key `feature` shows its value: A, B or what else it holds. */
function keysOf(document: Doc): string {
    const feature = document.feature === FEATURE_A ? 'A' : document.feature === FEATURE_B ? 'B' : JSON.stringify(document.feature);
    return Object.keys(document).map((key) => (key === 'feature' ? `feature=${feature}` : key)).join(' ');
}

/** Every document a tree holds besides the fixture files, with its file. A fixture file that was written shows. */
async function documentsOf(tree: ConfigTree): Promise<string> {
    const lines: Array<string> = [];
    for (const [path, content] of await tree.snapshot()) {
        if (path in FIXTURE_FILES) {
            if (content !== FIXTURE_FILES[path]) {
                lines.push(`${path} was written`);
            }
            continue;
        }
        const documents = yaml.loadAll(content) as Array<Doc>;
        lines.push(`${path} [${documents.map(keysOf).join('] [')}]`);
    }
    return lines.length ? lines.join(' + ') : 'no document';
}

/** One cell: the change kind, the operation, the change kind again, and the documents the tree holds then. */
async function cellOf(c: IWriterCase, seed: SeedTitle, shape: FeatureShape, delivery?: Delivery): Promise<string> {
    const files: TreeFiles = { ...FEATURE_FILES };
    if (seed !== 'no document') {
        files[`${FIXTURE_BUNDLE}/${c.file}`] = yaml.dump(c.created(seed === 'stored with A' ? FEATURE_A : undefined));
    }
    const tree = await ConfigTree.create(files);
    try {
        const params = paramsOf(c, shape, delivery);
        const before = await tree.classify(c.action, params);
        const result = await tree.apply(c.action, params);
        const after = await tree.classify(c.action, params);
        return `kind ${before} · ${result} · kind ${after} · ${await documentsOf(tree)}`;
    } finally {
        await tree.dispose();
    }
}

/** What the settled rule says the cell is. */
function expectedCellOf(c: IWriterCase, seed: SeedTitle, shapeTitle: ShapeTitle, shape: FeatureShape, deliveryTitle: DeliveryTitle): string {
    const rule = RULE[deliveryTitle][shapeTitle];
    const sent = typeof shape === 'string' ? shape : undefined;
    if (seed === 'no document') {
        if (deliveryTitle === 'dock') {
            // A dock never creates. The missing document counts as work, so the error shows.
            return `kind create · error: Adapter "config" failed on action "${c.action}": ${c.missingForDock} · kind create · no document`;
        }
        const feature = rule === 'write' ? sent : undefined;
        const folder = feature ? `${FEATURE_FOLDERS[feature]}/` : '';
        return `kind create · ok · kind unchanged · ${FIXTURE_BUNDLE}/${folder}${c.file} [${keysOf(c.created(feature))}]`;
    }
    const stored = c.created(seed === 'stored with A' ? FEATURE_A : undefined);
    // A written key keeps its place. A new one is appended.
    const after = rule === 'skip' ? stored : rule === 'delete' ? _.omit(stored, 'feature') : { ...stored, feature: sent };
    const kind = after.feature === stored.feature ? 'unchanged' : 'update';
    // The file stays where it is, whatever feature the document belongs to now.
    return `kind ${kind} · ok · kind unchanged · ${FIXTURE_BUNDLE}/${c.file} [${keysOf(after)}]`;
}

/** The whole matrix of a type: every seed, delivery and shape, as run and as the rule says. */
async function matrixOf(c: IWriterCase): Promise<{ actual: Array<string>; expected: Array<string> }> {
    const actual: Array<string> = [];
    const expected: Array<string> = [];
    for (const seed of SEEDS) {
        for (const [deliveryTitle, delivery] of DELIVERIES) {
            for (const [shapeTitle, shape] of SHAPES) {
                const title = `${seed}, ${deliveryTitle}, feature ${shapeTitle}: `;
                expected.push(title + expectedCellOf(c, seed, shapeTitle, shape, deliveryTitle));
                actual.push(title + await cellOf(c, seed, shape, delivery));
            }
        }
    }
    return { actual, expected };
}

/** The documents of one file of a tree. */
async function documentsIn(tree: ConfigTree, path: string): Promise<Array<Doc>> {
    return yaml.loadAll(await tree.read(path) ?? '') as Array<Doc>;
}

/**
 * A document shares its file with a neighbour of its type that belongs to feature B. The key of the
 * document is set, changed and deleted. Each time the file holds the same two documents, the
 * neighbour as it was, and the tree holds no other file.
 */
async function expectInPlaceUpdates(c: IWriterCase): Promise<void> {
    const shared = `${FIXTURE_BUNDLE}/shared/all.yml`;
    const neighbour = { ...c.neighbour, feature: FEATURE_B };
    const tree = await ConfigTree.create({ ...FEATURE_FILES, [shared]: `${yaml.dump(c.created())}---\n${yaml.dump(neighbour)}` });
    try {
        const steps: Array<[IMigrationOperationParams, Doc]> = [
            [paramsOf(c, FEATURE_A), { ...c.created(), feature: FEATURE_A }],
            [paramsOf(c, FEATURE_B, 'owner'), { ...c.created(), feature: FEATURE_B }],
            [paramsOf(c, ABSENT), { ...c.created(), feature: FEATURE_B }],
            [paramsOf(c, ABSENT, 'owner'), c.created()],
        ];
        for (const [params, document] of steps) {
            expect(await tree.apply(c.action, params)).toBe('ok');
            expect(await documentsIn(tree, shared)).toEqual([document, neighbour]);
            expect([...(await tree.snapshot()).keys()].sort()).toEqual([...Object.keys(FIXTURE_FILES), shared].sort());
            expect(await tree.classify(c.action, params)).toBe('unchanged');
        }
    } finally {
        await tree.dispose();
    }
}

/** The operation is refused with `message`, and the tree is as it was. */
async function expectRefused(tree: ConfigTree, c: IWriterCase, params: IMigrationOperationParams, message: string): Promise<void> {
    const before = await tree.snapshot();
    expect(await tree.apply(c.action, params)).toBe(`error: Adapter "config" failed on action "${c.action}": ${message}`);
    expect(await tree.snapshot()).toEqual(before);
}

const NO_FEATURE_HID = 'feature "tracking" is not the hid of a feature: it holds "Feature." and 24 lower-case hex digits, or null for a document of the core of its bundle';

/** A create is refused before anything is written when its feature cannot take the document. */
async function expectRefusedCreates(c: IWriterCase): Promise<void> {
    const tree = await ConfigTree.create({ ...FEATURE_FILES, ...SECOND_BUNDLE_FILES });
    try {
        for (const delivery of [undefined, 'owner'] as const) {
            // The hid of no feature yml in the tree.
            const unknown = fixtureHid('Feature', 'anyDoc');
            await expectRefused(tree, c, paramsOf(c, unknown, delivery),
                `Feature "${unknown}" not found: the yml of a feature must lie in the configuration tree before a document of it is created`);
            await expectRefused(tree, c, paramsOf(c, NAMESAKE_HID, delivery),
                `Feature "${NAMESAKE_HID}" (tracking) belongs to bundle "${SECOND_BUNDLE_HID}", not to "${FIXTURE_BUNDLE_HID}": a feature holds documents of its own bundle only`);
            // The name of a feature is no hid.
            await expectRefused(tree, c, paramsOf(c, FIXTURE_FEATURE, delivery), NO_FEATURE_HID);
            expect(await tree.classify(c.action, paramsOf(c, FIXTURE_FEATURE, delivery))).toBe('create');
        }
    } finally {
        await tree.dispose();
    }
}

/**
 * An update is in place and needs no folder, so the yml of the feature is not looked up. A value
 * that is no hid of a feature is still refused, and it counts as work, so the refusal shows.
 */
async function expectUpdatesWithoutLookup(c: IWriterCase): Promise<void> {
    const file = `${FIXTURE_BUNDLE}/${c.file}`;
    const tree = await ConfigTree.create({ ...FEATURE_FILES, [file]: yaml.dump(c.created(FEATURE_A)) });
    try {
        expect(await tree.classify(c.action, paramsOf(c, FIXTURE_FEATURE))).toBe('update');
        await expectRefused(tree, c, paramsOf(c, FIXTURE_FEATURE), NO_FEATURE_HID);
        await expectRefused(tree, c, paramsOf(c, FIXTURE_FEATURE, 'owner'), NO_FEATURE_HID);
        // A dock does not read the param at all.
        expect(await tree.classify(c.action, paramsOf(c, FIXTURE_FEATURE, 'dock'))).toBe('unchanged');
        expect(await tree.apply(c.action, paramsOf(c, FIXTURE_FEATURE, 'dock'))).toBe('ok');
        expect(await documentsIn(tree, file)).toEqual([c.created(FEATURE_A)]);

        const unknown = fixtureHid('Feature', 'anyDoc');
        expect(await tree.apply(c.action, paramsOf(c, unknown))).toBe('ok');
        expect(await documentsIn(tree, file)).toEqual([c.created(unknown)]);
    } finally {
        await tree.dispose();
    }
}


// ── the generic types ─────────────────────────────────────────────────

/** A type the generic operations write, as its descriptor states it. */
function genericCase(descriptor: IConfigTypeDescriptor): IWriterCase {
    const { persistence, info } = descriptor;
    if (persistence.kind !== 'migration' || !('bundle' in info.folder)) {
        throw new Error(`${descriptor.type} is no type a migration writes below its bundle`);
    }
    const hid = fixtureHid(descriptor.prefix, 'anyDoc');
    // The keys a create fills in by itself (the weight of a menu).
    const defaults: Doc = {};
    for (const rule of persistence.keys) {
        if (rule.createDefault) {
            defaults[rule.key] = rule.createDefault();
        }
    }
    const created = (feature?: string): Doc => ({
        _hid: hid, type: descriptor.type, bundle: FIXTURE_BUNDLE_HID, ...(feature ? { feature } : {}), name: 'probe', label: 'probe', ...defaults,
    });
    return {
        type: descriptor.type,
        action: `ensure${_.upperFirst(descriptor.type)}` as MigrationAction,
        naming: { _hid: hid, name: 'probe', bundle: FIXTURE_BUNDLE },
        created,
        neighbour: { ...created(), _hid: fixtureHid(descriptor.prefix, 'anySibling'), name: 'neighbour', label: 'Neighbour' },
        file: `${info.folder.bundle}/probe.${descriptor.type}.yml`,
        missingForDock: missingDockTarget(descriptor.nounCapitalized, 'probe', FIXTURE_BUNDLE),
    };
}

/** The types with the key that the generic operations write: every one without hooks of its own. */
const GENERIC_DESCRIPTORS = ConfigTypeRegistry.getInstance().list()
    .filter((descriptor) => carriesFeatureKey(descriptor) && descriptor.persistence.kind === 'migration' && !descriptor.persistence.hooks);
const GENERIC_CASES = GENERIC_DESCRIPTORS.map(genericCase);


// ── the entity ────────────────────────────────────────────────────────

const ENTITY_HID = fixtureHid('Entity', 'anyDoc');
const ENTITY_FILE = `${FIXTURE_BUNDLE}/entities/probe.entity.yml`;

/** The entity a create with only its name writes. */
function createdEntity(feature?: string): Doc {
    return { _hid: ENTITY_HID, type: 'entity', bundle: FIXTURE_BUNDLE_HID, ...(feature ? { feature } : {}), name: 'probe', label: 'probe', fields: {} };
}

const ENTITY_CASE: IWriterCase = {
    type: 'entity',
    action: 'ensureEntity',
    naming: { _hid: ENTITY_HID, name: 'probe', bundle: FIXTURE_BUNDLE },
    created: createdEntity,
    neighbour: { ...createdEntity(), _hid: fixtureHid('Entity', 'anySibling'), name: 'neighbour', label: 'Neighbour' },
    file: 'entities/probe.entity.yml',
    missingForDock: missingDockTarget('Entity', 'probe', FIXTURE_BUNDLE),
};


// ── the field ─────────────────────────────────────────────────────────

const FIELD_HID = fixtureHid('Field__string', 'anyDoc');
const FIELD_FILE = `${FIXTURE_BUNDLE}/fields/probe.field.yml`;

/** The field a create with only its name and its field type writes. */
function createdField(feature?: string): Doc {
    return { _hid: FIELD_HID, type: 'field', fieldType: 'string', bundle: FIXTURE_BUNDLE_HID, ...(feature ? { feature } : {}), name: 'probe', label: 'probe' };
}

/** A standalone field: an `ensureField` without an entity, found by its hid. */
const FIELD_CASE: IWriterCase = {
    type: 'field',
    action: 'ensureField',
    naming: { _hid: FIELD_HID, name: 'probe', bundle: FIXTURE_BUNDLE, fieldType: 'string' },
    created: createdField,
    neighbour: { ...createdField(), _hid: fixtureHid('Field__string', 'anySibling'), name: 'neighbour', label: 'Neighbour' },
    file: 'fields/probe.field.yml',
    missingForDock: missingDockTarget('Field', `probe (${FIELD_HID})`, FIXTURE_BUNDLE),
};


describe('the key feature in the writers', () => {

    describe('the folder of a feature', () => {
        let tree: ConfigTree;
        let ctx: ConfigOperationContext;

        /** The folder, with the proof that the lookup wrote nothing. */
        async function folderOf(feature: string | null | undefined, bundleHid: string = FIXTURE_BUNDLE_HID): Promise<string> {
            const before = await tree.snapshot();
            try {
                return await featureFolderOf(ctx, feature, bundleHid);
            } finally {
                expect(await tree.snapshot()).toEqual(before);
            }
        }

        async function seed(files: TreeFiles): Promise<void> {
            tree = await ConfigTree.create(files);
            ctx = { configurationsPath: tree.root, fileAdapter: FileAdapter.getInstance() };
        }

        afterEach(async () => {
            await tree.dispose();
        });

        it.each<[string, string | null | undefined]>([['no feature', undefined], ['null', null], ['""', '']])(
            'is "" for a document of the core: %s', async (_label, feature) => {
                await seed({ [FIXTURE_FEATURE_PATH]: FIXTURE_FEATURE_FILE });
                expect(await folderOf(feature)).toBe('');
            });

        it('is "" for a document of the core also in a tree without any feature', async () => {
            await seed({});
            expect(await folderOf(undefined)).toBe('');
        });

        it('is features/<name> for a feature whose yml lies in the tree', async () => {
            await seed({ [FIXTURE_FEATURE_PATH]: FIXTURE_FEATURE_FILE });
            expect(await folderOf(FIXTURE_FEATURE_HID)).toBe(FIXTURE_FEATURE_FOLDER);
            expect(FIXTURE_FEATURE_FOLDER).toBe('features/tracking');
        });

        it('comes from the name of the feature, not from where its yml lies', async () => {
            await seed({ [`${FIXTURE_BUNDLE}/extras/optional.yml`]: FIXTURE_FEATURE_FILE });
            expect(await folderOf(FIXTURE_FEATURE_HID)).toBe('features/tracking');
        });

        it('finds a feature that shares its file with other documents', async () => {
            const sibling = featureYml(SIBLING_HID, 'returns');
            await seed({ [`${FIXTURE_BUNDLE}/features/all.yml`]: `${FIXTURE_FEATURE_FILE}---\n${sibling}` });
            expect(await folderOf(SIBLING_HID)).toBe('features/returns');
            expect(await folderOf(FIXTURE_FEATURE_HID)).toBe('features/tracking');
        });

        it('takes a name of digits as it reads', async () => {
            await seed({ [`${FIXTURE_BUNDLE}/features/2024/2024.feature.yml`]: featureYml(SIBLING_HID, 2024) });
            expect(await folderOf(SIBLING_HID)).toBe('features/2024');
        });

        it('keeps features of the same name in two bundles apart by their hid', async () => {
            await seed({ [FIXTURE_FEATURE_PATH]: FIXTURE_FEATURE_FILE, ...SECOND_BUNDLE_FILES });
            expect(await folderOf(FIXTURE_FEATURE_HID, FIXTURE_BUNDLE_HID)).toBe('features/tracking');
            expect(await folderOf(NAMESAKE_HID, SECOND_BUNDLE_HID)).toBe('features/tracking');
        });

        it('is refused for a feature whose yml is not in the tree', async () => {
            await seed({ [FIXTURE_FEATURE_PATH]: FIXTURE_FEATURE_FILE });
            await expect(folderOf(SIBLING_HID)).rejects.toThrow(
                `Feature "${SIBLING_HID}" not found: the yml of a feature must lie in the configuration tree before a document of it is created`,
            );
        });

        it('is refused for a hid that names a document of another type', async () => {
            const entity = fixtureHid('Entity', 'entity');
            await seed({
                [FIXTURE_FEATURE_PATH]: FIXTURE_FEATURE_FILE,
                [`${FIXTURE_BUNDLE}/entities/parcel.entity.yml`]: yaml.dump({ _hid: entity, type: 'entity', bundle: FIXTURE_BUNDLE_HID, name: 'parcel', label: 'Parcel', fields: {} }),
            });
            await expect(folderOf(entity)).rejects.toThrow(`Feature "${entity}" not found`);
            // A name is no hid: the lookup goes by the hid alone.
            await expect(folderOf(FIXTURE_FEATURE)).rejects.toThrow('Feature "tracking" not found');
        });

        it('is refused for a feature of another bundle', async () => {
            await seed({ [FIXTURE_FEATURE_PATH]: FIXTURE_FEATURE_FILE, ...SECOND_BUNDLE_FILES });
            await expect(folderOf(NAMESAKE_HID, FIXTURE_BUNDLE_HID)).rejects.toThrow(
                `Feature "${NAMESAKE_HID}" (tracking) belongs to bundle "${SECOND_BUNDLE_HID}", not to "${FIXTURE_BUNDLE_HID}": a feature holds documents of its own bundle only`,
            );
            await expect(folderOf(FIXTURE_FEATURE_HID, SECOND_BUNDLE_HID)).rejects.toThrow('a feature holds documents of its own bundle only');
        });

        it.each<[string, unknown, string]>([
            ['a path out of the tree', '../../escaped', '"../../escaped"'],
            ['a folder below', 'sub/tracking', '"sub/tracking"'],
            ['a leading dot', '.hidden', '".hidden"'],
            ['an empty name', '', '""'],
            ['a list', ['tracking'], 'of type object'],
        ])('is refused for a feature whose name cannot be a folder: %s', async (_label, name, shown) => {
            await seed({ [`${FIXTURE_BUNDLE}/features/broken.feature.yml`]: featureYml(SIBLING_HID, name) });
            await expect(folderOf(SIBLING_HID)).rejects.toThrow(
                `Feature "${SIBLING_HID}" has the name ${shown}, which cannot be a folder: it may hold letters, digits, "_" and "-" only`,
            );
        });

        it('is refused for a feature without a name', async () => {
            await seed({ [`${FIXTURE_BUNDLE}/features/broken.feature.yml`]: yaml.dump({ _hid: SIBLING_HID, type: 'feature', bundle: FIXTURE_BUNDLE_HID, label: 'No name' }) });
            await expect(folderOf(SIBLING_HID)).rejects.toThrow(`Feature "${SIBLING_HID}" has no name, so it has no folder`);
        });

        // Below `features` a folder of such a name is a folder like any other, for every loader.
        it.each(['migrations', '_migrations'])('is features/%s for a feature of that name', async (name) => {
            await seed({ [`${FIXTURE_BUNDLE}/features/${name}/${name}.feature.yml`]: featureYml(SIBLING_HID, name) });
            expect(await folderOf(SIBLING_HID)).toBe(`features/${name}`);
        });

        // A copy of the feature yml in another bundle, such as a bundle folder copied by hand. One
        // copy lies before the own yml in the tree and one behind it.
        it.each<[string, Record<string, unknown>]>([['', {}], [', also one marked deleted', { deleted: true }]])(
            'takes the yml of the own bundle, whatever copy of another bundle holds the hid%s', async (_title, extra) => {
                const copy = yaml.dump({ _hid: FIXTURE_FEATURE_HID, type: 'feature', bundle: SECOND_BUNDLE_HID, name: 'tracing', label: 'A copy', ...extra });
                await seed({
                    'aaa/features/tracing/tracing.feature.yml': copy,
                    [FIXTURE_FEATURE_PATH]: FIXTURE_FEATURE_FILE,
                    'zzz/features/tracing/tracing.feature.yml': copy,
                });
                expect(await folderOf(FIXTURE_FEATURE_HID)).toBe('features/tracking');
                // Asked for the other bundle, the copy is the yml of the own bundle.
                expect(await folderOf(FIXTURE_FEATURE_HID, SECOND_BUNDLE_HID)).toBe('features/tracing');
            });

        it('takes a yml that is not marked deleted before one of the same bundle that is', async () => {
            const stale = featureYml(FIXTURE_FEATURE_HID, 'tracing', { deleted: true });
            await seed({
                [`${FIXTURE_BUNDLE}/attic/tracing.feature.yml`]: stale,
                [FIXTURE_FEATURE_PATH]: FIXTURE_FEATURE_FILE,
                [`${FIXTURE_BUNDLE}/zzz/tracing.feature.yml`]: stale,
            });
            expect(await folderOf(FIXTURE_FEATURE_HID)).toBe('features/tracking');
        });

        it('still answers for a feature of the own bundle that is only there marked deleted: whether a feature is installed is not asked here', async () => {
            await seed({ [FIXTURE_FEATURE_PATH]: featureYml(FIXTURE_FEATURE_HID, FIXTURE_FEATURE, { deleted: true }) });
            expect(await folderOf(FIXTURE_FEATURE_HID)).toBe('features/tracking');
        });

        it('takes a yml of the own bundle that is marked deleted before a copy of another bundle that is not', async () => {
            const copy = yaml.dump({ _hid: FIXTURE_FEATURE_HID, type: 'feature', bundle: SECOND_BUNDLE_HID, name: 'tracing', label: 'A copy' });
            await seed({
                'aaa/features/tracing/tracing.feature.yml': copy,
                [FIXTURE_FEATURE_PATH]: featureYml(FIXTURE_FEATURE_HID, FIXTURE_FEATURE, { deleted: true }),
                'zzz/features/tracing/tracing.feature.yml': copy,
            });
            expect(await folderOf(FIXTURE_FEATURE_HID)).toBe('features/tracking');
        });
    });


    describe('the generic writer', () => {
        let restoreLog: () => void = () => undefined;

        beforeAll(() => {
            const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
            restoreLog = () => spy.mockRestore();
        });

        afterAll(() => {
            restoreLog();
        });

        it('writes every type with the key that has no writer of its own', () => {
            expect(GENERIC_CASES.map((c) => c.type).sort()).toEqual([
                'assetType', 'counter', 'dashboard', 'display', 'fieldWidget', 'fieldWidgetType', 'form', 'layout', 'layoutEmbedded', 'menu',
                'persona', 'timeline', 'view', 'workflow',
            ]);
        });

        describe.each(GENERIC_CASES.map((c) => [c.type, c] as const))('%s', (_type, c) => {

            it('sets, keeps and deletes the key by the one rule, files a new document under its feature, and the change kind says so before', async () => {
                const { actual, expected } = await matrixOf(c);
                expect(actual).toEqual(expected);
            });

            it('changes a document in place: it keeps its file, and its neighbour in the file stays as it is', async () => {
                await expectInPlaceUpdates(c);
            });

            it('refuses a create for a feature that is not in the tree, of another bundle, or named by no hid, and writes nothing', async () => {
                await expectRefusedCreates(c);
            });

            it('does not look the feature up for an update, and still refuses a value that is no hid of a feature', async () => {
                await expectUpdatesWithoutLookup(c);
            });
        });

        it('writes a new key right after the bundle, and appends it to a stored document', async () => {
            const menu = GENERIC_CASES.find((c) => c.type === 'menu');
            if (!menu) {
                throw new Error('no menu case');
            }
            expect(await cellOf(menu, 'no document', FEATURE_A)).toBe(
                'kind create · ok · kind unchanged · safety/features/tracking/menus/probe.menu.yml [_hid type bundle feature=A name label weight action]',
            );
            expect(await cellOf(menu, 'no document', ABSENT)).toBe(
                'kind create · ok · kind unchanged · safety/menus/probe.menu.yml [_hid type bundle name label weight action]',
            );
            expect(await cellOf(menu, 'stored without the key', FEATURE_A)).toBe(
                'kind update · ok · kind unchanged · safety/menus/probe.menu.yml [_hid type bundle name label weight action feature=A]',
            );
        });

        // The entity writer and the field writer append the key last as well.
        it('appends a new key after another new key of the same update, which comes in the order of the key rules', async () => {
            const menu = GENERIC_CASES.find((c) => c.type === 'menu');
            if (!menu) {
                throw new Error('no menu case');
            }
            const file = `${FIXTURE_BUNDLE}/${menu.file}`;
            const tree = await ConfigTree.create({ ...FEATURE_FILES, [file]: yaml.dump(menu.created()) });
            try {
                // Sent in another order than the key rules have them.
                const params: IMigrationOperationParams = { tooltip: 'Where a parcel is', icon: 'route', ...paramsOf(menu, FEATURE_A) };
                // A value that is no hid of a feature is refused before anything is written, the other new keys too.
                await expectRefused(tree, menu, { ...params, feature: FIXTURE_FEATURE }, NO_FEATURE_HID);
                expect(await tree.classify(menu.action, params)).toBe('update');
                expect(await tree.apply(menu.action, params)).toBe('ok');
                expect(await documentsOf(tree)).toBe(`${file} [_hid type bundle name label weight action icon tooltip feature=A]`);
                expect(await tree.classify(menu.action, params)).toBe('unchanged');
            } finally {
                await tree.dispose();
            }
        });

        // The change detection of a workflow treats a cleared param like a missing key (clearAware).
        it('counts a cleared key over a document without one as unchanged, also for a type with the clear-aware change detection', async () => {
            const clearAware = GENERIC_DESCRIPTORS.filter((descriptor) => descriptor.persistence.kind === 'migration' && descriptor.persistence.changeKind === 'clearAware');
            expect(clearAware.map((descriptor) => descriptor.type)).toEqual(['workflow']);
            const workflow = genericCase(clearAware[0]);
            for (const shape of [null, '']) {
                expect(await cellOf(workflow, 'stored without the key', shape)).toBe(
                    'kind unchanged · ok · kind unchanged · safety/workflows/probe.workflow.yml [_hid type bundle name label]',
                );
                expect(await cellOf(workflow, 'stored with A', shape)).toBe(
                    'kind update · ok · kind unchanged · safety/workflows/probe.workflow.yml [_hid type bundle name label]',
                );
            }
        });

        it('names the file of a new document below the folder of its feature', () => {
            const menu = ConfigTypeRegistry.getInstance().get('menu');
            if (!menu) {
                throw new Error('no menu descriptor');
            }
            const params = { name: 'probe', bundle: FIXTURE_BUNDLE };
            expect(createdFilePath(menu, params)).toBe('safety/menus/probe.menu.yml');
            expect(createdFilePath(menu, params, '')).toBe('safety/menus/probe.menu.yml');
            expect(createdFilePath(menu, params, FIXTURE_FEATURE_FOLDER)).toBe('safety/features/tracking/menus/probe.menu.yml');
        });

        // MigrationLoader reads the `*.migration.yml` files that lie directly in a folder named
        // migrations or _migrations. Below `features` such a folder is the folder of a feature.
        it.each(['migrations', '_migrations'])('files a document of a feature named %s under it, and the migration loader reads nothing from that folder', async (name) => {
            const menu = GENERIC_CASES.find((c) => c.type === 'menu');
            if (!menu) {
                throw new Error('no menu case');
            }
            const migration = `${FIXTURE_BUNDLE}/migrations/0001__probe.migration.yml`;
            const tree = await ConfigTree.create({
                [migration]: yaml.dump({ _mid: 'probe', source: 'config', sequence: 1, bundle: FIXTURE_BUNDLE, label: 'Probe', operations: [{ action: 'ensureMenu', params: menu.naming }] }),
            });
            try {
                const feature: IMigrationOperationParams = { _hid: FEATURE_B, name, bundle: FIXTURE_BUNDLE };
                const params = paramsOf(menu, FEATURE_B, 'owner');
                expect(await tree.apply('ensureFeature', feature)).toBe('ok');
                expect(await tree.apply(menu.action, params)).toBe('ok');
                expect([...(await tree.snapshot()).keys()].sort()).toEqual([
                    FIXTURE_BUNDLE_PATH, migration, `${FIXTURE_BUNDLE}/features/${name}/${name}.feature.yml`, `${FIXTURE_BUNDLE}/features/${name}/menus/probe.menu.yml`,
                ].sort());
                // The writers find both documents again: the next run changes nothing.
                expect(await tree.classify('ensureFeature', feature)).toBe('unchanged');
                expect(await tree.classify(menu.action, params)).toBe('unchanged');
                // The loader reads the migration of the bundle and nothing below the feature.
                const loaded = await new MigrationLoader().loadMigrations(tree.root);
                expect(loaded.map((one) => one._mid)).toEqual(['probe']);
            } finally {
                await tree.dispose();
            }
        });

        describe('a type that opts out', () => {
            const RETURNS: IMigrationOperationParams = { _hid: FEATURE_B, name: 'returns', bundle: FIXTURE_BUNDLE, label: 'A feature' };
            const SHIPPING: IMigrationOperationParams = { _hid: fixtureHid('Feature', 'anyDoc'), name: 'shipping', bundle: FIXTURE_BUNDLE, label: 'Shipping' };

            it.each<[string, Delivery | undefined]>([['no delivery', undefined], ['owner', 'owner']])(
                'ensureFeature writes no such key and files a feature under no other feature: %s', async (_title, delivery) => {
                    const tree = await ConfigTree.create(FEATURE_FILES);
                    try {
                        const sent = { feature: FEATURE_A, ...(delivery ? { delivery } : {}) };
                        // An update of a stored feature.
                        expect(await tree.classify('ensureFeature', { ...RETURNS, ...sent })).toBe('unchanged');
                        expect(await tree.apply('ensureFeature', { ...RETURNS, ...sent })).toBe('ok');
                        expect(await documentsIn(tree, FEATURE_B_PATH)).toEqual(yaml.loadAll(FEATURE_FILES[FEATURE_B_PATH]));
                        // A create.
                        expect(await tree.apply('ensureFeature', { ...SHIPPING, ...sent })).toBe('ok');
                        expect(await documentsIn(tree, `${FIXTURE_BUNDLE}/features/shipping/shipping.feature.yml`)).toEqual([
                            { _hid: SHIPPING._hid, type: 'feature', bundle: FIXTURE_BUNDLE_HID, name: 'shipping', label: 'Shipping' },
                        ]);
                        expect(await tree.classify('ensureFeature', { ...SHIPPING, ...sent })).toBe('unchanged');
                        expect([...(await tree.snapshot()).keys()].sort()).toEqual(
                            [...Object.keys(FIXTURE_FILES), `${FIXTURE_BUNDLE}/features/shipping/shipping.feature.yml`].sort(),
                        );
                    } finally {
                        await tree.dispose();
                    }
                });

            // The bundle has a writer of its own. A bundle is the core: it belongs to no feature.
            it.each<[string, Delivery | undefined]>([['no delivery', undefined], ['owner', 'owner']])(
                'ensureBundle writes no such key, into a stored bundle or into a new one: %s', async (_title, delivery) => {
                    const tree = await ConfigTree.create(FEATURE_FILES);
                    try {
                        const sent = { feature: FEATURE_A, ...(delivery ? { delivery } : {}) };
                        const bundle: Doc = { _hid: FIXTURE_BUNDLE_HID, type: 'bundle', name: FIXTURE_BUNDLE, label: 'Safety net' };
                        // An update of the stored bundle. The param alone is no change.
                        expect(await tree.classify('ensureBundle', { name: FIXTURE_BUNDLE, ...sent })).toBe('unchanged');
                        expect(await tree.apply('ensureBundle', { name: FIXTURE_BUNDLE, ...sent })).toBe('ok');
                        expect(await documentsIn(tree, FIXTURE_BUNDLE_PATH)).toEqual([bundle]);
                        // An update that changes another key writes that key and nothing else.
                        expect(await tree.apply('ensureBundle', { name: FIXTURE_BUNDLE, description: 'What keeps a parcel safe', ...sent })).toBe('ok');
                        expect(await documentsIn(tree, FIXTURE_BUNDLE_PATH)).toEqual([{ ...bundle, description: 'What keeps a parcel safe' }]);
                        // A create.
                        const depot: IMigrationOperationParams = { _hid: SECOND_BUNDLE_HID, name: 'depot', label: 'Depot', ...sent };
                        expect(await tree.classify('ensureBundle', depot)).toBe('create');
                        expect(await tree.apply('ensureBundle', depot)).toBe('ok');
                        expect(await documentsIn(tree, 'depot/depot.bundle.yml')).toEqual([{ _hid: SECOND_BUNDLE_HID, type: 'bundle', name: 'depot', label: 'Depot' }]);
                        expect(await tree.classify('ensureBundle', depot)).toBe('unchanged');
                        // No bundle yml holds the key, and no other file was written.
                        for (const path of [FIXTURE_BUNDLE_PATH, 'depot/depot.bundle.yml']) {
                            expect((await documentsIn(tree, path)).filter((document) => 'feature' in document)).toEqual([]);
                        }
                        expect([...(await tree.snapshot()).keys()].sort()).toEqual([...Object.keys(FIXTURE_FILES), 'depot/depot.bundle.yml'].sort());
                        expect(await tree.read(FIXTURE_FEATURE_PATH)).toBe(FIXTURE_FEATURE_FILE);
                    } finally {
                        await tree.dispose();
                    }
                });

            it('ensureFeature takes any value of the param, for it does not read it', async () => {
                const tree = await ConfigTree.create(FEATURE_FILES);
                try {
                    expect(await tree.apply('ensureFeature', { ...SHIPPING, feature: FIXTURE_FEATURE, delivery: 'owner' })).toBe('ok');
                    expect(await tree.classify('ensureFeature', { ...SHIPPING, feature: FIXTURE_FEATURE, delivery: 'owner' })).toBe('unchanged');
                } finally {
                    await tree.dispose();
                }
            });
        });
    });


    describe('the entity writer', () => {
        let restoreLog: () => void = () => undefined;
        const FIELDS = { title: fixtureHid('Field__string', 'field'), note: fixtureHid('Field__string', 'noteField') };

        beforeAll(() => {
            const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
            restoreLog = () => spy.mockRestore();
        });

        afterAll(() => {
            restoreLog();
        });

        it('sets, keeps and deletes the key by the one rule, files a new entity under its feature, and the change kind says so before', async () => {
            const { actual, expected } = await matrixOf(ENTITY_CASE);
            expect(actual).toEqual(expected);
        });

        it('writes a new key right after the bundle, and appends it to a stored entity', async () => {
            expect(await cellOf(ENTITY_CASE, 'no document', FEATURE_A, 'owner')).toBe(
                'kind create · ok · kind unchanged · safety/features/tracking/entities/probe.entity.yml [_hid type bundle feature=A name label fields]',
            );
            expect(await cellOf(ENTITY_CASE, 'stored without the key', FEATURE_A, 'owner')).toBe(
                'kind update · ok · kind unchanged · safety/entities/probe.entity.yml [_hid type bundle name label fields feature=A]',
            );
        });

        // Like the generic writer.
        it('appends a new key after another new key of the same update', async () => {
            const tree = await ConfigTree.create({ ...FEATURE_FILES, [ENTITY_FILE]: yaml.dump(createdEntity()) });
            try {
                const params: IMigrationOperationParams = { ...paramsOf(ENTITY_CASE, FEATURE_A), search: { enabled: true }, description: 'A parcel on its way' };
                expect(await tree.classify('ensureEntity', params)).toBe('update');
                expect(await tree.apply('ensureEntity', params)).toBe('ok');
                expect(await documentsOf(tree)).toBe(`${ENTITY_FILE} [_hid type bundle name label fields description search feature=A]`);
                expect(await tree.classify('ensureEntity', params)).toBe('unchanged');
            } finally {
                await tree.dispose();
            }
        });

        it('changes an entity in place: it keeps its file, and its neighbour in the file stays as it is', async () => {
            await expectInPlaceUpdates(ENTITY_CASE);
        });

        it('refuses a create for a feature that is not in the tree, of another bundle, or named by no hid, and writes nothing', async () => {
            await expectRefusedCreates(ENTITY_CASE);
        });

        it('does not look the feature up for an update, and still refuses a value that is no hid of a feature', async () => {
            await expectUpdatesWithoutLookup(ENTITY_CASE);
        });

        it('leaves the fields of the entity and its other keys alone when it writes the key', async () => {
            const stored: Doc = {
                ...createdEntity(), label: 'Parcel', description: 'A parcel on its way', fields: FIELDS, search: { enabled: true, fields: [{ path: 'title' }] },
            };
            const tree = await ConfigTree.create({ ...FEATURE_FILES, [ENTITY_FILE]: yaml.dump(stored) });
            try {
                const steps: Array<[IMigrationOperationParams, Doc]> = [
                    // Its owner says the feature on every delivery. Saying nothing means the core.
                    [paramsOf(ENTITY_CASE, FEATURE_A, 'owner'), { ...stored, feature: FEATURE_A }],
                    [paramsOf(ENTITY_CASE, FEATURE_A, 'dock'), { ...stored, feature: FEATURE_A }],
                    [paramsOf(ENTITY_CASE, null, 'dock'), { ...stored, feature: FEATURE_A }],
                    [paramsOf(ENTITY_CASE, ABSENT), { ...stored, feature: FEATURE_A }],
                    [paramsOf(ENTITY_CASE, FEATURE_B), { ...stored, feature: FEATURE_B }],
                    [paramsOf(ENTITY_CASE, ABSENT, 'owner'), stored],
                ];
                for (const [params, document] of steps) {
                    expect(await tree.apply('ensureEntity', params)).toBe('ok');
                    expect(await documentsIn(tree, ENTITY_FILE)).toEqual([document]);
                }
            } finally {
                await tree.dispose();
            }
        });

        // ensureEntity makes a missing bundle on its way. A feature belongs to a bundle that is there.
        it('does not create the bundle of an entity of a feature', async () => {
            const tree = await ConfigTree.create(FEATURE_FILES);
            try {
                const naming: IMigrationOperationParams = { name: 'probe', bundle: 'depot' };
                for (const delivery of [undefined, 'owner'] as const) {
                    const before = await tree.snapshot();
                    expect(await tree.apply('ensureEntity', { ...naming, feature: FEATURE_A, ...(delivery ? { delivery } : {}) }))
                        .toBe('error: Adapter "config" failed on action "ensureEntity": Bundle "depot" not found');
                    expect(await tree.snapshot()).toEqual(before);
                }
                // Without a feature it makes the bundle, as it always did.
                expect(await tree.apply('ensureEntity', naming)).toBe('ok');
                expect([...(await tree.snapshot()).keys()].sort()).toEqual(
                    [...Object.keys(FIXTURE_FILES), 'depot/depot.bundle.yml', 'depot/entities/probe.entity.yml'].sort(),
                );
            } finally {
                await tree.dispose();
            }
        });

        describe('createEntity', () => {
            const NAMING: IMigrationOperationParams = { _hid: ENTITY_HID, name: 'probe', bundle: FIXTURE_BUNDLE };

            it('files an entity of a feature under that feature, with the key right after the bundle', async () => {
                const tree = await ConfigTree.create(FEATURE_FILES);
                try {
                    expect(await tree.apply('createEntity', { ...NAMING, feature: FEATURE_A })).toBe('ok');
                    expect(await documentsOf(tree)).toBe('safety/features/tracking/entities/probe.entity.yml [_hid type bundle feature=A name label fields]');
                } finally {
                    await tree.dispose();
                }
            });

            it.each<[string, IMigrationOperationParams]>([['no feature', {}], ['null', { feature: null }], ['""', { feature: '' }]])(
                'files an entity of the core as before, without the key: %s', async (_title, sent) => {
                    const tree = await ConfigTree.create(FEATURE_FILES);
                    try {
                        expect(await tree.apply('createEntity', { ...NAMING, ...sent })).toBe('ok');
                        expect(await documentsOf(tree)).toBe('safety/entities/probe.entity.yml [_hid type bundle name label fields]');
                    } finally {
                        await tree.dispose();
                    }
                });

            it('is refused for a feature that cannot take the entity, and writes nothing', async () => {
                const tree = await ConfigTree.create({ ...FEATURE_FILES, ...SECOND_BUNDLE_FILES });
                try {
                    const refusals: Array<[IMigrationOperationParams, string]> = [
                        [{ ...NAMING, feature: fixtureHid('Feature', 'anyDoc') }, `Feature "${fixtureHid('Feature', 'anyDoc')}" not found: the yml of a feature must lie in the configuration tree before a document of it is created`],
                        [{ ...NAMING, feature: NAMESAKE_HID }, `Feature "${NAMESAKE_HID}" (tracking) belongs to bundle "${SECOND_BUNDLE_HID}", not to "${FIXTURE_BUNDLE_HID}": a feature holds documents of its own bundle only`],
                        [{ ...NAMING, feature: FIXTURE_FEATURE }, NO_FEATURE_HID],
                        [{ ...NAMING, bundle: 'depot', feature: FEATURE_A }, 'Bundle "depot" not found'],
                    ];
                    for (const [params, message] of refusals) {
                        const before = await tree.snapshot();
                        expect(await tree.apply('createEntity', params)).toBe(`error: Adapter "config" failed on action "createEntity": ${message}`);
                        expect(await tree.snapshot()).toEqual(before);
                    }
                } finally {
                    await tree.dispose();
                }
            });
        });
    });


    describe('the field writer', () => {
        let restoreLog: () => void = () => undefined;

        beforeAll(() => {
            const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
            restoreLog = () => spy.mockRestore();
        });

        afterAll(() => {
            restoreLog();
        });

        it('sets, keeps and deletes the key by the one rule, files a new field under its feature, and the change kind says so before', async () => {
            const { actual, expected } = await matrixOf(FIELD_CASE);
            expect(actual).toEqual(expected);
        });

        it('writes a new key right after the bundle, and appends it to a stored field', async () => {
            expect(await cellOf(FIELD_CASE, 'no document', FEATURE_A)).toBe(
                'kind create · ok · kind unchanged · safety/features/tracking/fields/probe.field.yml [_hid type fieldType bundle feature=A name label]',
            );
            expect(await cellOf(FIELD_CASE, 'stored without the key', FEATURE_A)).toBe(
                'kind update · ok · kind unchanged · safety/fields/probe.field.yml [_hid type fieldType bundle name label feature=A]',
            );
        });

        // Like the generic writer and the entity writer.
        it('appends a new key after another new key of the same update', async () => {
            const tree = await ConfigTree.create({ ...FEATURE_FILES, [FIELD_FILE]: yaml.dump(createdField()) });
            try {
                const params: IMigrationOperationParams = { ...paramsOf(FIELD_CASE, FEATURE_A), description: 'What the sender wrote', optional: true };
                expect(await tree.classify('ensureField', params)).toBe('update');
                expect(await tree.apply('ensureField', params)).toBe('ok');
                expect(await documentsOf(tree)).toBe(`${FIELD_FILE} [_hid type fieldType bundle name label optional description feature=A]`);
                expect(await tree.classify('ensureField', params)).toBe('unchanged');
            } finally {
                await tree.dispose();
            }
        });

        // A field passes most params through into its yml as they are sent, a null too.
        it.each<[string, null | string]>([['null', null], ['""', '']])('never writes a cleared key into a yml: %s', async (_title, cleared) => {
            for (const stored of [undefined, createdField(), createdField(FEATURE_A)]) {
                const tree = await ConfigTree.create({ ...FEATURE_FILES, ...(stored ? { [FIELD_FILE]: yaml.dump(stored) } : {}) });
                try {
                    expect(await tree.apply('ensureField', paramsOf(FIELD_CASE, cleared))).toBe('ok');
                    expect(await tree.read(FIELD_FILE)).toBe(yaml.dump(createdField()));
                    expect(await tree.read(FIELD_FILE)).not.toContain('feature');
                } finally {
                    await tree.dispose();
                }
            }
        });

        it('changes a field in place: it keeps its file, and its neighbour in the file stays as it is', async () => {
            await expectInPlaceUpdates(FIELD_CASE);
        });

        it('refuses a create for a feature that is not in the tree, of another bundle, or named by no hid, and writes nothing', async () => {
            await expectRefusedCreates(FIELD_CASE);
        });

        it('does not look the feature up for an update, and still refuses a value that is no hid of a feature', async () => {
            await expectUpdatesWithoutLookup(FIELD_CASE);
        });

        // A designer changes the type of a field and renames it through writers of their own. They are sent no feature.
        describe('a field of a feature that is changed through its entity', () => {
            const FIELD_OF_FEATURE = `${FIXTURE_BUNDLE}/${FIXTURE_FEATURE_FOLDER}/fields/probe.field.yml`;
            const ENTITY: Doc = { ...createdEntity(), fields: { probe: FIELD_HID } };
            const FILES: TreeFiles = { ...FEATURE_FILES, [ENTITY_FILE]: yaml.dump(ENTITY), [FIELD_OF_FEATURE]: yaml.dump(createdField(FEATURE_A)) };

            it('changeFieldType keeps the key where it stands and the file where it lies', async () => {
                const tree = await ConfigTree.create(FILES);
                try {
                    expect(await tree.apply('changeFieldType', { entity: 'probe', bundle: FIXTURE_BUNDLE, name: 'probe', from: 'string', to: 'number' })).toBe('ok');
                    expect(await documentsOf(tree)).toBe(
                        `${ENTITY_FILE} [_hid type bundle name label fields] + ${FIELD_OF_FEATURE} [_hid type fieldType bundle feature=A name label]`,
                    );
                    // The type change gives the field a new hid. Nothing else changes.
                    const [field] = await documentsIn(tree, FIELD_OF_FEATURE);
                    expect(field._hid).not.toBe(FIELD_HID);
                    expect(field).toEqual({ ...createdField(FEATURE_A), _hid: field._hid, fieldType: 'number' });
                } finally {
                    await tree.dispose();
                }
            });

            it('renameField keeps the key where it stands and the file where it lies', async () => {
                const tree = await ConfigTree.create(FILES);
                try {
                    expect(await tree.apply('renameField', { entity: 'probe', bundle: FIXTURE_BUNDLE, from: 'probe', to: 'remark' })).toBe('ok');
                    expect(await documentsOf(tree)).toBe(
                        `${ENTITY_FILE} [_hid type bundle name label fields] + ${FIELD_OF_FEATURE} [_hid type fieldType bundle feature=A name label]`,
                    );
                    expect(await documentsIn(tree, FIELD_OF_FEATURE)).toEqual([{ ...createdField(FEATURE_A), name: 'remark' }]);
                } finally {
                    await tree.dispose();
                }
            });
        });

        describe('a field that is created with an entity', () => {
            const TITLE = fixtureHid('Field__string', 'field');
            /** An entity of feature B that holds one field. */
            const ENTITY: Doc = { ...createdEntity(FEATURE_B), fields: { title: TITLE } };
            const DOCKED: Doc = { ...ENTITY, fields: { title: TITLE, probe: FIELD_HID } };
            const NAMED: IMigrationOperationParams = { ...FIELD_CASE.naming, entity: 'probe' };
            const ENTITY_KEYS = '[_hid type bundle feature=B name label fields]';

            it.each<MigrationAction>(['ensureField', 'addField'])('%s files the field under its feature, and the entity keeps its own', async (action) => {
                const tree = await ConfigTree.create({ ...FEATURE_FILES, [ENTITY_FILE]: yaml.dump(ENTITY) });
                try {
                    expect(await tree.apply(action, { ...NAMED, feature: FEATURE_A })).toBe('ok');
                    expect(await documentsOf(tree)).toBe(
                        `${ENTITY_FILE} ${ENTITY_KEYS} + safety/features/tracking/fields/probe.field.yml [_hid type fieldType bundle feature=A name label]`,
                    );
                    expect(await documentsIn(tree, ENTITY_FILE)).toEqual([DOCKED]);
                } finally {
                    await tree.dispose();
                }
            });

            // The owner says nothing, so the new field belongs to the core. That is no word on the entity.
            it.each<MigrationAction>(['ensureField', 'addField'])('%s of an owner that names no feature makes a field of the core, and the entity keeps its own', async (action) => {
                const tree = await ConfigTree.create({ ...FEATURE_FILES, [ENTITY_FILE]: yaml.dump(ENTITY) });
                try {
                    expect(await tree.apply(action, { ...NAMED, delivery: 'owner' })).toBe('ok');
                    expect(await documentsOf(tree)).toBe(`${ENTITY_FILE} ${ENTITY_KEYS} + ${FIELD_FILE} [_hid type fieldType bundle name label]`);
                    expect(await documentsIn(tree, ENTITY_FILE)).toEqual([DOCKED]);
                } finally {
                    await tree.dispose();
                }
            });

            // A dock never says what a document belongs to. That holds also when it has to create the field.
            it.each<MigrationAction>(['ensureField', 'addField'])('%s of a dock that has to create the field makes a field of the core, whatever feature it sends', async (action) => {
                for (const feature of [FEATURE_A, null, FIXTURE_FEATURE]) {
                    const tree = await ConfigTree.create({ ...FEATURE_FILES, [ENTITY_FILE]: yaml.dump(ENTITY) });
                    try {
                        expect(await tree.apply(action, { ...NAMED, feature, delivery: 'dock' })).toBe('ok');
                        expect(await documentsOf(tree)).toBe(`${ENTITY_FILE} ${ENTITY_KEYS} + ${FIELD_FILE} [_hid type fieldType bundle name label]`);
                        expect(await documentsIn(tree, ENTITY_FILE)).toEqual([DOCKED]);
                    } finally {
                        await tree.dispose();
                    }
                }
            });

            it.each<MigrationAction>(['ensureField', 'addField'])('%s is refused for a feature that cannot take the field: neither the field nor the entity is written', async (action) => {
                const tree = await ConfigTree.create({ ...FEATURE_FILES, ...SECOND_BUNDLE_FILES, [ENTITY_FILE]: yaml.dump(ENTITY) });
                try {
                    const unknown = fixtureHid('Feature', 'anyDoc');
                    const refusals: Array<[string | null, string]> = [
                        [unknown, `Feature "${unknown}" not found: the yml of a feature must lie in the configuration tree before a document of it is created`],
                        [NAMESAKE_HID, `Feature "${NAMESAKE_HID}" (tracking) belongs to bundle "${SECOND_BUNDLE_HID}", not to "${FIXTURE_BUNDLE_HID}": a feature holds documents of its own bundle only`],
                        [FIXTURE_FEATURE, NO_FEATURE_HID],
                    ];
                    for (const [feature, message] of refusals) {
                        const before = await tree.snapshot();
                        expect(await tree.apply(action, { ...NAMED, feature })).toBe(`error: Adapter "config" failed on action "${action}": ${message}`);
                        expect(await tree.snapshot()).toEqual(before);
                    }
                } finally {
                    await tree.dispose();
                }
            });

            // With an entity the operation docks a field that is there. It never rewrites that field.
            it.each<[string, IMigrationOperationParams]>([
                ['an owner that names no feature', { delivery: 'owner' }],
                ['another feature', { feature: FEATURE_B }],
                ['a cleared key', { feature: null }],
            ])('ensureField docks a field that is there and leaves its key alone: %s', async (_title, sent) => {
                const tree = await ConfigTree.create({ ...FEATURE_FILES, [ENTITY_FILE]: yaml.dump(ENTITY), [FIELD_FILE]: yaml.dump(createdField(FEATURE_A)) });
                try {
                    expect(await tree.apply('ensureField', { ...NAMED, ...sent })).toBe('ok');
                    expect(await documentsIn(tree, FIELD_FILE)).toEqual([createdField(FEATURE_A)]);
                    expect(await documentsIn(tree, ENTITY_FILE)).toEqual([DOCKED]);
                } finally {
                    await tree.dispose();
                }
            });

            it('ensureFieldInEntity docks a field and touches no key, of the field or of the entity', async () => {
                const tree = await ConfigTree.create({ ...FEATURE_FILES, [ENTITY_FILE]: yaml.dump(ENTITY), [FIELD_FILE]: yaml.dump(createdField(FEATURE_A)) });
                try {
                    const dock: IMigrationOperationParams = { entity: 'probe', bundle: FIXTURE_BUNDLE, key: 'probe', field: FIELD_HID };
                    const sends: Array<IMigrationOperationParams> = [{ delivery: 'owner' }, { delivery: 'owner', feature: FEATURE_A }, { feature: null }];
                    for (const sent of sends) {
                        expect(await tree.apply('ensureFieldInEntity', { ...dock, ...sent })).toBe('ok');
                        expect(await documentsIn(tree, FIELD_FILE)).toEqual([createdField(FEATURE_A)]);
                        expect(await documentsIn(tree, ENTITY_FILE)).toEqual([DOCKED]);
                    }
                } finally {
                    await tree.dispose();
                }
            });
        });
    });


    // One document per bundle and language holds the strings of the core and of every feature.
    describe('the translation writer', () => {
        let restoreLog: () => void = () => undefined;
        const TRANSLATION_HID = fixtureHid('Translation', 'translationDe');
        const TRANSLATION_FILE = `${FIXTURE_BUNDLE}/translation.${FIXTURE_BUNDLE}.de.yml`;
        const NAMING: IMigrationOperationParams = { _hid: TRANSLATION_HID, bundle: FIXTURE_BUNDLE, language: 'de' };
        const STORED: Doc = { _hid: TRANSLATION_HID, type: 'translation', bundle: FIXTURE_BUNDLE_HID, language: 'de', strings: { Parcel: 'Paket', Depot: 'Lager' } };
        /** What an operation can say about the feature. A translation takes none of it. */
        const SENT: ReadonlyArray<[string, IMigrationOperationParams]> = [
            ['no feature', {}], ['feature A', { feature: FEATURE_A }], ['feature B', { feature: FEATURE_B }], ['null', { feature: null }], ['""', { feature: '' }],
            ['a name that is no hid', { feature: FIXTURE_FEATURE }],
        ];
        const DELIVERED: ReadonlyArray<IMigrationOperationParams> = [{}, { delivery: 'owner' }];

        beforeAll(() => {
            const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
            restoreLog = () => spy.mockRestore();
        });

        afterAll(() => {
            restoreLog();
        });

        it.each(SENT)('creates a translation at the root of its bundle without the key: %s', async (_title, sent) => {
            for (const delivery of DELIVERED) {
                const tree = await ConfigTree.create(FEATURE_FILES);
                try {
                    const params = { ...NAMING, strings: { Parcel: 'Paket' }, ...sent, ...delivery };
                    expect(await tree.classify('ensureTranslation', params)).toBe('create');
                    expect(await tree.apply('ensureTranslation', params)).toBe('ok');
                    expect(await documentsOf(tree)).toBe(`${TRANSLATION_FILE} [_hid type bundle language strings]`);
                    expect(await tree.classify('ensureTranslation', params)).toBe('unchanged');
                } finally {
                    await tree.dispose();
                }
            }
        });

        it.each(SENT)('merges the strings into a stored translation and writes no key: %s', async (_title, sent) => {
            for (const delivery of DELIVERED) {
                const tree = await ConfigTree.create({ ...FEATURE_FILES, [TRANSLATION_FILE]: yaml.dump(STORED) });
                try {
                    const params = { ...NAMING, strings: { Parcel: 'Sendung', Route: 'Strecke' }, ...sent, ...delivery };
                    expect(await tree.classify('ensureTranslation', params)).toBe('update');
                    expect(await tree.apply('ensureTranslation', params)).toBe('ok');
                    expect(await documentsIn(tree, TRANSLATION_FILE)).toEqual([{ ...STORED, strings: { Parcel: 'Sendung', Depot: 'Lager', Route: 'Strecke' } }]);
                    expect(await tree.classify('ensureTranslation', params)).toBe('unchanged');
                } finally {
                    await tree.dispose();
                }
            }
        });

        it.each(SENT)('leaves a key set by hand in the stored translation, and does not compare it: %s', async (_title, sent) => {
            for (const delivery of DELIVERED) {
                const byHand = { ...STORED, feature: FEATURE_A };
                const tree = await ConfigTree.create({ ...FEATURE_FILES, [TRANSLATION_FILE]: yaml.dump(byHand) });
                try {
                    // The same strings: the key alone is no change, whatever the operation says about it.
                    const same = { ...NAMING, strings: { Parcel: 'Paket' }, ...sent, ...delivery };
                    expect(await tree.classify('ensureTranslation', same)).toBe('unchanged');
                    const params = { ...NAMING, strings: { Route: 'Strecke' }, ...sent, ...delivery };
                    expect(await tree.apply('ensureTranslation', params)).toBe('ok');
                    expect(await documentsIn(tree, TRANSLATION_FILE)).toEqual([{ ...byHand, strings: { Parcel: 'Paket', Depot: 'Lager', Route: 'Strecke' } }]);
                    expect(await tree.classify('ensureTranslation', params)).toBe('unchanged');
                } finally {
                    await tree.dispose();
                }
            }
        });
    });
});
