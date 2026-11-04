import { jest } from '@jest/globals';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import type { IMigrationOperationParams, MigrationAction } from 'herp-types';
import TestSetup from '../../../../test/TestSetup.js';
import { ConfigTree, SAFETY_BUNDLE, SAFETY_BUNDLE_HID, fixtureHid, type FixtureHexName } from '../../../../test/configSafetyNet/configTree.js';
import SchemaService from '../../schemas/SchemaService.js';
import FieldService from '../../fields/FieldService.js';
import type SchemaBase from '../../schemas/SchemaBase.js';

/**
 * @file Safety net of the config type registry (BC plan, step 0): the conformance test that is to
 * replace the CLAUDE.md rule "a field added to a config schema must be whitelisted in its ensureX
 * writer and its hasXChanges detector". For every config type it compares the keys of its schema
 * with the keys its ensure writer really persists (on update and on create) and the keys its
 * changeKind really detects — found by probing the writers through the migration executor, not
 * by reading lists. Every difference is an explicit, commented exception below, so the test is
 * green today; fixing a gap fails it until the exception is removed — the lists only shrink (B3c
 * removed Timeline's S5/G1 lines). The types without a migration writer (app, list, appInstance,
 * appSettings, untranslated) are pinned too; counter got its writer and its schema with Q3 (BQ3,
 * gap G6) and moved from them to the writer cases, appInstance got its schema with B8a, and
 * appSettings has one too (still no writer: AppService and AppSettingsService persist them through the DAO).
 * List is a built-in type with no persistence at all: nothing but an admin writes its documents.
 */

type Values = Record<string, unknown>;
/** key → why it is an exception (gap number of notes/BC_CONSISTENCY_PLAN.md / the phase B design). */
type Exceptions = Record<string, string>;

/** Keys every document carries that the writer sets itself — identity and type, never compared. */
const IDENTITY_KEYS = new Set(['_hid', 'type', 'bundle', 'name']);

/** Keys no schema lists but a writer might still persist — probed for every type. */
const EXTRA_CANDIDATES = ['deleted', 'root', 'color', 'strings', 'fields', 'x-unknown'];

/** Values a probe tries until one comes back as written: writers differ in what they call empty. */
const SENTINELS: Array<unknown> = ['probe', 7, true, ['probe'], { probe: true }];

interface ConformanceCase {
    type: string;
    ensure: MigrationAction;
    /** The params that find the probe document. */
    identity: IMigrationOperationParams;
    /** Extra params of the create path. */
    create: IMigrationOperationParams;
    file: string;
    document: (extra: Values) => string;
    schemaKeys: () => Array<string>;
    /** Identity keys of this type besides IDENTITY_KEYS. */
    identityKeys?: Array<string>;
    /** Schema keys the ensure writer never persists on update. */
    notPersisted: Exceptions;
    /** Schema keys changeKind never detects. */
    notDetected: Exceptions;
    /** Persisted keys that are no schema field. */
    writerOnly: Exceptions;
    /** Detected keys that are no schema field. */
    detectedOnly: Exceptions;
    /** Keys persisted on update but never written by the create path. */
    notOnCreate: Exceptions;
}

const DELETED_IS_NO_FIELD = 'soft-delete marker: written by the writers and skipped by ConfigurationDAO, never a schema field';
const DELETED_NOT_ON_CREATE = 'design critique C1/G17: a delivered soft-deleted document is created live';

function schemaKeysOf(type: string): () => Array<string> {
    return () => {
        const schema = SchemaService.getInstance().getSchema(type as never) as SchemaBase | undefined;
        if (!schema) {
            throw new Error(`no schema for ${type}`);
        }
        return Object.keys(schema.fields);
    };
}

/** A document type: `<bundle>/<folder>/probe.<type>.yml`, found by name + bundle. */
function docCase(type: string, prefix: string, doc: FixtureHexName, folder: string, exceptions: Pick<ConformanceCase, 'notPersisted' | 'notDetected' | 'writerOnly' | 'detectedOnly' | 'notOnCreate'>): ConformanceCase {
    const hid = fixtureHid(prefix, doc);
    return {
        type,
        ensure: `ensure${prefix}` as MigrationAction,
        identity: { name: 'probe', bundle: SAFETY_BUNDLE, bundleHid: SAFETY_BUNDLE_HID },
        create: { _hid: hid },
        file: `${SAFETY_BUNDLE}/${folder}/probe.${type}.yml`,
        document: (extra) => yaml.dump({ _hid: hid, type, bundle: SAFETY_BUNDLE_HID, name: 'probe', label: 'Probe', ...extra }),
        schemaKeys: schemaKeysOf(type),
        ...exceptions,
    };
}

const CASES: Array<ConformanceCase> = [
    // S5/G1 (pageSize and the three collapse counts) closed by B3c: persisted and detected since.
    docCase('timeline', 'Timeline', 'timeline', 'timelines', {
        notPersisted: {},
        notDetected: {},
        writerOnly: { deleted: DELETED_IS_NO_FIELD },
        detectedOnly: { deleted: DELETED_IS_NO_FIELD },
        notOnCreate: { deleted: DELETED_NOT_ON_CREATE },
    }),
    docCase('form', 'Form', 'formDoc', 'forms', {
        notPersisted: {},
        notDetected: {},
        writerOnly: { deleted: DELETED_IS_NO_FIELD },
        detectedOnly: { deleted: DELETED_IS_NO_FIELD },
        notOnCreate: { deleted: DELETED_NOT_ON_CREATE },
    }),
    docCase('view', 'View', 'viewDoc', 'views', {
        notPersisted: {},
        notDetected: {},
        writerOnly: { deleted: DELETED_IS_NO_FIELD },
        detectedOnly: { deleted: DELETED_IS_NO_FIELD },
        notOnCreate: { deleted: DELETED_NOT_ON_CREATE },
    }),
    docCase('display', 'Display', 'displayDoc', 'displays', {
        notPersisted: {},
        notDetected: {},
        writerOnly: { deleted: DELETED_IS_NO_FIELD },
        detectedOnly: { deleted: DELETED_IS_NO_FIELD },
        notOnCreate: { deleted: DELETED_NOT_ON_CREATE },
    }),
    docCase('dashboard', 'Dashboard', 'dashboard', 'dashboards', {
        notPersisted: {},
        notDetected: {},
        writerOnly: { deleted: DELETED_IS_NO_FIELD },
        detectedOnly: { deleted: DELETED_IS_NO_FIELD },
        notOnCreate: { deleted: DELETED_NOT_ON_CREATE },
    }),
    docCase('menu', 'Menu', 'menuDoc', 'menus', {
        notPersisted: { prefill: 'S5/G2 — the designer value never reaches the yml' },
        notDetected: { prefill: 'S5/G2' },
        writerOnly: { deleted: DELETED_IS_NO_FIELD },
        detectedOnly: { deleted: DELETED_IS_NO_FIELD },
        notOnCreate: { deleted: DELETED_NOT_ON_CREATE },
    }),
    docCase('persona', 'Persona', 'persona', 'personas', {
        notPersisted: { description: 'S5/G3 — the designer value never reaches the yml' },
        notDetected: { description: 'S5/G3' },
        writerOnly: { deleted: DELETED_IS_NO_FIELD },
        detectedOnly: { deleted: DELETED_IS_NO_FIELD },
        notOnCreate: { deleted: DELETED_NOT_ON_CREATE },
    }),
    docCase('layout', 'Layout', 'layoutDoc', 'layouts', {
        notPersisted: { template: 'S5/G4 — the designer value never reaches the yml' },
        notDetected: { template: 'S5/G4' },
        writerOnly: { root: 'the layout tree: LayoutSchema adds its fields per document at build time, so it is no static field' },
        detectedOnly: { root: 'see writerOnly' },
        notOnCreate: {},
    }),
    docCase('layoutEmbedded', 'LayoutEmbedded', 'layoutEmbedded', 'layouts', {
        notPersisted: {},
        notDetected: {},
        writerOnly: {},
        detectedOnly: {},
        notOnCreate: {},
    }),
    docCase('fieldWidget', 'FieldWidget', 'fieldWidget', 'fieldWidgets', {
        notPersisted: {},
        notDetected: {},
        writerOnly: { deleted: DELETED_IS_NO_FIELD },
        detectedOnly: { deleted: DELETED_IS_NO_FIELD },
        notOnCreate: { deleted: DELETED_NOT_ON_CREATE },
    }),
    docCase('fieldWidgetType', 'FieldWidgetType', 'fieldWidgetType', 'fieldWidgetTypes', {
        notPersisted: {},
        notDetected: {},
        writerOnly: {},
        detectedOnly: {},
        notOnCreate: {},
    }),
    docCase('assetType', 'AssetType', 'assetType', 'assetTypes', {
        notPersisted: {},
        notDetected: {},
        writerOnly: { deleted: DELETED_IS_NO_FIELD },
        detectedOnly: { deleted: DELETED_IS_NO_FIELD },
        notOnCreate: {},
    }),
    docCase('workflow', 'Workflow', 'workflow', 'workflows', {
        notPersisted: {},
        notDetected: {},
        writerOnly: { deleted: DELETED_IS_NO_FIELD },
        detectedOnly: { deleted: DELETED_IS_NO_FIELD },
        notOnCreate: { deleted: DELETED_NOT_ON_CREATE },
    }),
    // Q3 (BQ3): a migration type with a schema since G6 was closed — every key CounterService reads persisted and detected.
    docCase('counter', 'Counter', 'counter', 'counters', {
        notPersisted: {},
        notDetected: {},
        writerOnly: { deleted: DELETED_IS_NO_FIELD },
        detectedOnly: { deleted: DELETED_IS_NO_FIELD },
        notOnCreate: { deleted: DELETED_NOT_ON_CREATE },
    }),
    {
        type: 'bundle',
        ensure: 'ensureBundle',
        identity: { name: 'parcels' },
        create: { _hid: fixtureHid('Bundle', 'secondBundle') },
        file: 'parcels/parcels.bundle.yml',
        document: (extra) => yaml.dump({ _hid: fixtureHid('Bundle', 'secondBundle'), type: 'bundle', name: 'parcels', label: 'Parcels', ...extra }),
        schemaKeys: schemaKeysOf('bundle'),
        notPersisted: {},
        notDetected: {},
        writerOnly: { color: 'written and detected by ensureBundle, but BundleSchema has no color field (dropped at build)' },
        detectedOnly: { color: 'see writerOnly' },
        notOnCreate: {},
    },
    {
        type: 'entity',
        ensure: 'ensureEntity',
        identity: { name: 'parcel', bundle: SAFETY_BUNDLE, bundleHid: SAFETY_BUNDLE_HID },
        create: { _hid: fixtureHid('Entity', 'entity') },
        file: `${SAFETY_BUNDLE}/entities/parcel.entity.yml`,
        document: (extra) => yaml.dump({
            _hid: fixtureHid('Entity', 'entity'), type: 'entity', bundle: SAFETY_BUNDLE_HID, name: 'parcel', label: 'Parcel', fields: {}, ...extra,
        }),
        schemaKeys: schemaKeysOf('entity'),
        notPersisted: { fields: 'deliberate: the map is rebuilt additively by ensureField/ensureFieldInEntity, never written wholesale (ENTITY_KEYS)' },
        notDetected: { fields: 'deliberate, see notPersisted' },
        writerOnly: {},
        detectedOnly: {},
        notOnCreate: {},
    },
    {
        type: 'field',
        ensure: 'ensureField',
        identity: { _hid: fixtureHid('Field__string', 'noteField'), name: 'note', bundle: SAFETY_BUNDLE, bundleHid: SAFETY_BUNDLE_HID, fieldType: 'string' },
        create: {},
        file: `${SAFETY_BUNDLE}/fields/note.field.yml`,
        document: (extra) => yaml.dump({
            _hid: fixtureHid('Field__string', 'noteField'), type: 'field', fieldType: 'string', bundle: SAFETY_BUNDLE_HID, name: 'note', label: 'Note', ...extra,
        }),
        schemaKeys: () => Object.keys(FieldService.getInstance().getFieldSchemaByName('string').fields),
        identityKeys: ['fieldType'],
        notPersisted: {},
        notDetected: {},
        // A standalone field passes every param through that is not in its exclude list
        // (helpers FIELD_EXCLUDE_KEYS, read by the field writers and fieldChangeKind) — so anything persists.
        writerOnly: {
            deleted: 'passthrough', root: 'passthrough', color: 'passthrough', strings: 'passthrough', fields: 'passthrough', 'x-unknown': 'passthrough',
        },
        detectedOnly: {
            deleted: 'passthrough', root: 'passthrough', color: 'passthrough', strings: 'passthrough', fields: 'passthrough', 'x-unknown': 'passthrough',
        },
        notOnCreate: {},
    },
    {
        type: 'translation',
        ensure: 'ensureTranslation',
        identity: { bundle: SAFETY_BUNDLE, bundleHid: SAFETY_BUNDLE_HID, language: 'de' },
        create: { _hid: fixtureHid('Translation', 'translationDe') },
        file: `${SAFETY_BUNDLE}/translation.${SAFETY_BUNDLE}.de.yml`,
        document: (extra) => yaml.dump({
            _hid: fixtureHid('Translation', 'translationDe'), type: 'translation', bundle: SAFETY_BUNDLE_HID, language: 'de', strings: {}, ...extra,
        }),
        schemaKeys: schemaKeysOf('translation'),
        identityKeys: ['language'],
        notPersisted: {},
        notDetected: {},
        writerOnly: { strings: 'merged by ensureTranslation; TranslationSchema validates strings outside its fields (Joi pattern)' },
        detectedOnly: { strings: 'see writerOnly' },
        notOnCreate: {},
    },
];


/**
 * Config types without a migration writer. Their persistence is named, so a registry step that
 * gives one a writer (or a capture rule) has to change this table on purpose.
 */
const NON_MIGRATION_TYPES: Array<{ type: string; prefix: string; schema: boolean; persistence: string }> = [
    { type: 'app', prefix: 'App', schema: true, persistence: 'ConfigurationDAO.set through persistApp and the app store (system/apps/<name>.app.yml), past MigrationService' },
    { type: 'appInstance', prefix: 'AppInstance', schema: true, persistence: 'ConfigurationDAO.set through persistApp and the appInstance store (gitignored <name>.appInstance.yml); hid derived from the app (B8a, G10 closed)' },
    { type: 'appSettings', prefix: 'AppSettings', schema: true, persistence: 'ConfigurationDAO.set through AppSettingsService.save / removeApp and the appSettings store (<name>.appSettings.yml); hid derived from the app' },
    { type: 'list', prefix: 'List', schema: true, persistence: 'registered without persistence: hand-edited only; seeds without _hid get a new hid every boot (G5)' },
    {
        type: 'untranslated', prefix: 'Untranslated', schema: false,
        persistence: 'runtime catalog: TranslationService.flushUntranslated writes <config root>/untranslated.<language>.yml through FileAdapter; Translation.<hex> hids, no bundle',
    },
];


/** Every migration action, so the supports() table below is complete (checked by `tsc`). */
const ALL_ACTIONS = [
    'ensureBundle', 'removeBundle',
    'ensureEntity', 'createEntity', 'removeEntity', 'renameEntity',
    'ensureField', 'ensureFieldInEntity', 'addField', 'removeField', 'renameField', 'changeFieldType', 'setDefault',
    'ensureMenu', 'removeMenu', 'ensurePersona', 'removePersona', 'ensureLayout', 'removeLayout',
    'ensureLayoutEmbedded', 'removeLayoutEmbedded', 'ensureForm', 'removeForm', 'ensureView', 'removeView',
    'ensureDisplay', 'removeDisplay', 'ensureDashboard', 'removeDashboard', 'ensureAssetType', 'removeAssetType',
    'ensureFieldWidgetType', 'removeFieldWidgetType', 'ensureFieldWidget', 'removeFieldWidget',
    'ensureTimeline', 'removeTimeline', 'ensureWorkflow', 'removeWorkflow', 'ensureTranslation', 'removeTranslation',
    'ensureCounter', 'removeCounter',
    'script', 'databaseScript',
] as const satisfies ReadonlyArray<MigrationAction>;

/** Compile-time: fails `tsc` when MigrationAction gains an action this table does not list. */
type UnlistedAction = Exclude<MigrationAction, (typeof ALL_ACTIONS)[number]>;
const EVERY_ACTION_LISTED: [UnlistedAction] extends [never] ? true : false = true;

/** The actions the config adapter does not run — the database adapter's. */
const NOT_CONFIG_ACTIONS = new Set<MigrationAction>(['script', 'databaseScript']);


// ── probing ───────────────────────────────────────────────────────────

function documentOf(raw: string | undefined): Values {
    if (raw === undefined) {
        return {};
    }
    const [document] = yaml.loadAll(raw) as Array<Values>;
    return document ?? {};
}

async function persistedOnUpdate(tree: ConfigTree, c: ConformanceCase, key: string): Promise<boolean> {
    for (const sentinel of SENTINELS) {
        await tree.write({ [c.file]: c.document({ [key]: undefined }) });
        await tree.apply(c.ensure, { ...c.identity, [key]: sentinel });
        if (_.isEqual(documentOf(await tree.read(c.file))[key], sentinel)) {
            return true;
        }
    }
    return false;
}

async function persistedOnCreate(tree: ConfigTree, c: ConformanceCase, key: string): Promise<boolean> {
    for (const sentinel of SENTINELS) {
        await tree.remove(c.file);
        await tree.apply(c.ensure, { ...c.create, ...c.identity, [key]: sentinel });
        if (_.isEqual(documentOf(await tree.read(c.file))[key], sentinel)) {
            return true;
        }
    }
    return false;
}

async function detected(tree: ConfigTree, c: ConformanceCase, key: string): Promise<boolean> {
    await tree.write({ [c.file]: c.document({ [key]: undefined }) });
    for (const sentinel of SENTINELS) {
        if (await tree.classify(c.ensure, { ...c.identity, [key]: sentinel }) === 'update') {
            return true;
        }
    }
    return false;
}

function minus(a: Iterable<string>, b: Set<string>): Array<string> {
    return [...a].filter((key) => !b.has(key)).sort();
}

function keysOf(exceptions: Exceptions): Array<string> {
    return Object.keys(exceptions).sort();
}


// ── the specs ─────────────────────────────────────────────────────────

describe('config type conformance — schema keys vs. persisted and detected keys (BC registry step 0)', () => {

    const test = new TestSetup();
    let restoreLog: () => void = () => undefined;

    beforeAll(async () => {
        await test.beforeAll();
        const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        restoreLog = () => spy.mockRestore();
    });

    afterAll(async () => {
        restoreLog();
        await test.afterAll();
    });


    for (const c of CASES) {
        it(`${c.type}: every schema key is persisted and detected, except the listed gaps`, async () => {
            const identity = new Set([...IDENTITY_KEYS, ...(c.identityKeys ?? [])]);
            const schemaKeys = new Set(c.schemaKeys().filter((key) => !identity.has(key)));
            const candidates = [...new Set([...schemaKeys, ...EXTRA_CANDIDATES])].filter((key) => !identity.has(key));

            const update = new Set<string>();
            const create = new Set<string>();
            const changes = new Set<string>();
            const tree = await ConfigTree.create();
            try {
                for (const key of candidates) {
                    if (await persistedOnUpdate(tree, c, key)) {
                        update.add(key);
                    }
                    if (await persistedOnCreate(tree, c, key)) {
                        create.add(key);
                    }
                    if (await detected(tree, c, key)) {
                        changes.add(key);
                    }
                }
            } finally {
                await tree.dispose();
            }

            expect({
                notPersisted: minus(schemaKeys, update),
                notDetected: minus(schemaKeys, changes),
                writerOnly: minus(update, schemaKeys),
                detectedOnly: minus(changes, schemaKeys),
                notOnCreate: minus(update, create),
                createOnly: minus(create, update),
            }).toEqual({
                notPersisted: keysOf(c.notPersisted),
                notDetected: keysOf(c.notDetected),
                writerOnly: keysOf(c.writerOnly),
                detectedOnly: keysOf(c.detectedOnly),
                notOnCreate: keysOf(c.notOnCreate),
                createOnly: [],
            });
        });
    }


    it('every migration action is claimed by the config adapter, except the database scripts', async () => {
        expect(EVERY_ACTION_LISTED).toBe(true);
        const tree = await ConfigTree.create();
        try {
            const claimed = ALL_ACTIONS.filter((action) => tree.supports(action));
            expect(claimed).toEqual(ALL_ACTIONS.filter((action) => !NOT_CONFIG_ACTIONS.has(action)));
        } finally {
            await tree.dispose();
        }
    });


    it('every config type with a writer has its ensure and remove action', async () => {
        const tree = await ConfigTree.create();
        try {
            for (const c of CASES) {
                const prefix = c.ensure.slice('ensure'.length);
                expect([c.type, tree.supports(c.ensure), tree.supports(`remove${prefix}` as MigrationAction)]).toEqual([c.type, true, true]);
            }
        } finally {
            await tree.dispose();
        }
    });


    it.each(NON_MIGRATION_TYPES)('$type has no migration writer ($persistence)', async ({ type, prefix, schema }) => {
        const tree = await ConfigTree.create();
        try {
            expect(tree.supports(`ensure${prefix}` as MigrationAction)).toBe(false);
            expect(tree.supports(`remove${prefix}` as MigrationAction)).toBe(false);
        } finally {
            await tree.dispose();
        }
        expect(SchemaService.getInstance().getSchema(type as never) !== undefined).toBe(schema);
    });
});
