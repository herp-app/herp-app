import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import type { IMigrationOperationParams } from 'herp-types';
import FileAdapter from '../../adapters/FileAdapter.js';
import {
    SAFETY_BUNDLE, SAFETY_BUNDLE_FILE, SAFETY_BUNDLE_HID, SAFETY_BUNDLE_PATH, fixtureHid, type FixtureHexName,
} from '../../../test/configSafetyNet/configTree.js';
import {
    LEGACY_PAIRS, TIMELINE_COUNT_KEYS, counterReferencePair, dashboardDescriptor, displayDescriptor, fieldWidgetDescriptor, formDescriptor,
    layoutDescriptor, legacyDashboardParams, legacyDisplayParams, legacyFieldWidgetParams, legacyFormParams, legacyLayoutParams, legacyMenuParams,
    legacyPersonaParams, legacyTimelineParams, legacyWorkflowParams, menuDescriptor, menuParamsWithPrefill, personaDescriptor, personaParamsWithDescription,
    timelineDescriptor, timelineParamsSinceB3c, workflowDescriptor, type ILegacyPair,
} from '../../../test/configTypes/legacyDescriptors.js';
import { TwinTrees, runStep, withLogs, writeTree, type IStep, type Side, type TreeFiles } from '../../../test/configTypes/twinTrees.js';
import type { IDashboard } from '../dashboards/Dashboard.js';
import type { IDisplay } from '../displays/Display.js';
import type { IValues } from '../fields/BaseCollection.js';
import type { IFieldWidget } from '../fieldWidgets/FieldWidget.js';
import type { IForm } from '../forms/Form.js';
import type { ILayout } from '../layout/Layout.js';
import type { IMenu } from '../menu/Menu.js';
import type { IPersona } from '../personas/Persona.js';
import type { ITimeline } from '../timelines/Timeline.js';
import type { IWorkflow } from '../workflows/Workflow.js';
import { configParams } from './configParams.js';
import { defineConfigType, type IConfigTypeDescriptor, type IMigrationPersistence } from './defineConfigType.js';
import type { IConfigKeyRule } from './keyRules.js';

/**
 * @file Differential proof of the generic configuration operations (D5): for timeline, view,
 * assetType, menu, workflow, fieldWidgetType, layoutEmbedded, dashboard, persona, fieldWidget,
 * display, form and layout, the generic ensure / remove / change detection driven by the type's descriptor in LEGACY_PAIRS (test/configTypes/legacyDescriptors.ts) must
 * do exactly what the type's legacy functions do — the same yml bytes in the same files, the same
 * results and errors, the same log lines, the same change kinds before and after. The matrix: every
 * key (label, each rule key, keys no writer knows) × absent / undefined / null / "" / 0 / false /
 * true / [] / {} / a value × create / update of a single-document, multi-document, hand-written,
 * soft-deleted document, a same-named document of another bundle, a create over a foreign file;
 * plus the create without hid (or with an empty / null one) and with the bundle looked up by name, an
 * empty bundle hid taken as delivered and a null one falling back to the name, removes of present, missing and
 * soft-deleted documents, an unknown bundle. Also: the designer params of a timeline equal
 * TimelineConfigService's hand-written builder (legacyTimelineParams, replaced by the registry in
 * B3a) with the counts B3c added, those of a menu MenuService's (legacyMenuParams) with its prefill,
 * those of a dashboard DashboardService's (legacyDashboardParams), those of a persona PersonaService's
 * (legacyPersonaParams) with its description, those of a field widget FieldWidgetService's (legacyFieldWidgetParams),
 * those of a display DisplayService's (legacyDisplayParams, its actions mapped item by item), those
 * of a form FormService's (legacyFormParams, its actions likewise, its action layout as it is),
 * those of a layout LayoutService's (legacyLayoutParams, its region tree as it is) and those of a
 * workflow WorkflowConfigService's (legacyWorkflowParams, its runAs as a string, its graph as it is),
 * all replaced by the registry as well, key order included. Every type runs with its production
 * descriptor (timeline/view/menu/layoutEmbedded/dashboard/persona/fieldWidget/display/form/layout/assetType/fieldWidgetType/workflow.configType.ts).
 * B3c's counts are held to their contract over the whole value matrix besides: 0 (and every other
 * value) written on create and update, a cleared value (null or "") never written on create and
 * deleting the key on update, a value not sent leaving the key alone. Counter (BQ3) has no legacy
 * writer: its production descriptor runs the same matrix against a reference writer stating its
 * contract by hand (legacyDescriptors' counterReferencePair) — period, start and kind written
 * unless cleared, deleted when cleared on an update, `deleted` never written by a create, a soft
 * remove. A menu's prefill is held to its contract over the same matrix: a non-empty list written on
 * create and update, anything else never written on create and deleting the key on update, a value
 * not sent leaving the key alone.
 */

type Values = Record<string, unknown>;

const ENTITY = fixtureHid('Entity', 'entity');
const FIELD = fixtureHid('Field__string', 'field');
const WIDGET_TYPE = fixtureHid('FieldWidgetType', 'fieldWidgetType');
const MENU = fixtureHid('Menu', 'menu');
const PARENT_MENU = fixtureHid('Menu', 'parentMenu');
const VIEW = fixtureHid('View', 'view');
const APP = fixtureHid('App', 'app');
const USER = fixtureHid('Content__system__users', 'user');
const LAYOUT = fixtureHid('Layout', 'layout');
const OTHER_BUNDLE = fixtureHid('Bundle', 'secondBundle');
/** The layouts of a dashboard: a layout with a view placed into one of its slots. */
const DASHBOARD_LAYOUTS = [{ layout: LAYOUT, slots: [{ slotId: 'main', element: { view: { viewReference: VIEW } } }] }];
/** The layouts of a display: a layout with a field placed into one of its slots. */
const DISPLAY_LAYOUTS = [{ layout: LAYOUT, slots: [{ slotId: 'main', element: { field: { fieldReference: FIELD } } }] }];
/** The layouts of a form: a layout with a field placed into one of its slots. */
const FORM_LAYOUTS = [{ layout: LAYOUT, slots: [{ slotId: 'main', element: { field: { fieldReference: FIELD } } }] }];
/** The header actions of a form in their order: the built-in save buttons around a menu. */
const ACTION_LAYOUT = ['save', MENU, 'saveBack'];
/** The prefill of a menu: a field of the form it opens, filled from the record on screen. */
const MENU_PREFILL = [{ field: 'customer', source: '{{contentId}}' }];
/** The region tree of a layout: a stack holding a heading and a slot. */
const LAYOUT_ROOT = { id: 'root', layout: 'stack', elements: [{ heading: { id: 'title', props: { text: 'Parcel', level: 1 } } }, { slot: { id: 'main' } }] };

interface ITypeCase {
    pair: ILegacyPair;
    doc: FixtureHexName;
    sibling: FixtureHexName;
    /** A realistic value of every key the writer persists. */
    full: Values;
    /** Keys the type's schema knows but no writer persists, and an operator key. */
    ignored: Values;
}

const pairOf = (type: string): ILegacyPair => {
    const pair = [...LEGACY_PAIRS, counterReferencePair].find((candidate) => candidate.descriptor.type === type);
    if (!pair) throw new Error(`no legacy pair for ${type}`);
    return pair;
};

const CASES: Array<ITypeCase> = [
    {
        pair: pairOf('timeline'), doc: 'timeline', sibling: 'timelineSibling',
        full: {
            description: 'Everything that happened to a parcel', pageSize: 20, collapseThreshold: 4, collapseVisibleBefore: 0, collapseVisibleAfter: 1,
            target: ENTITY, sources: { versions: true, comments: true }, actions: [MENU],
        },
        ignored: { 'x-operator': 'kept' },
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
        full: {
            tabLabel: 'Parcels', icon: 'local_shipping', parent: PARENT_MENU, weight: 3, action: { link: VIEW }, hiddenInLeftSidebar: true, tooltip: 'All parcels',
            prefill: MENU_PREFILL,
        },
        ignored: { 'x-operator': 'kept' },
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
    {
        pair: pairOf('dashboard'), doc: 'dashboard', sibling: 'dashboardSibling',
        full: { description: 'The parcels of the day', layouts: DASHBOARD_LAYOUTS },
        ignored: { 'x-operator': 'kept' },
    },
    {
        pair: pairOf('persona'), doc: 'persona', sibling: 'personaSibling',
        full: { description: 'Ships parcels', icon: 'person', color: '#3366ff', primaryMenu: MENU, weight: 2 },
        ignored: { 'x-operator': 'kept' },
    },
    {
        pair: pairOf('fieldWidget'), doc: 'fieldWidget', sibling: 'fieldWidgetSibling',
        full: { description: 'Notes of a parcel', widgetType: WIDGET_TYPE, forField: FIELD, configuration: { minRows: 3 } },
        ignored: { 'x-operator': 'kept' },
    },
    {
        pair: pairOf('display'), doc: 'displayDoc', sibling: 'displaySibling',
        full: {
            description: 'A parcel at a glance', headerTitle: '{{values.name}}', defaultFieldDesign: 'boxWhenLabeled', entity: ENTITY,
            layouts: DISPLAY_LAYOUTS, actions: [MENU], contextSchema: { customer: { fieldType: 'reference' } },
        },
        ignored: { 'x-operator': 'kept' },
    },
    {
        pair: pairOf('form'), doc: 'formDoc', sibling: 'formSibling',
        full: {
            description: 'Edit a parcel', headerTitle: '{{values.name}}', entity: ENTITY, layouts: FORM_LAYOUTS, actions: [MENU],
            actionLayout: ACTION_LAYOUT, contextSchema: { duplicate: { fieldType: 'boolean' } },
        },
        ignored: { 'x-operator': 'kept' },
    },
    {
        pair: pairOf('layout'), doc: 'layoutDoc', sibling: 'layoutSibling',
        full: { root: LAYOUT_ROOT },
        ignored: { deleted: true, template: true, 'x-operator': 'kept' },
    },
    {
        pair: pairOf('counter'), doc: 'counter', sibling: 'counterSibling',
        full: { period: 'week', start: 1000, kind: 'weight' },
        ignored: { 'x-operator': 'kept' },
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

    /** One side on a fresh tree: the change kind, the ensure, the change kind again, and what the document holds under `key` then. */
    async function ensureOn(c: ITypeCase, side: Side, seed: TreeFiles, key: string, params: IMigrationOperationParams): Promise<string> {
        const root = twins.root(side);
        await Fs.promises.rm(root, { recursive: true, force: true });
        await Fs.promises.mkdir(root, { recursive: true });
        await writeTree(root, seed);
        const ctx = { configurationsPath: root, fileAdapter: FileAdapter.getInstance() };
        const before = await runStep(ctx, c.pair, side, { kind: 'changeKind', params });
        const result = await runStep(ctx, c.pair, side, { kind: 'ensure', params });
        const after = await runStep(ctx, c.pair, side, { kind: 'changeKind', params });
        const document = yaml.load(await Fs.promises.readFile(Path.join(root, ownFile(c)), 'utf-8')) as Values;
        return `${before} · ${result} · ${after} · ${key in document ? `${key}: ${JSON.stringify(document[key])}` : 'no key'}`;
    }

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
                ['create under a name holding a path separator', bundle, ensureSteps({ ...IDENTITY, name: 'sub/probe' })],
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
        const isCount = (key: string): boolean => (TIMELINE_COUNT_KEYS as ReadonlyArray<string>).includes(key);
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
            ['dashboard empty description written on create (onCreate "defined")', mutate('dashboard', (p) => ({ keys: withRule(p, 'description', { onCreate: 'defined' }) })),
                bundle, ensureSteps({ ...IDENTITY, description: '' })],
            ['persona without the weight default', mutate('persona', (p) => ({ keys: withRule(p, 'weight', {}) })), bundle, ensureSteps(IDENTITY)],
            // The rule of a persona's description, each part misstated.
            ['persona empty description written on create (onCreate "defined")', mutate('persona', (p) => ({ keys: withRule(p, 'description', { onCreate: 'defined' }) })),
                bundle, ensureSteps({ ...IDENTITY, description: '' })],
            ['persona emptied description deleted on update (keepEmpty "falsy")', mutate('persona', (p) => ({ keys: withRule(p, 'description', { keepEmpty: 'falsy' }) })),
                stale('persona', { description: 'Ships parcels' }), ensureSteps({ ...IDENTITY, description: '' })],
            ['persona description created after the icon', mutate('persona', (p) => ({ keys: [...p.keys.filter((rule) => rule.key !== 'description'), ...p.keys.filter((rule) => rule.key === 'description')] })),
                bundle, ensureSteps({ ...IDENTITY, description: 'd', icon: 'person' })],
            ['persona description not compared by changeKind', mutate('persona', () => ({ changeKindKeys: ['label', 'icon', 'color', 'primaryMenu', 'weight', 'deleted'] })),
                stale('persona', { description: 'Ships parcels' }), ensureSteps({ ...IDENTITY, description: 'Ships and tracks parcels' })],
            ['fieldWidget empty configuration deleted on update (keepEmpty "noKeys")', mutate('fieldWidget', (p) => ({ keys: withRule(p, 'configuration', { keepEmpty: 'noKeys' }) })),
                stale('fieldWidget', { configuration: { minRows: 3 } }), ensureSteps({ ...IDENTITY, configuration: {} })],
            ['fieldWidget missing under another noun', mutate('fieldWidget', () => ({}), { nounCapitalized: 'Field widget' }), bundle, [{ kind: 'remove', params: IDENTITY }]],
            ['display null defaultFieldDesign left out of a create (onCreate "truthy")', mutate('display', (p) => ({ keys: withRule(p, 'defaultFieldDesign', {}) })),
                bundle, ensureSteps({ ...IDENTITY, defaultFieldDesign: null })],
            ['display empty contextSchema written on create (onCreate "truthy")', mutate('display', (p) => ({ keys: withRule(p, 'contextSchema', { keepEmpty: 'noKeys' }) })),
                bundle, ensureSteps({ ...IDENTITY, contextSchema: {} })],
            ['display cleared contextSchema kept on update (keepEmpty true)', mutate('display', (p) => ({ keys: withRule(p, 'contextSchema', { onCreate: 'noKeys' }) })),
                stale('display', { contextSchema: { customer: { fieldType: 'reference' } } }), ensureSteps({ ...IDENTITY, contextSchema: {} })],
            ['form empty actionLayout left out of a create (onCreate "notNonEmptyArray")', mutate('form', (p) => ({ keys: withRule(p, 'actionLayout', { onCreate: 'notNonEmptyArray' }) })),
                bundle, ensureSteps({ ...IDENTITY, actionLayout: [] })],
            ['form empty actionLayout deleted on update (keepEmpty "notNonEmptyArray")', mutate('form', (p) => ({ keys: withRule(p, 'actionLayout', { keepEmpty: 'notNonEmptyArray' }) })),
                stale('form', { actionLayout: ACTION_LAYOUT }), ensureSteps({ ...IDENTITY, actionLayout: [] })],
            ['form cleared contextSchema kept on update (keepEmpty true)', mutate('form', (p) => ({ keys: withRule(p, 'contextSchema', { onCreate: 'noKeys' }) })),
                stale('form', { contextSchema: { duplicate: { fieldType: 'boolean' } } }), ensureSteps({ ...IDENTITY, contextSchema: {} })],
            ['layout soft-removed', mutate('layout', () => ({ remove: 'soft' })), stale('layout', {}), [{ kind: 'remove', params: IDENTITY }]],
            ['layout empty root written on create (onCreate "defined")', mutate('layout', (p) => ({ keys: withRule(p, 'root', { onCreate: 'defined' }) })),
                bundle, ensureSteps({ ...IDENTITY, root: null })],
            ['layout cleared root deleted on update (keepEmpty "falsy")', mutate('layout', (p) => ({ keys: withRule(p, 'root', { keepEmpty: 'falsy' }) })),
                stale('layout', { root: LAYOUT_ROOT }), ensureSteps({ ...IDENTITY, root: null })],
            ['layout deleted written on update', mutate('layout', (p) => ({ keys: [...p.keys, { key: 'deleted', onCreate: 'omit', param: false }] })),
                stale('layout', {}), ensureSteps({ ...IDENTITY, deleted: true })],
            ['layout template written on create', mutate('layout', (p) => ({ keys: [...p.keys, { key: 'template' }] })),
                bundle, ensureSteps({ ...IDENTITY, template: true })],
            ['layout root not compared by changeKind', mutate('layout', () => ({ changeKindKeys: ['label'] })),
                stale('layout', { root: LAYOUT_ROOT }), ensureSteps({ ...IDENTITY, root: { id: 'other' } })],
            ['timeline found by another write identifier', mutate('timeline', () => ({ writeIdentifiers: ['_hid', 'type'] })),
                { ...bundle, [SHARED_FILE]: [namesake(caseOf('timeline')), yaml.dump(stored(caseOf('timeline'), {}))].join('---\n') }, ensureSteps({ ...IDENTITY, label: 'x' })],
            // B3c: the rules of the counts, each one misstated.
            ['timeline count written as null on create (onCreate "defined")', mutate('timeline', (p) => ({ keys: withRule(p, 'pageSize', { onCreate: 'defined', keepEmpty: 'nullOrEmptyString' }) })),
                bundle, ensureSteps({ ...IDENTITY, pageSize: null })],
            ['timeline count 0 left out of a create (onCreate "truthy")', mutate('timeline', (p) => ({ keys: withRule(p, 'collapseVisibleBefore', { keepEmpty: 'nullOrEmptyString' }) })),
                bundle, ensureSteps({ ...IDENTITY, collapseVisibleBefore: 0 })],
            ['timeline cleared count kept as null on update (keepEmpty true)', mutate('timeline', (p) => ({ keys: withRule(p, 'collapseThreshold', { onCreate: 'nullOrEmptyString' }) })),
                stale('timeline', { collapseThreshold: 4 }), ensureSteps({ ...IDENTITY, collapseThreshold: null })],
            ['timeline count 0 deleted on update (keepEmpty "falsy")', mutate('timeline', (p) => ({ keys: withRule(p, 'collapseVisibleAfter', { onCreate: 'nullOrEmptyString', keepEmpty: 'falsy' }) })),
                stale('timeline', { collapseVisibleAfter: 1 }), ensureSteps({ ...IDENTITY, collapseVisibleAfter: 0 })],
            ['timeline counts created after the actions', mutate('timeline', (p) => ({ keys: [...p.keys.filter((rule) => !isCount(rule.key)), ...p.keys.filter((rule) => isCount(rule.key))] })),
                bundle, ensureSteps({ ...IDENTITY, description: 'd', pageSize: 20, target: ENTITY })],
            ['timeline counts not compared by changeKind', mutate('timeline', () => ({ changeKindKeys: ['label', 'description', 'target', 'sources', 'actions', 'deleted'] })),
                stale('timeline', { pageSize: 50 }), ensureSteps({ ...IDENTITY, pageSize: 20 })],
            // The rules of a menu's prefill, each one misstated.
            ['menu empty prefill written on create (onCreate "defined")', mutate('menu', (p) => ({ keys: withRule(p, 'prefill', { onCreate: 'defined', keepEmpty: 'notNonEmptyArray' }) })),
                bundle, ensureSteps({ ...IDENTITY, prefill: [] })],
            ['menu emptied prefill kept on update (keepEmpty true)', mutate('menu', (p) => ({ keys: withRule(p, 'prefill', { onCreate: 'notNonEmptyArray' }) })),
                stale('menu', { prefill: MENU_PREFILL }), ensureSteps({ ...IDENTITY, prefill: [] })],
            ['menu prefill created before the tooltip', mutate('menu', (p) => ({ keys: [...p.keys.filter((rule) => rule.key === 'prefill'), ...p.keys.filter((rule) => rule.key !== 'prefill')] })),
                bundle, ensureSteps({ ...IDENTITY, tooltip: 't', prefill: MENU_PREFILL })],
            ['menu prefill not compared by changeKind', mutate('menu', () => ({ changeKindKeys: ['label', 'tabLabel', 'icon', 'parent', 'weight', 'action', 'hiddenInLeftSidebar', 'tooltip', 'deleted'] })),
                stale('menu', { prefill: MENU_PREFILL }), ensureSteps({ ...IDENTITY, prefill: [{ field: 'customer', source: 'other' }] })],
            // BQ3: the counter's rules, each one misstated against its reference.
            ['counter start written as null on create (onCreate "defined")', mutate('counter', (p) => ({ keys: withRule(p, 'start', { onCreate: 'defined', keepEmpty: 'nullOrEmptyString' }) })),
                bundle, ensureSteps({ ...IDENTITY, start: null })],
            ['counter cleared period kept as null on update (keepEmpty true)', mutate('counter', (p) => ({ keys: withRule(p, 'period', { onCreate: 'nullOrEmptyString' }) })),
                stale('counter', { period: 'week' }), ensureSteps({ ...IDENTITY, period: null })],
            ['counter start 0 left out of a create (onCreate "truthy")', mutate('counter', (p) => ({ keys: withRule(p, 'start', { keepEmpty: 'nullOrEmptyString' }) })),
                bundle, ensureSteps({ ...IDENTITY, start: 0 })],
            ['counter kind not compared by changeKind', mutate('counter', () => ({ changeKindKeys: ['label', 'period', 'start', 'deleted'] })),
                stale('counter', { kind: 'serial' }), ensureSteps({ ...IDENTITY, kind: 'weight' })],
            ['counter deleted written on create', mutate('counter', (p) => ({ keys: withRule(p, 'deleted', { param: false }) })), bundle, ensureSteps({ ...IDENTITY, deleted: true })],
            ['counter removed by unlinking its file', mutate('counter', () => ({ remove: 'unlink' })), stale('counter', {}), [{ kind: 'remove', params: IDENTITY }]],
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

    it('the designer params of a timeline equal TimelineConfigService\'s former builder with the counts of B3c, key order included', () => {
        const hid = { toString: () => fixtureHid('Timeline', 'timeline') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const target = { toString: () => ENTITY };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'probe', label: 'Probe', description: 'Feed', target, sources: { versions: true }, actions: [MENU], deleted: true,
                pageSize: 20, collapseThreshold: 4, collapseVisibleBefore: 0, collapseVisibleAfter: 1,
            },
            { _hid: hid, bundle: bundleHid, name: 'probe', label: 'Probe' },
            { _hid: hid, bundle: bundleHid, name: 'probe', label: undefined, description: null, target: null, sources: undefined, actions: [], pageSize: null, collapseThreshold: '' },
        ];
        for (const values of variants) {
            const expected = timelineParamsSinceB3c(values as unknown as ITimeline, SAFETY_BUNDLE);
            const actual = configParams(timelineDescriptor, values as unknown as ITimeline, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            // Besides the counts, the former builder's object.
            expect(Object.entries(_.omit(actual, TIMELINE_COUNT_KEYS))).toEqual(Object.entries(legacyTimelineParams(values as unknown as ITimeline, SAFETY_BUNDLE)));
        }

        // An update: a count the document held and lost was cleared, and travels as null; one it
        // never held, and every key whose writer keeps a null (description, target, …), stays as before.
        const previous = { ...variants[0] } as unknown as IValues;
        const values = { _hid: hid, bundle: bundleHid, name: 'probe', label: 'Probe', collapseVisibleBefore: 0 } as unknown as ITimeline;
        const update = configParams(timelineDescriptor, values, SAFETY_BUNDLE, previous);
        expect(Object.entries(update)).toEqual(Object.entries(timelineParamsSinceB3c(values, SAFETY_BUNDLE, previous)));
        expect(update).toMatchObject({ pageSize: null, collapseThreshold: null, collapseVisibleBefore: 0, collapseVisibleAfter: null });
        expect([update.description, update.target, update.sources, update.actions]).toEqual([undefined, undefined, undefined, undefined]);
        const neverHeld = configParams(timelineDescriptor, values, SAFETY_BUNDLE, { ...previous, pageSize: undefined } as IValues);
        expect(Object.entries(neverHeld).filter(([key]) => key === 'pageSize')).toEqual([['pageSize', undefined]]);
    });

    it('the designer params of a menu equal MenuService\'s former builder with the prefill, key order included', () => {
        const hid = { toString: () => fixtureHid('Menu', 'menuDoc') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const parent = { toString: () => PARENT_MENU };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'parcels', label: 'Parcels', tabLabel: 'All parcels', icon: 'local_shipping', parent, weight: 3,
                action: { link: VIEW }, hiddenInLeftSidebar: true, tooltip: 'Every parcel', deleted: true, prefill: [{ field: 'status', source: 'open' }],
            },
            { _hid: hid, bundle: bundleHid, name: 'parcels', label: 'Parcels' },
            { _hid: fixtureHid('Menu', 'menuDoc'), bundle: SAFETY_BUNDLE_HID, name: 'parcels', label: 'Parcels', parent: PARENT_MENU, action: { edit: fixtureHid('Form', 'formDoc') } },
            {
                _hid: hid, bundle: bundleHid, name: 'parcels', label: undefined, tabLabel: null, icon: '', parent: null, weight: 0, action: {},
                hiddenInLeftSidebar: false, tooltip: undefined, prefill: [],
            },
        ];
        for (const values of variants) {
            const expected = menuParamsWithPrefill(values as unknown as IMenu, SAFETY_BUNDLE);
            const actual = configParams(menuDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
            // Besides the prefill, the former builder's object.
            expect(Object.entries(_.omit(actual, 'prefill'))).toEqual(Object.entries(legacyMenuParams(values as unknown as IMenu, SAFETY_BUNDLE)));
        }
    });

    it('the designer params of a dashboard equal DashboardService\'s former builder, key order included', () => {
        const hid = { toString: () => fixtureHid('Dashboard', 'dashboard') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const variants: Array<Values> = [
            { _hid: hid, bundle: bundleHid, name: 'overview', label: 'Overview', description: 'The parcels of the day', layouts: DASHBOARD_LAYOUTS, deleted: true },
            { _hid: hid, bundle: bundleHid, name: 'overview', label: 'Overview' },
            { _hid: fixtureHid('Dashboard', 'dashboard'), bundle: SAFETY_BUNDLE_HID, name: 'overview', label: 'Overview', layouts: [] },
            { _hid: hid, bundle: bundleHid, name: 'overview', label: undefined, description: null, layouts: null },
            { _hid: hid, bundle: bundleHid, name: 'overview', label: '', description: '', layouts: undefined },
        ];
        for (const values of variants) {
            const expected = legacyDashboardParams(values as unknown as IDashboard, SAFETY_BUNDLE);
            const actual = configParams(dashboardDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
    });

    it('the designer params of a persona equal PersonaService\'s former builder with the description, key order included', () => {
        const hid = { toString: () => fixtureHid('Persona', 'persona') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const primaryMenu = { toString: () => MENU };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'shipper', label: 'Shipper', description: 'Ships parcels', icon: 'person', color: '#3366ff',
                primaryMenu, weight: 2, deleted: true,
            },
            { _hid: hid, bundle: bundleHid, name: 'shipper', label: 'Shipper' },
            { _hid: fixtureHid('Persona', 'persona'), bundle: SAFETY_BUNDLE_HID, name: 'shipper', label: 'Shipper', primaryMenu: MENU, weight: 0 },
            { _hid: hid, bundle: bundleHid, name: 'shipper', label: undefined, description: null, icon: null, color: '', primaryMenu: null, weight: undefined },
            { _hid: hid, bundle: bundleHid, name: 'shipper', label: '', description: '' },
        ];
        for (const values of variants) {
            const expected = personaParamsWithDescription(values as unknown as IPersona, SAFETY_BUNDLE);
            const actual = configParams(personaDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
            // Besides the description, the former builder's object.
            expect(Object.entries(_.omit(actual, 'description'))).toEqual(Object.entries(legacyPersonaParams(values as unknown as IPersona, SAFETY_BUNDLE)));
        }
    });

    it('the designer params of a field widget equal FieldWidgetService\'s former builder, key order included', () => {
        const hid = { toString: () => fixtureHid('FieldWidget', 'fieldWidget') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const widgetType = { toString: () => WIDGET_TYPE };
        const forField = { toString: () => FIELD };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'notes', label: 'Notes', description: 'Notes of a parcel', widgetType, forField,
                configuration: { minRows: 3 }, deleted: true,
            },
            { _hid: hid, bundle: bundleHid, name: 'notes', label: 'Notes' },
            { _hid: fixtureHid('FieldWidget', 'fieldWidget'), bundle: SAFETY_BUNDLE_HID, name: 'notes', label: 'Notes', widgetType: WIDGET_TYPE, forField: FIELD, configuration: {} },
            { _hid: hid, bundle: bundleHid, name: 'notes', label: undefined, description: null, widgetType: null, forField: null, configuration: undefined },
            { _hid: hid, bundle: bundleHid, name: 'notes', label: '', description: '', widgetType, forField: undefined, configuration: null },
        ];
        for (const values of variants) {
            const expected = legacyFieldWidgetParams(values as unknown as IFieldWidget, SAFETY_BUNDLE);
            const actual = configParams(fieldWidgetDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
    });

    it('the designer params of a display equal DisplayService\'s former builder, its actions item by item, key order included', () => {
        const hid = { toString: () => fixtureHid('Display', 'displayDoc') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const entity = { toString: () => ENTITY };
        const menu = { toString: () => MENU };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', description: 'A parcel at a glance', headerTitle: '{{values.name}}',
                defaultFieldDesign: 'box', entity, layouts: DISPLAY_LAYOUTS, actions: [menu, PARENT_MENU], contextSchema: { customer: { fieldType: 'reference' } },
                deleted: true,
            },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel' },
            { _hid: fixtureHid('Display', 'displayDoc'), bundle: SAFETY_BUNDLE_HID, name: 'parcel', label: 'Parcel', entity: ENTITY, layouts: [], actions: [], contextSchema: {} },
            {
                _hid: hid, bundle: bundleHid, name: 'parcel', label: undefined, description: null, headerTitle: '', defaultFieldDesign: null, entity: null,
                layouts: null, actions: null, contextSchema: null,
            },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: '', defaultFieldDesign: undefined, entity: undefined, actions: [menu, null, undefined], contextSchema: undefined },
        ];
        for (const values of variants) {
            const expected = legacyDisplayParams(values as unknown as IDisplay, SAFETY_BUNDLE);
            const actual = configParams(displayDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
        // A new list of strings, the document's own list left as it is.
        const actions = [menu, null];
        const params = configParams(displayDescriptor, { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', actions } as unknown as IValues, SAFETY_BUNDLE);
        expect(params.actions).toStrictEqual([MENU, undefined]);
        expect(actions).toStrictEqual([menu, null]);
    });

    it('the designer params of a form equal FormService\'s former builder, its actions item by item, key order included', () => {
        const hid = { toString: () => fixtureHid('Form', 'formDoc') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const entity = { toString: () => ENTITY };
        const menu = { toString: () => MENU };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', description: 'Edit a parcel', headerTitle: '{{values.name}}', entity,
                layouts: FORM_LAYOUTS, actions: [menu, PARENT_MENU], actionLayout: ACTION_LAYOUT, contextSchema: { duplicate: { fieldType: 'boolean' } },
                deleted: true,
            },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel' },
            {
                _hid: fixtureHid('Form', 'formDoc'), bundle: SAFETY_BUNDLE_HID, name: 'parcel', label: 'Parcel', entity: ENTITY, layouts: [], actions: [],
                actionLayout: [], contextSchema: {},
            },
            {
                _hid: hid, bundle: bundleHid, name: 'parcel', label: undefined, description: null, headerTitle: '', entity: null, layouts: null, actions: null,
                actionLayout: null, contextSchema: null,
            },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: '', entity: undefined, actions: [menu, null, undefined], actionLayout: undefined, contextSchema: undefined },
        ];
        for (const values of variants) {
            const expected = legacyFormParams(values as unknown as IForm, SAFETY_BUNDLE);
            const actual = configParams(formDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
        // The action layout is handed on as it is: its menu hids are strings already, like its tokens.
        const actionLayout = ['saveBack', MENU];
        const params = configParams(formDescriptor, { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', actionLayout } as unknown as IValues, SAFETY_BUNDLE);
        expect(params.actionLayout).toBe(actionLayout);
    });

    it('the designer params of a layout equal LayoutService\'s former builder, its region tree as it is, key order included', () => {
        const hid = { toString: () => fixtureHid('Layout', 'layoutDoc') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const variants: Array<Values> = [
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', root: LAYOUT_ROOT, template: true, deleted: true },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel' },
            { _hid: fixtureHid('Layout', 'layoutDoc'), bundle: SAFETY_BUNDLE_HID, name: 'parcel', label: 'Parcel', root: {} },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: undefined, root: null },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: '', root: undefined },
        ];
        for (const values of variants) {
            const expected = legacyLayoutParams(values as unknown as ILayout, SAFETY_BUNDLE);
            const actual = configParams(layoutDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
        const params = configParams(layoutDescriptor, { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', root: LAYOUT_ROOT } as unknown as IValues, SAFETY_BUNDLE);
        expect(params.root).toBe(LAYOUT_ROOT);
    });

    it('the designer params of a workflow equal WorkflowConfigService\'s former builder, its runAs as a string, its graph as it is, key order included', () => {
        const hid = { toString: () => fixtureHid('Workflow', 'workflow') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const nodes = [{ id: 'start', nodeType: 'contentEvent' }];
        const edges = [{ from: 'start', to: 'end' }];
        const full = {
            description: 'Notify on shipment', icon: 'bolt', debug: true, disabled: true, concurrency: { policy: 'drop' }, timeout: 60, runAs: { toString: () => USER }, nodes, edges,
        };
        const variants: Array<Values> = [
            { _hid: hid, bundle: bundleHid, name: 'notify', label: 'Notify', ...full, deleted: true, 'x-operator': 'kept' },
            { _hid: hid, bundle: bundleHid, name: 'notify', label: 'Notify' },
            { _hid: fixtureHid('Workflow', 'workflow'), bundle: SAFETY_BUNDLE_HID, name: 'notify', label: 'Notify', runAs: USER, nodes: [], edges: [] },
            { _hid: hid, bundle: bundleHid, name: 'notify', label: undefined, description: '', icon: null, debug: false, disabled: false, timeout: 0, runAs: null, nodes: null, edges: undefined },
            { _hid: hid, bundle: bundleHid, name: 'notify', label: '', concurrency: {}, runAs: '', nodes, edges: [] },
        ];
        for (const values of variants) {
            const expected = legacyWorkflowParams(values as unknown as IWorkflow, SAFETY_BUNDLE);
            const actual = configParams(workflowDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
        const params = configParams(workflowDescriptor, { _hid: hid, bundle: bundleHid, name: 'notify', label: 'Notify', ...full } as unknown as IValues, SAFETY_BUNDLE);
        expect(params.runAs).toBe(USER);
        expect(params.nodes).toBe(nodes);
        expect(params.edges).toBe(edges);
    });


    // B3c (gap G1/S5): the counts of a timeline. 0 is a valid count, so a create writes every value
    // but a cleared one (null or ""), which it never writes as null; an update deletes the key for a
    // cleared value, so the schema default applies again; a value not sent leaves the key alone.
    // Both sides — the generic operations with the production descriptor, and the legacy functions
    // — are held to it over every shape, on a create, over a stored count and over a document
    // without one, with the change kinds before and after.
    describe('B3c: the counts of a timeline over the whole value matrix', () => {
        const c = CASES[0];
        const NOT_SENT = new Set(['absent', 'undefined']);
        const CLEARED = new Set(['null', '""']);
        /** Shapes the shared change detection takes for a cleared value: unchanged over an absent key, though the writer writes [] and {}. */
        const DETECTOR_CLEARED = new Set(['null', '""', '[]', '{}']);
        const bundle = { [SAFETY_BUNDLE_PATH]: SAFETY_BUNDLE_FILE };

        it.each([...TIMELINE_COUNT_KEYS])('%s', async (key) => {
            const actual: Array<string> = [];
            const expected: Array<string> = [];
            const seeds: Array<[string, TreeFiles]> = [
                ['create', bundle],
                ['update of a stored 7', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, { [key]: 7 })) }],
                ['update without the key', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, {})) }],
            ];
            for (const side of ['legacy', 'generic'] as const) {
                for (const [seedTitle, seed] of seeds) {
                    for (const [shapeTitle, shape] of SHAPES) {
                        const params = withShape(c, { ...IDENTITY, _hid: hidOf(c, c.doc) }, key, shape, false);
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
                        const cellTitle = `${side} ${seedTitle}, ${key}=${shapeTitle}: `;
                        expected.push(cellTitle + outcome);
                        actual.push(cellTitle + await ensureOn(c, side, seed, key, params));
                    }
                }
            }
            expect(actual).toEqual(expected);
        });
    });


    // A menu's prefill is a list, as a designer sends it (MenuSchema): a create writes a non-empty
    // one and leaves anything else out, an update writes a non-empty one and deletes the key for
    // anything else — the [] a designer empties it to above all; a value not sent leaves the key
    // alone. Both sides are held to it over every shape, on a create, over a stored prefill and over
    // a document without one, with the change kinds before and after.
    describe('the prefill of a menu over the whole value matrix', () => {
        const c = CASES.find((candidate) => candidate.pair.descriptor.type === 'menu') as ITypeCase;
        const key = 'prefill';
        const STORED = [{ field: 'status', source: 'open' }];
        const NOT_SENT = new Set(['absent', 'undefined']);
        const LISTS = new Set(['[1]', 'value']);
        /** Shapes the shared change detection takes for a cleared value: unchanged over an absent key. Any other non-list stays an update, for nothing writes it. */
        const DETECTOR_CLEARED = new Set(['null', '""', '[]', '{}']);
        const bundle = { [SAFETY_BUNDLE_PATH]: SAFETY_BUNDLE_FILE };

        it('a non-empty list is written, anything else is not, and deletes a stored one', async () => {
            const actual: Array<string> = [];
            const expected: Array<string> = [];
            const seeds: Array<[string, TreeFiles]> = [
                ['create', bundle],
                ['update of a stored prefill', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, { [key]: STORED })) }],
                ['update without the key', { ...bundle, [ownFile(c)]: yaml.dump(stored(c, {})) }],
            ];
            for (const side of ['legacy', 'generic'] as const) {
                for (const [seedTitle, seed] of seeds) {
                    for (const [shapeTitle, shape] of SHAPES) {
                        const params = withShape(c, { ...IDENTITY, _hid: hidOf(c, c.doc) }, key, shape, true);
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
                        const cellTitle = `${side} ${seedTitle}, ${key}=${shapeTitle}: `;
                        expected.push(cellTitle + outcome);
                        actual.push(cellTitle + await ensureOn(c, side, seed, key, params));
                    }
                }
            }
            expect(actual).toEqual(expected);
        });
    });
});
