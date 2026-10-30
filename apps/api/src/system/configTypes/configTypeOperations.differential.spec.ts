import * as yaml from 'js-yaml';
import type { IMigrationOperationParams } from 'herp-types';
import {
    SAFETY_BUNDLE, SAFETY_BUNDLE_FILE, SAFETY_BUNDLE_HID, SAFETY_BUNDLE_PATH, fixtureHid, type FixtureHexName,
} from '../../../test/configSafetyNet/configTree.js';
import { LEGACY_PAIRS, legacyTimelineParams, timelineDescriptor, type ILegacyPair } from '../../../test/configTypes/legacyDescriptors.js';
import { TwinTrees, withLogs, type IStep, type TreeFiles } from '../../../test/configTypes/twinTrees.js';
import type { ITimeline } from '../timelines/Timeline.js';
import { configParams } from './configParams.js';
import { defineConfigType, type IConfigTypeDescriptor, type IMigrationPersistence } from './defineConfigType.js';
import type { IConfigKeyRule } from './keyRules.js';

/**
 * @file Differential proof of the generic configuration operations (D5): for timeline, view,
 * assetType, menu, workflow, fieldWidgetType and layoutEmbedded, the generic ensure / remove /
 * change detection driven by a test-local descriptor (test/configTypes/legacyDescriptors.ts) must
 * do exactly what the type's legacy functions do — the same yml bytes in the same files, the same
 * results and errors, the same log lines, the same change kinds before and after. The matrix: every
 * key (label, each rule key, keys no writer knows) × absent / undefined / null / "" / 0 / false /
 * true / [] / {} / a value × create / update of a single-document, multi-document, hand-written,
 * soft-deleted document, a same-named document of another bundle, a create over a foreign file;
 * plus the create without hid (or with an empty / null one) and with the bundle looked up by name, an
 * empty bundle hid taken as delivered and a null one falling back to the name, removes of present, missing and
 * soft-deleted documents, an unknown bundle. Also: the designer params of a timeline equal
 * TimelineConfigService's hand-written builder (legacyTimelineParams, replaced by the registry in
 * B3a). Timeline runs with its production descriptor (timeline.configType.ts), the six others with
 * their test-local drafts.
 */

type Values = Record<string, unknown>;

const ENTITY = fixtureHid('Entity', 'entity');
const FIELD = fixtureHid('Field__string', 'field');
const MENU = fixtureHid('Menu', 'menu');
const PARENT_MENU = fixtureHid('Menu', 'parentMenu');
const VIEW = fixtureHid('View', 'view');
const APP = fixtureHid('App', 'app');
const USER = fixtureHid('Content__system__users', 'user');
const LAYOUT = fixtureHid('Layout', 'layout');
const OTHER_BUNDLE = fixtureHid('Bundle', 'secondBundle');

interface ITypeCase {
    pair: ILegacyPair;
    doc: FixtureHexName;
    sibling: FixtureHexName;
    /** A realistic value of every key the writer persists. */
    full: Values;
    /** Keys the type's schema knows but no writer persists (G1, G2), and an operator key. */
    ignored: Values;
}

const pairOf = (type: string): ILegacyPair => {
    const pair = LEGACY_PAIRS.find((candidate) => candidate.descriptor.type === type);
    if (!pair) throw new Error(`no legacy pair for ${type}`);
    return pair;
};

const CASES: Array<ITypeCase> = [
    {
        pair: pairOf('timeline'), doc: 'timeline', sibling: 'timelineSibling',
        full: { description: 'Everything that happened to a parcel', target: ENTITY, sources: { versions: true, comments: true }, actions: [MENU] },
        ignored: { pageSize: 20, collapseThreshold: 4, collapseVisibleBefore: 0, collapseVisibleAfter: 1, 'x-operator': 'kept' },
    },
    {
        pair: pairOf('view'), doc: 'viewDoc', sibling: 'viewSibling',
        full: {
            description: 'All parcels', entity: ENTITY, viewType: { table: { columns: [{ field: FIELD }] } }, actions: [MENU],
            defaultFilter: { status: 'open' }, defaultSort: { createdAt: -1 }, defaultLimit: 25, defaultFieldDesign: 'box',
            predefinedFilters: [{ label: 'Open', filter: { status: 'open' } }],
        },
        ignored: { 'x-operator': 'kept' },
    },
    {
        pair: pairOf('assetType'), doc: 'assetType', sibling: 'assetTypeSibling',
        full: {
            description: 'Delivery notes', allowed: { extensions: ['pdf'] }, fields: { approvalDate: FIELD },
            viewer: { internal: { kind: 'pdf' } }, previewService: { app: APP }, constraints: { maxSize: 1048576 },
            versioning: { mode: 'lastN', keep: 15 },
        },
        ignored: { 'x-operator': 'kept' },
    },
    {
        pair: pairOf('menu'), doc: 'menuDoc', sibling: 'menuSibling',
        full: { tabLabel: 'Parcels', icon: 'local_shipping', parent: PARENT_MENU, weight: 3, action: { link: VIEW }, hiddenInLeftSidebar: true, tooltip: 'All parcels' },
        ignored: { prefill: { status: 'open' }, 'x-operator': 'kept' },
    },
    {
        pair: pairOf('workflow'), doc: 'workflow', sibling: 'workflowSibling',
        full: {
            description: 'Notify on shipment', icon: 'bolt', debug: true, disabled: true, concurrency: 1, timeout: 60, runAs: USER,
            nodes: [{ id: 'start', type: 'contentEvent' }], edges: [{ from: 'start', to: 'end' }],
        },
        ignored: { 'x-operator': 'kept' },
    },
    {
        pair: pairOf('fieldWidgetType'), doc: 'fieldWidgetType', sibling: 'fieldWidgetTypeSibling',
        full: {
            description: 'Price of a position', widgetType: 'input', forFieldsOf: 'Field__document',
            configurationSchema: { currency: { fieldType: 'string' } }, exampleConfiguration: { currency: 'EUR' }, multiple: true,
            systemOnly: true, source: { app: APP, entry: 'widgets/price.js', export: 'priceInput' }, frame: { height: 120 },
        },
        ignored: { deleted: true, 'x-operator': 'kept' },
    },
    {
        pair: pairOf('layoutEmbedded'), doc: 'layoutEmbedded', sibling: 'layoutEmbeddedSibling',
        full: { description: 'Trigger actions', embeddedType: { app: { app: APP, endpoint: 'ui/actions' } } },
        ignored: { deleted: true, root: { elements: [LAYOUT] }, 'x-operator': 'kept' },
    },
];

/** The shapes a param can take; `ABSENT` leaves the key out of the params altogether. */
const ABSENT = Symbol('absent');
const SHAPES: Array<[string, unknown]> = [
    ['absent', ABSENT], ['undefined', undefined], ['null', null], ['""', ''], ['0', 0], ['false', false], ['true', true],
    ['[]', []], ['{}', {}], ['[1]', [1]], ['{a}', { a: 1 }], ['"v"', 'v'], ['value', 'VALUE'],
];

function folderOf(c: ITypeCase): string {
    const folder = c.pair.descriptor.info.folder;
    return 'bundle' in folder ? folder.bundle : '';
}

function ownFile(c: ITypeCase): string {
    return `${SAFETY_BUNDLE}/${folderOf(c)}/probe.${c.pair.descriptor.type}.yml`;
}

function hidOf(c: ITypeCase, name: FixtureHexName): string {
    return fixtureHid(c.pair.descriptor.prefix, name);
}

/** The stored document under test; `undefined` values drop a key from the dump. */
function stored(c: ITypeCase, values: Values): Values {
    return { _hid: hidOf(c, c.doc), type: c.pair.descriptor.type, bundle: SAFETY_BUNDLE_HID, name: 'probe', label: 'Probe', ...values };
}

/** As an operator keeps it: comments, `type` before `_hid`, keys in reverse, an operator key. */
function handWritten(c: ITypeCase, values: Values): string {
    const keys = Object.fromEntries(Object.entries({ ...c.full, ...values }).reverse());
    return [
        `# A ${c.pair.descriptor.type} kept by hand`,
        `type: ${c.pair.descriptor.type}`,
        `_hid: ${hidOf(c, c.doc)}`,
        `bundle: ${SAFETY_BUNDLE_HID}`,
        'name: probe',
        'label: Probe # inline comment',
        yaml.dump(keys).trimEnd(),
        'x-operator-note: a key no schema knows',
        '',
    ].join('\n');
}

function neighbour(c: ITypeCase): string {
    const menu = c.pair.descriptor.type === 'menu';
    return yaml.dump(menu
        ? { _hid: fixtureHid('View', 'neighbourView'), type: 'view', bundle: SAFETY_BUNDLE_HID, name: 'probe', label: 'Neighbour' }
        : { _hid: fixtureHid('Menu', 'neighbourMenu'), type: 'menu', bundle: SAFETY_BUNDLE_HID, name: 'probe', label: 'Neighbour' });
}

function sibling(c: ITypeCase): string {
    return yaml.dump({ _hid: hidOf(c, c.sibling), type: c.pair.descriptor.type, bundle: SAFETY_BUNDLE_HID, name: 'sibling', label: 'Sibling' });
}

function namesake(c: ITypeCase): string {
    return yaml.dump({ _hid: hidOf(c, c.sibling), type: c.pair.descriptor.type, bundle: OTHER_BUNDLE, name: 'probe', label: 'Namesake' });
}

const SHARED_FILE = `${SAFETY_BUNDLE}/shared/shared.yml`;

/** The trees a key × shape cell runs on; `key` holds `"old"` in the stored document unless noted. */
function seedsFor(c: ITypeCase, key: string): Array<[string, TreeFiles]> {
    const bundle = { [SAFETY_BUNDLE_PATH]: SAFETY_BUNDLE_FILE };
    const old: Values = { [key]: 'old' };
    return [
        ['create', bundle],
        ['single, key "old"', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, old)) }],
        ['single, key absent', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, { [key]: undefined })) }],
        ['single, every key, key "old"', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, { ...c.full, ...old })) }],
        ['hand-written', { ...bundle, [ownFile(c)]: handWritten(c, old) }],
        ['multi-document', { ...bundle, [SHARED_FILE]: [neighbour(c), handWritten(c, old), sibling(c)].join('---\n') }],
        ['soft-deleted', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, { ...old, deleted: true })) }],
        ['namesake of another bundle first', { ...bundle, [SHARED_FILE]: [neighbour(c), namesake(c), yaml.dump(stored(c, old))].join('---\n') }],
        ['create over a foreign file', { ...bundle, [ownFile(c)]: [namesake(c), sibling(c)].join('---\n') }],
    ];
}

const IDENTITY: IMigrationOperationParams = { name: 'probe', bundle: SAFETY_BUNDLE, bundleHid: SAFETY_BUNDLE_HID };

function withShape(c: ITypeCase, base: IMigrationOperationParams, key: string, shape: unknown, realistic: boolean): IMigrationOperationParams {
    const params: Values = { ...base };
    if (shape !== ABSENT) {
        params[key] = shape === 'VALUE' ? (realistic && key in c.full ? c.full[key] : 'v2') : shape;
    }
    return params as IMigrationOperationParams;
}

function ensureSteps(params: IMigrationOperationParams): Array<IStep> {
    return [{ kind: 'changeKind', params }, { kind: 'ensure', params }, { kind: 'changeKind', params }];
}

interface IMismatch {
    title: string;
    legacy: string;
    generic: string;
}

async function compare(twins: TwinTrees, c: ITypeCase, title: string, seed: TreeFiles, steps: Array<IStep>, mismatches: Array<IMismatch>): Promise<void> {
    const rendered = await twins.run(c.pair, seed, steps);
    if (rendered.legacy !== rendered.generic) {
        mismatches.push({ title: `${c.pair.descriptor.type}: ${title}`, legacy: rendered.legacy, generic: rendered.generic });
    }
}


describe('generic config operations = legacy writers, byte for byte (D5 differential)', () => {
    let twins: TwinTrees;

    beforeAll(async () => {
        twins = await TwinTrees.create();
    });

    afterAll(async () => {
        await twins.dispose();
    });

    it('the harness sees the writers\' log lines', async () => {
        const { logs } = await withLogs(async () => {
            console.log('probe');
        });
        expect(logs).toEqual(['probe']);
        const rendered = await twins.run(CASES[0].pair, { [SAFETY_BUNDLE_PATH]: SAFETY_BUNDLE_FILE }, ensureSteps({ ...IDENTITY, _hid: hidOf(CASES[0], 'timeline') }));
        expect(rendered.legacy).toContain('log Created timeline "probe" in bundle "safety"');
    });

    describe.each(CASES.map((c) => [c.pair.descriptor.type, c] as const))('%s', (_type, c) => {
        const keys = ['label', ...(c.pair.descriptor.persistence.kind === 'migration' ? c.pair.descriptor.persistence.keys.map((rule) => rule.key) : []), ...Object.keys(c.ignored)];

        it.each(keys)('key %s × every shape × create / update of every stored form', async (key) => {
            const mismatches: Array<IMismatch> = [];
            for (const [seedTitle, seed] of seedsFor(c, key)) {
                for (const [shapeTitle, shape] of SHAPES) {
                    const base = { ...IDENTITY, _hid: hidOf(c, c.doc) } as IMigrationOperationParams;
                    const params = withShape(c, base, key, shape, true);
                    await compare(twins, c, `${key}=${shapeTitle} on ${seedTitle}`, seed, ensureSteps(params), mismatches);
                }
            }
            expect(mismatches).toEqual([]);
        });

        it('every key at once: create, update with changed and with cleared values, and the delivered soft-deleted document', async () => {
            const mismatches: Array<IMismatch> = [];
            const bundle = { [SAFETY_BUNDLE_PATH]: SAFETY_BUNDLE_FILE };
            const full = { ...IDENTITY, _hid: hidOf(c, c.doc), label: 'Probe', ...c.full, ...c.ignored } as IMigrationOperationParams;
            const cleared = Object.fromEntries(Object.keys(c.full).map((key, index) => [key, [null, '', [], {}, false, 0][index % 6]]));
            const scenarios: Array<[string, TreeFiles, Array<IStep>]> = [
                ['create with every key', bundle, ensureSteps(full)],
                ['create, then update with every key cleared', bundle, [...ensureSteps(full), ...ensureSteps({ ...IDENTITY, ...cleared } as IMigrationOperationParams)]],
                ['update of a hand-written document with every key', { ...bundle, [ownFile(c)]: handWritten(c, {}) }, ensureSteps({ ...full, label: 'Changed' })],
                ['delivered soft-deleted document: create (G17)', bundle, ensureSteps({ ...full, deleted: true })],
                ['delivered soft-deleted document over a live one', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, c.full)) }, ensureSteps({ ...full, deleted: true })],
                ['live delivery over a soft-deleted one', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, { ...c.full, deleted: true })) }, ensureSteps({ ...full, deleted: false })],
                ['create without hid and label, the bundle looked up by name', bundle, ensureSteps({ name: 'probe', bundle: SAFETY_BUNDLE })],
                ['create with an empty hid (a new one is generated)', bundle, ensureSteps({ ...IDENTITY, _hid: '' })],
                ['create with a null hid (a new one is generated)', bundle, ensureSteps({ ...IDENTITY, _hid: null })],
                ['an empty bundle hid is taken as delivered', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, {})) }, ensureSteps({ ...IDENTITY, bundleHid: '', label: 'x' })],
                ['a null bundle hid falls back to the bundle name', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, {})) }, ensureSteps({ ...IDENTITY, bundleHid: null, label: 'x' })],
                ['create with an empty label', bundle, ensureSteps({ ...IDENTITY, label: '' })],
                ['update with an empty label', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, {})) }, ensureSteps({ ...IDENTITY, label: '' })],
                ['the delivered hid differs from the stored one', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, {})) }, ensureSteps({ ...full, _hid: hidOf(c, c.sibling) })],
                ['an unknown bundle', bundle, ensureSteps({ name: 'probe', bundle: 'nowhere' })],
                ['no bundle at all', bundle, ensureSteps({ name: 'probe' })],
                ['the bundle hid without its name', bundle, ensureSteps({ name: 'probe', bundleHid: SAFETY_BUNDLE_HID })],
                ['an update by bundle hid without its name', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, {})) }, ensureSteps({ name: 'probe', bundleHid: SAFETY_BUNDLE_HID, label: 'x' })],
                ['several documents of a multi-document file in a row', { ...bundle, [SHARED_FILE]: [neighbour(c), handWritten(c, {}), sibling(c)].join('---\n') }, [
                    ...ensureSteps({ ...full, label: 'First' }),
                    ...ensureSteps({ ...IDENTITY, name: 'sibling', ...c.full }),
                    ...ensureSteps({ ...IDENTITY, name: 'third', _hid: hidOf(c, c.doc), ...c.full }),
                ]],
            ];
            for (const [title, seed, steps] of scenarios) {
                await compare(twins, c, title, seed, steps, mismatches);
            }
            expect(mismatches).toEqual([]);
        });

        it('remove: present, multi-document, hand-written, soft-deleted, missing, unknown bundle, twice', async () => {
            const mismatches: Array<IMismatch> = [];
            const bundle = { [SAFETY_BUNDLE_PATH]: SAFETY_BUNDLE_FILE };
            const remove = (params: IMigrationOperationParams): Array<IStep> => [
                { kind: 'changeKind', params }, { kind: 'remove', params }, { kind: 'changeKind', params },
            ];
            const scenarios: Array<[string, TreeFiles, Array<IStep>]> = [
                ['present', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, c.full)) }, remove(IDENTITY)],
                ['in a multi-document file', { ...bundle, [SHARED_FILE]: [neighbour(c), handWritten(c, {}), sibling(c)].join('---\n') }, remove(IDENTITY)],
                ['after a namesake of another bundle', { ...bundle, [SHARED_FILE]: [neighbour(c), namesake(c), yaml.dump(stored(c, {}))].join('---\n') }, remove(IDENTITY)],
                ['hand-written', { ...bundle, [ownFile(c)]: handWritten(c, {}) }, remove(IDENTITY)],
                ['soft-deleted', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, { deleted: true })) }, remove(IDENTITY)],
                ['missing', bundle, remove(IDENTITY)],
                ['bundle looked up by name', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, {})) }, remove({ name: 'probe', bundle: SAFETY_BUNDLE })],
                ['unknown bundle', bundle, remove({ name: 'probe', bundle: 'nowhere' })],
                ['an empty bundle hid', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, {})) }, remove({ ...IDENTITY, bundleHid: '' })],
                ['twice', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, {})) }, [...remove(IDENTITY), ...remove(IDENTITY)]],
                ['then ensured again', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, c.full)) }, [...remove(IDENTITY), ...ensureSteps({ ...IDENTITY, label: 'Back' })]],
            ];
            for (const [title, seed, steps] of scenarios) {
                await compare(twins, c, title, seed, steps, mismatches);
            }
            expect(mismatches).toEqual([]);
        });
    });

    it('catches a descriptor that misstates a quirk (the harness can fail)', async () => {
        const bundle = { [SAFETY_BUNDLE_PATH]: SAFETY_BUNDLE_FILE };
        const mutate = (type: string, change: (persistence: IMigrationPersistence) => Partial<IMigrationPersistence>, extra: Partial<IConfigTypeDescriptor> = {}): ILegacyPair => {
            const pair = pairOf(type);
            const persistence = pair.descriptor.persistence as IMigrationPersistence;
            return { legacy: pair.legacy, descriptor: defineConfigType({ ...pair.descriptor, ...extra, persistence: { ...persistence, ...change(persistence) } }) };
        };
        const withRule = (persistence: IMigrationPersistence, key: string, rule: Partial<IConfigKeyRule>): ReadonlyArray<IConfigKeyRule> => (
            persistence.keys.map((candidate) => (candidate.key === key ? { key, ...rule } : candidate))
        );
        const caseOf = (type: string): ITypeCase => CASES.find((c) => c.pair.descriptor.type === type) as ITypeCase;
        const stale = (type: string, values: Values): TreeFiles => ({ ...bundle, [ownFile(caseOf(type))]: yaml.dump(stored(caseOf(type), values)) });
        const mutations: Array<[string, ILegacyPair, TreeFiles, Array<IStep>]> = [
            ['timeline deleted written on create', mutate('timeline', (p) => ({ keys: withRule(p, 'deleted', { param: false }) })), bundle, ensureSteps({ ...IDENTITY, deleted: true })],
            ['view defaultFilter kept when cleared', mutate('view', (p) => ({ keys: withRule(p, 'defaultFilter', {}) })), stale('view', { defaultFilter: { a: 1 } }), ensureSteps({ ...IDENTITY, defaultFilter: '' })],
            ['menu without the weight default', mutate('menu', (p) => ({ keys: withRule(p, 'weight', {}) })), bundle, ensureSteps(IDENTITY)],
            ['menu defaults in the wrong order', mutate('menu', (p) => ({ keys: [...p.keys].reverse() })), bundle, ensureSteps(IDENTITY)],
            ['assetType in update order on create', mutate('assetType', () => ({ createOrder: undefined })), bundle, ensureSteps({ ...IDENTITY, description: 'd', allowed: { a: 1 } })],
            ['assetType versioning: false left out of a create (truthy instead of defined)', mutate('assetType', (p) => ({ keys: withRule(p, 'versioning', { keepEmpty: 'falsyOrNoKeys' }) })), bundle, ensureSteps({ ...IDENTITY, versioning: false })],
            ['workflow change detection by keys', mutate('workflow', () => ({ changeKind: 'keys' })), stale('workflow', { debug: true }), ensureSteps({ ...IDENTITY, debug: false })],
            ['fieldWidgetType soft-removed', mutate('fieldWidgetType', () => ({ remove: 'soft' })), stale('fieldWidgetType', {}), [{ kind: 'remove', params: IDENTITY }]],
            ['layoutEmbedded with another noun', mutate('layoutEmbedded', () => ({}), { noun: 'embedded layout' }), bundle, ensureSteps(IDENTITY)],
            ['timeline found by another write identifier', mutate('timeline', () => ({ writeIdentifiers: ['_hid', 'type'] })),
                { ...bundle, [SHARED_FILE]: [namesake(caseOf('timeline')), yaml.dump(stored(caseOf('timeline'), {}))].join('---\n') }, ensureSteps({ ...IDENTITY, label: 'x' })],
        ];
        const undetected: Array<string> = [];
        for (const [title, pair, seed, steps] of mutations) {
            const rendered = await twins.run(pair, seed, steps);
            if (rendered.legacy === rendered.generic) {
                undetected.push(title);
            }
        }
        expect(undetected).toEqual([]);
    });

    it('the designer params of a timeline equal TimelineConfigService\'s former builder, key order included', () => {
        const hid = { toString: () => fixtureHid('Timeline', 'timeline') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const target = { toString: () => ENTITY };
        const variants: Array<Values> = [
            { _hid: hid, bundle: bundleHid, name: 'probe', label: 'Probe', description: 'Feed', target, sources: { versions: true }, actions: [MENU], deleted: true, pageSize: 20 },
            { _hid: hid, bundle: bundleHid, name: 'probe', label: 'Probe' },
            { _hid: hid, bundle: bundleHid, name: 'probe', label: undefined, description: null, target: null, sources: undefined, actions: [] },
        ];
        for (const values of variants) {
            const expected = legacyTimelineParams(values as unknown as ITimeline, SAFETY_BUNDLE);
            const actual = configParams(timelineDescriptor, values as unknown as ITimeline, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
        }
    });
});
