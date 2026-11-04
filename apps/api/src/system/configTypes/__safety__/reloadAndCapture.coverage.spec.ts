import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import { fileURLToPath } from 'node:url';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import { CONFIG_TYPES } from 'herp-types';
import type { IMigrationOperation, MigrationAction } from 'herp-types';
import TestSetup from '../../../../test/TestSetup.js';
import { ConfigTree, SAFETY_BUNDLE, SAFETY_BUNDLE_HID, fixtureHid, renderChanges } from '../../../../test/configSafetyNet/configTree.js';
import { expectGolden, expectSameAsGolden } from '../../../../test/configSafetyNet/golden.js';
import { LEGACY_PAIRS } from '../../../../test/configTypes/legacyDescriptors.js';
import { everyRowProbe, rowProbe } from '../../../../test/configTypes/probeDescriptors.js';
import { appInstanceConfigType } from '../../apps/model/appInstance.configType.js';
import { appSettingsConfigType } from '../../apps/settings/appSettings.configType.js';
import { counterConfigType } from '../../counters/counter.configType.js';
import ConfigTypeRegistry from '../ConfigTypeRegistry.js';
import { BUILT_IN_CONFIG_TYPES } from '../builtInConfigTypes.js';
import ConfigurationReloadService from '../../configurations/ConfigurationReloadService.js';
import ConfigurationService from '../../configurations/ConfigurationService.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import { captureBundle } from '../../migrations/captureBundle.js';
import { configEvents, type IConfigEvent } from '../../migrations/configEventSource.js';
import ConfigMigrationAdapter from '../../migrations/ConfigMigrationAdapter.js';
import FieldService from '../../fields/FieldService.js';
import FieldWidgetTypeService from '../../fieldWidgets/FieldWidgetTypeService.js';
import FieldWidgetService from '../../fieldWidgets/FieldWidgetService.js';
import BundleService from '../../bundles/BundleService.js';
import EntityService from '../../entities/EntityService.js';
import MenuService from '../../menu/MenuService.js';
import PersonaService from '../../personas/PersonaService.js';
import ContentService from '../../content/ContentService.js';
import TimelineConfigService from '../../timelines/TimelineConfigService.js';
import WorkflowConfigService from '../../workflows/WorkflowConfigService.js';
import TranslationService from '../../translations/TranslationService.js';
import FormService from '../../forms/FormService.js';
import DisplayService from '../../displays/DisplayService.js';
import DashboardService from '../../dashboards/DashboardService.js';
import AssetTypeService from '../../assetTypes/AssetTypeService.js';
import LayoutService from '../../layout/LayoutService.js';
import ViewService from '../../views/ViewService.js';
import ListService from '../../lists/ListService.js';
import CounterService from '../../counters/CounterService.js';
import type { IValues } from '../../fields/BaseCollection.js';

/**
 * @file Safety net of the config type registry (BC plan, step 0): which config types
 * ConfigurationReloadService rebuilds today and in which order, the order bootstrap.ts initialises
 * them in and the boot steps between them (D8 — read from its source) and that the reload follows
 * it, which ones it leaves out and
 * why (list: S6/G5; app: deliberate; counter:
 * read per call), and which types captureBundle emits, in which order, which it skips (app and the
 * documents filed beside it) and which make it throw (list S6/G5), and that it never
 * ships a document's `_sourcePath` (B0s). A capture of a
 * bundle holding every captured type is locked as a golden, and so is the tree that capture
 * produces when it is applied to an empty configuration folder (the create path of every writer);
 * a menu's prefill list and a persona's description reach the yml that way.
 * With the types registered in ConfigTypeRegistry as their CONFIG_TYPES rows state them — all of
 * them, each alone, and the thirteen descriptors of LEGACY_PAIRS writing through the generic
 * operations — the capture and that tree stay the same, and its config events are the ones pinned
 * here (B2c). With those thirteen registered, a reload rebuilds the same registries in the same
 * order, the twelve with a lifecycle slot of their own through their descriptor's runtime (B2d).
 * With the built-in types registered (every row of CONFIG_TYPES), the reload is today's and the
 * capture its golden, the fields, the widget types, the field widgets, the bundles, the entities, the
 * menus, the personas, the timelines, the workflows, the translations, the forms, the displays, the
 * dashboards, the asset types, the layouts and the views reloaded through their runtimes, the
 * embedded layouts with the layouts.
 * BQ3 closed G6 on purpose: the built-in Counter, which has no legacy row, ships a bundle's counters
 * right after its workflows (a counter made the capture throw before), and a reload still leaves
 * counters alone; without its descriptor a counter fails loud as it did. B8a closed G18 on
 * purpose: the built-in AppInstance (`capture: 'never'`) is skipped like the app registration, so
 * the capture of a bundle that owns an app no longer throws over its instance document; a reload
 * leaves it to AppService as before. The built-in AppSettings is the same kind: loaded with the app
 * records (no boot call, no reload step) and `capture: 'never'`, so a capture skips the admin's
 * settings documents like the instance's, and with the registry emptied both fail loud. The built-in
 * List changes nothing, and has no writer: its slot is never reloaded, and a list still makes the
 * capture throw. The built-in App changes nothing either: its slot is never reloaded, and a capture
 * skips the app registration through its descriptor as it does through the legacy skip list. The
 * built-in Bundle reloads through its runtime at its own place, and the capture's first step still
 * emits it. So does the built-in Entity, and the capture's own steps still emit it, its `fields` map
 * as docks. So does the built-in Field, first of them all, and the capture's own steps still emit its
 * documents and their docks.
 */

const SPEC_DIR = Path.dirname(fileURLToPath(import.meta.url));

type Reloadable = { reload: () => Promise<void> };

/** ConfigurationReloadService's order (= bootstrap's, D8), by the name it logs a failure under. */
const RELOAD_ORDER: Array<[string, string, () => Reloadable]> = [
    ['fields', 'FieldService', () => FieldService.getInstance()],
    ['widget types', 'FieldWidgetTypeService', () => FieldWidgetTypeService.getInstance()],
    ['field widgets', 'FieldWidgetService', () => FieldWidgetService.getInstance()],
    ['bundles', 'BundleService', () => BundleService.getInstance()],
    ['entities', 'EntityService', () => EntityService.getInstance()],
    ['menus', 'MenuService', () => MenuService.getInstance()],
    ['personas', 'PersonaService', () => PersonaService.getInstance()],
    ['content schemas', 'ContentService', () => ContentService.getInstance()],
    ['timelines', 'TimelineConfigService', () => TimelineConfigService.getInstance()],
    ['workflows', 'WorkflowConfigService', () => WorkflowConfigService.getInstance()],
    ['translations', 'TranslationService', () => TranslationService.getInstance()],
    ['forms', 'FormService', () => FormService.getInstance()],
    ['displays', 'DisplayService', () => DisplayService.getInstance()],
    ['dashboards', 'DashboardService', () => DashboardService.getInstance()],
    ['asset types', 'AssetTypeService', () => AssetTypeService.getInstance()],
    ['layouts', 'LayoutService', () => LayoutService.getInstance()],
    ['views', 'ViewService', () => ViewService.getInstance()],
];

/**
 * bootstrap.ts's order of the configuration registries (D8), as `<Service>.<method>` of its
 * `<Service>.getInstance().<method>()` calls. Read from the source: the boot needs a database, so
 * this is the cheapest lock on it. LIFECYCLE_SLOTS states the same order (configTypes/lifecycle.spec
 * holds it against this source, B2d); a type that later boots through the registry's phases has to
 * keep this list unchanged.
 */
const BOOTSTRAP_ORDER: Array<string> = [
    'SystemConfigurationService.init', 'MigrationService.init', 'ConfigurationService.loadConfigurations',
    'ListService.init', 'FieldService.init', 'FieldWidgetTypeService.init', 'FieldWidgetService.init', 'BundleService.init',
    'EntityService.init', 'MenuService.init', 'PersonaService.init', 'ContentService.init', 'TimelineConfigService.init',
    'WorkflowConfigService.init', 'AppService.init', 'TranslationService.init', 'FormService.init', 'DisplayService.init',
    'DashboardService.init', 'AssetTypeService.init', 'LayoutService.init', 'ViewService.init',
];

/**
 * Every `<Service>.getInstance().init()` / `.loadConfigurations()` of bootstrap.ts, in source
 * order: the configuration registries (BOOTSTRAP_ORDER) and the boot steps between them. D8 keeps
 * the phases exactly as they are — a registry phase may not move past one of these steps either
 * (layouts boot after the blob and asset services, the timelines after the cron and notification
 * services, the workflows before the node types), which the registries' relative order alone
 * would not show.
 */
const BOOT_SEQUENCE: Array<string> = [
    'MongoAdapter.init', 'CounterService.init', 'SystemConfigurationService.init', 'MigrationService.init', 'CoreIdentityService.init',
    'ConfigurationService.loadConfigurations', 'ListService.init', 'FieldService.init', 'FieldWidgetTypeService.init',
    'FieldWidgetService.init', 'BundleService.init', 'EntityService.init', 'MenuService.init', 'PersonaService.init',
    'ContentService.init', 'VersionSnapshotService.init', 'VersionService.init', 'CronService.init', 'NotificationService.init',
    'TimelineConfigService.init', 'WorkflowConfigService.init', 'NodeTypeService.init', 'JobStore.init', 'TriggerStateStore.init',
    'WorkflowTriggerService.init', 'WorkflowRetentionService.init', 'WorkflowTaskService.init', 'AppService.init',
    'CoreUpdateService.init', 'TranslationService.init', 'FormService.init', 'DisplayService.init', 'DashboardService.init',
    'AssetTypeService.init', 'BlobService.init', 'AssetService.init', 'LayoutService.init', 'ViewService.init', 'IndexerService.init',
];

/** The init calls of bootstrap.ts, in source order. */
function bootstrapInitCalls(): Array<string> {
    const source = Fs.readFileSync(Path.join(SPEC_DIR, '../../../bootstrap.ts'), 'utf-8');
    return [...source.matchAll(/\b(\w+)\.getInstance\(\)\.(init|loadConfigurations)\(\)/g)]
        .map(([, service, method]) => `${service}.${method}`);
}

// ── capture fixture: one document of every captured type ──────────────

const B = SAFETY_BUNDLE_HID;
const ENTITY = fixtureHid('Entity', 'entity');
const WIDTH = fixtureHid('Field__number', 'widthField');
const NOTE = fixtureHid('Field__string', 'noteField');
const LAYOUT = fixtureHid('Layout', 'layoutDoc');
const VIEW = fixtureHid('View', 'viewDoc');
const MENU = fixtureHid('Menu', 'menuDoc');
const PREFILL = [{ field: 'customer', source: '{{contentId}}' }];

function bundleConfigs(): Array<IValues> {
    return [
        { _hid: B, type: 'bundle', name: SAFETY_BUNDLE, label: 'Safety net', icon: 'shield', color: '#3366ff' },
        { _hid: ENTITY, type: 'entity', bundle: B, name: 'parcel', label: 'Parcel', description: 'A parcel', disableVersion: false, fields: { width: WIDTH, note: NOTE } },
        { _hid: WIDTH, type: 'field', bundle: B, name: 'width', fieldType: 'number', label: 'Width', defaultValue: 0, options: { min: 0 } },
        { _hid: NOTE, type: 'field', bundle: B, name: 'note', fieldType: 'string', label: 'Note', optional: true },
        { _hid: fixtureHid('Workflow', 'workflow'), type: 'workflow', bundle: B, name: 'notify', label: 'Notify', nodes: [{ id: 'start', type: 'contentEvent' }], edges: [] },
        { _hid: fixtureHid('Timeline', 'timeline'), type: 'timeline', bundle: B, name: 'feed', label: 'Feed', target: ENTITY, sources: { versions: true }, pageSize: 20 },
        { _hid: fixtureHid('AssetType', 'assetType'), type: 'assetType', bundle: B, name: 'notes', label: 'Notes', allowed: { extensions: ['pdf'] } },
        { _hid: fixtureHid('FieldWidget', 'fieldWidget'), type: 'fieldWidget', bundle: B, name: 'weight', label: 'Weight', widgetType: 'input', forField: WIDTH },
        { _hid: fixtureHid('Persona', 'persona'), type: 'persona', bundle: B, name: 'shipper', label: 'Shipper', primaryMenu: MENU, description: 'Ships' },
        { _hid: MENU, type: 'menu', bundle: B, name: 'parcels', label: 'Parcels', action: { link: VIEW }, weight: 1, prefill: PREFILL },
        // A delivered soft-deleted document (design critique C1): captured with its flag.
        { _hid: fixtureHid('Menu', 'menuSibling'), type: 'menu', bundle: B, name: 'retired', label: 'Retired', action: {}, deleted: true },
        { _hid: fixtureHid('Dashboard', 'dashboard'), type: 'dashboard', bundle: B, name: 'overview', label: 'Overview', layouts: [LAYOUT] },
        { _hid: fixtureHid('Display', 'displayDoc'), type: 'display', bundle: B, name: 'parcelDisplay', label: 'Parcel', entity: ENTITY, layouts: [LAYOUT] },
        { _hid: fixtureHid('Form', 'formDoc'), type: 'form', bundle: B, name: 'parcelForm', label: 'Parcel', entity: ENTITY, layouts: [LAYOUT] },
        { _hid: VIEW, type: 'view', bundle: B, name: 'parcels', label: 'Parcels', entity: ENTITY, viewType: { table: {} }, defaultLimit: 25 },
        { _hid: fixtureHid('LayoutEmbedded', 'layoutEmbedded'), type: 'layoutEmbedded', bundle: B, name: 'actions', label: 'Actions', embeddedType: { app: { app: fixtureHid('App', 'app'), endpoint: 'ui/actions' } } },
        { _hid: LAYOUT, type: 'layout', bundle: B, name: 'parcelLayout', label: 'Parcel layout', root: { direction: 'row', elements: [] }, template: true },
        { _hid: fixtureHid('FieldWidgetType', 'fieldWidgetType'), type: 'fieldWidgetType', bundle: B, name: 'priceInput', label: 'Price', widgetType: 'input', forFieldsOf: 'Field__document' },
        { _hid: fixtureHid('Translation', 'translationDe'), type: 'translation', bundle: B, language: 'de', strings: { Parcel: 'Paket' } },
    ];
}

/** The order captureBundle emits: bundle, entities, fields, docks, then the document types by position. */
const CAPTURED_ACTIONS: Array<MigrationAction> = [
    'ensureBundle', 'ensureEntity', 'ensureField', 'ensureField', 'ensureFieldInEntity', 'ensureFieldInEntity',
    'ensureFieldWidgetType', 'ensureLayout', 'ensureLayoutEmbedded', 'ensureView', 'ensureForm', 'ensureDisplay', 'ensureDashboard',
    'ensureMenu', 'ensureMenu', 'ensurePersona', 'ensureFieldWidget', 'ensureAssetType', 'ensureTimeline', 'ensureWorkflow', 'ensureTranslation',
];

/** The update a captured document of `type` announces: `[type, bundle, name, hid?]`. */
const updateOf = (type: string, name: string, hid?: string): IConfigEvent => ({
    source: hid ? [type, SAFETY_BUNDLE, name, hid] : [type, SAFETY_BUNDLE, name], action: 'update', hid,
});

/**
 * The config events of the capture's operations, in their order: the bundle by its own name, a
 * dock as the entity whose field list it changes, a translation by its language.
 */
const CAPTURED_EVENTS: Array<IConfigEvent> = [
    { source: ['bundle', SAFETY_BUNDLE, B], action: 'update', hid: B },
    updateOf('entity', 'parcel', ENTITY),
    updateOf('field', 'width', WIDTH),
    updateOf('field', 'note', NOTE),
    updateOf('entity', 'parcel'),
    updateOf('entity', 'parcel'),
    updateOf('fieldWidgetType', 'priceInput', fixtureHid('FieldWidgetType', 'fieldWidgetType')),
    updateOf('layout', 'parcelLayout', LAYOUT),
    updateOf('layoutEmbedded', 'actions', fixtureHid('LayoutEmbedded', 'layoutEmbedded')),
    updateOf('view', 'parcels', VIEW),
    updateOf('form', 'parcelForm', fixtureHid('Form', 'formDoc')),
    updateOf('display', 'parcelDisplay', fixtureHid('Display', 'displayDoc')),
    updateOf('dashboard', 'overview', fixtureHid('Dashboard', 'dashboard')),
    updateOf('menu', 'parcels', MENU),
    updateOf('menu', 'retired', fixtureHid('Menu', 'menuSibling')),
    updateOf('persona', 'shipper', fixtureHid('Persona', 'persona')),
    updateOf('fieldWidget', 'weight', fixtureHid('FieldWidget', 'fieldWidget')),
    updateOf('assetType', 'notes', fixtureHid('AssetType', 'assetType')),
    updateOf('timeline', 'feed', fixtureHid('Timeline', 'timeline')),
    updateOf('workflow', 'notify', fixtureHid('Workflow', 'workflow')),
    updateOf('translation', 'de', fixtureHid('Translation', 'translationDe')),
];


/** The fixture bundle's capture applied operation by operation to an empty configuration folder, rendered. */
async function renderCaptureReplay(): Promise<string> {
    const operations: Array<IMigrationOperation> = captureBundle(bundleConfigs(), SAFETY_BUNDLE, B);
    const tree = await ConfigTree.create({}, false);
    try {
        const before = await tree.snapshot();
        const results: Array<string> = [];
        for (const { action, params } of operations) {
            results.push(`${action} ${String(params.name ?? params.language ?? params.key)}: ${await tree.apply(action, params)}`);
        }
        const after = await tree.snapshot();
        return [
            '# Golden: captureBundle of the fixture bundle, applied operation by operation to an empty',
            '# configuration folder through MigrationExecutor → ConfigMigrationAdapter (the create path of',
            '# every writer). Results first, then every file written, verbatim between ~~~ fences.',
            '',
            ...results,
            '',
            renderChanges(before, after, (text) => tree.mask(text)),
        ].join('\n');
    } finally {
        await tree.dispose();
    }
}


describe('reload and capture coverage per config type (BC registry step 0)', () => {

    const test = new TestSetup();
    const counterHid = fixtureHid('Counter', 'counter');
    const spies: Array<{ mockRestore: () => void }> = [];
    let restoreLog: () => void = () => undefined;

    beforeAll(async () => {
        test.addConfiguration({ _hid: counterHid, type: 'counter', bundle: B, name: 'parcelNumber', label: 'Parcel number', period: 'year' });
        await test.beforeAll();
        const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        restoreLog = () => spy.mockRestore();
    });

    afterAll(async () => {
        restoreLog();
        await test.afterAll();
    });

    afterEach(async () => {
        for (const spy of spies.splice(0)) {
            spy.mockRestore();
        }
        await test.afterEach();
    });


    /** Spies every registry's reload into `calls`; `failing` names one that throws. */
    function spyReloads(calls: Array<string>, failing?: string): void {
        spies.push(jest.spyOn(ConfigurationService.getInstance(), 'loadConfigurations').mockImplementation(async () => {
            calls.push('loadConfigurations');
        }));
        for (const [name, , service] of RELOAD_ORDER) {
            spies.push(jest.spyOn(service(), 'reload').mockImplementation(async () => {
                calls.push(name);
                if (name === failing) {
                    throw new Error(`${name} broke`);
                }
            }));
        }
        spies.push(jest.spyOn(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async (type) => {
            calls.push(`ConfigurationDAO.getAll(${String(type)})`);
            return [];
        }));
        spies.push(jest.spyOn(ListService.getInstance(), 'reload').mockImplementation(async () => {
            calls.push('lists');
        }));
        spies.push(jest.spyOn(SystemConfigurationService.getInstance(), 'init').mockImplementation(async () => {
            calls.push('system configurations');
        }));
    }

    const expectedReloads = (): Array<string> => [
        'loadConfigurations',
        ...RELOAD_ORDER.map(([name]) => name),
    ];


    // ── reload ────────────────────────────────────────────────────────

    // Not reloaded, on purpose or not: lists (S6/G5 — a hand-edited list needs a restart), the
    // app registry (AppService keeps itself current and holds runtime state, see the class comment
    // of ConfigurationReloadService), the code-seeded system configurations (a second init would
    // double them), and counters (CounterService reads their definitions on every call, below).
    it('reloads the snapshot, then every registry in bootstrap order — lists and system configurations never', async () => {
        const calls: Array<string> = [];
        spyReloads(calls);

        await ConfigurationReloadService.getInstance().reload();

        expect(calls).toEqual(expectedReloads());
    });


    it('bootstrap.ts initialises the configuration registries in the D8 order, between the same boot steps', () => {
        const registries = new Set(BOOTSTRAP_ORDER);
        expect(BOOT_SEQUENCE.filter((call) => registries.has(call))).toEqual(BOOTSTRAP_ORDER);
        expect(bootstrapInitCalls()).toEqual(BOOT_SEQUENCE);
    });


    // Lists, the app registry and the system configurations are left out of a reload (see above).
    it('the reload order is the bootstrap order of the registries it reloads', () => {
        const reloaded = new Set(RELOAD_ORDER.map(([, service]) => `${service}.init`));
        expect(RELOAD_ORDER.map(([, service]) => `${service}.init`)).toEqual(BOOTSTRAP_ORDER.filter((call) => reloaded.has(call)));
    });


    it('a registry that fails to reload does not stop the ones after it', async () => {
        const calls: Array<string> = [];
        spyReloads(calls, 'bundles');

        await ConfigurationReloadService.getInstance().reload();

        expect(calls).toEqual(expectedReloads());
    });


    it('counter definitions need no reload: CounterService reads them from the snapshot on every call', async () => {
        const read = test.mocks.ConfigurationService.getConfigurationsByType;
        const counters = CounterService.getInstance();
        expect((await counters.getDefinition('parcelNumber'))?.period).toBe('year');

        const stored = test.configurations.find((configuration) => configuration._hid === counterHid);
        if (!stored) {
            throw new Error('the counter fixture is missing');
        }
        stored.period = 'month';

        expect((await counters.getDefinition('parcelNumber'))?.period).toBe('month');
        expect(read.mock.calls.filter(([type]) => type === 'counter')).toHaveLength(2);
    });


    it('a list rebuild gives every list a new hid (G5 — seeds carry none, lists are addressed by name)', async () => {
        const lists = ListService.getInstance();
        const before = lists.getLists().map((list) => [list.name, String(list._hid)]);

        await lists.reload();

        const after = new Map(lists.getLists().map((list) => [list.name, String(list._hid)]));
        expect(before.length).toBeGreaterThan(0);
        for (const [name, hid] of before) {
            expect([name, after.get(name) === hid]).toEqual([name, false]);
        }
    });


    // B2d: the reload plan comes from LIFECYCLE_SLOTS, and a registered type's slot reloads through
    // its descriptor's runtime. The thirteen descriptors of LEGACY_PAIRS reload their own service, so the
    // reload must stay what it is — twelve of them through the runtime, layoutEmbedded with the layouts.
    it('the thirteen descriptors of LEGACY_PAIRS registered: the same reloads in the same order, through their runtimes (B2d)', async () => {
        const registry = ConfigTypeRegistry.getInstance();
        registry.resetForTests(LEGACY_PAIRS.map((pair) => pair.descriptor));
        const runtimeOf = jest.spyOn(registry, 'runtimeOf');
        spies.push(runtimeOf);
        try {
            const calls: Array<string> = [];
            spyReloads(calls);

            await ConfigurationReloadService.getInstance().reload();

            expect(calls).toEqual(expectedReloads());
            expect(runtimeOf.mock.calls.map(([type]) => type).sort())
                .toEqual(['assetType', 'dashboard', 'display', 'fieldWidget', 'fieldWidgetType', 'form', 'layout', 'menu', 'persona', 'timeline', 'view', 'workflow']);
        } finally {
            registry.resetForTests();
        }
    });


    // B3a: Timeline is a built-in type. The reload is today's and the capture its golden: the
    // timelines reload through the runtime of its descriptor at their own place, and the capture
    // ships them at their position. The built-in Counter (BQ3) changes neither: its slot is never
    // reloaded, and the fixture holds no counter.
    // Nor do AppInstance and AppSettings: the app records load them, and the fixture holds neither.
    // Nor does List: its slot is never reloaded, and the fixture holds no list.
    // Nor does App: its slot is never reloaded, and the fixture holds no app.
    // The built-in View, Menu, Dashboard, Persona, FieldWidget, Display, Form, Layout, AssetType, FieldWidgetType, Workflow and Translation reload through their runtimes at their own places too, and are shipped at their positions.
    // The built-in LayoutEmbedded has no slot of its own: the layouts' slot reloads it, and it is shipped at its position.
    // The built-in Bundle reloads through its runtime at its own place too, and the capture's first step still emits it.
    // The built-in Entity reloads through its runtime at its own place too, and the capture's own steps still emit it.
    // The built-in Field reloads through its runtime at its own place, the first one, and the capture's own steps still emit it.
    it('the built-in types: the same reloads in the same order, the fields, the widget types, the field widgets, the bundles, the entities, the menus, the personas, the timelines, the workflows, the translations, the forms, the displays, the dashboards, the asset types, the layouts and the views through their runtimes, and the same capture (B3a, BQ3, B8a)', async () => {
        const registry = ConfigTypeRegistry.getInstance();
        expect(registry.list().map((descriptor) => descriptor.type)).toEqual([
            'timeline', 'counter', 'appInstance', 'appSettings', 'view', 'menu', 'layoutEmbedded', 'dashboard', 'persona', 'fieldWidget', 'display', 'form', 'layout', 'assetType', 'fieldWidgetType', 'workflow', 'translation', 'list', 'app', 'bundle', 'entity', 'field',
        ]);
        const runtimeOf = jest.spyOn(registry, 'runtimeOf');
        spies.push(runtimeOf);
        const calls: Array<string> = [];
        spyReloads(calls);
        await ConfigurationReloadService.getInstance().reload();

        expect(calls).toEqual(expectedReloads());
        expect(runtimeOf.mock.calls.map(([type]) => type)).toEqual(['field', 'fieldWidgetType', 'fieldWidget', 'bundle', 'entity', 'menu', 'persona', 'timeline', 'workflow', 'translation', 'form', 'display', 'dashboard', 'assetType', 'layout', 'view']);
        expectSameAsGolden(import.meta.url, 'capture.golden.json', JSON.stringify(captureBundle(bundleConfigs(), SAFETY_BUNDLE, B), null, 2));
    });


    // ── capture ───────────────────────────────────────────────────────

    it('captures every config type with a migration writer, in dependency order', () => {
        const operations = captureBundle(bundleConfigs(), SAFETY_BUNDLE, B);
        expect(operations.map((operation) => operation.action)).toEqual(CAPTURED_ACTIONS);
    });


    it('the capture of a bundle holding every captured type is unchanged (golden)', () => {
        const operations = captureBundle(bundleConfigs(), SAFETY_BUNDLE, B);
        expectGolden(import.meta.url, 'capture.golden.json', JSON.stringify(operations, null, 2));
    });


    it('applying that capture to an empty configuration folder writes the same tree (golden)', async () => {
        expectGolden(import.meta.url, 'capture-replay.golden.txt', await renderCaptureReplay());
    });


    it('a menu\'s prefill list travels with the capture and reaches the yml when the capture is applied', async () => {
        const operation = captureBundle(bundleConfigs(), SAFETY_BUNDLE, B).find(({ params }) => params._hid === MENU) as IMigrationOperation;
        expect(operation.params.prefill).toEqual(PREFILL);

        const tree = await ConfigTree.create({}, false);
        try {
            expect(await tree.apply(operation.action, operation.params)).toBe('ok');
            expect(yaml.load(await tree.read(`${SAFETY_BUNDLE}/menus/parcels.menu.yml`) as string)).toMatchObject({ prefill: PREFILL });
            expect(await tree.classify(operation.action, operation.params)).toBe('unchanged');
        } finally {
            await tree.dispose();
        }
    });


    it('a persona\'s description travels with the capture and reaches the yml when the capture is applied', async () => {
        const operation = captureBundle(bundleConfigs(), SAFETY_BUNDLE, B).find(({ params }) => params._hid === fixtureHid('Persona', 'persona')) as IMigrationOperation;
        expect(operation.params.description).toBe('Ships');

        const tree = await ConfigTree.create({}, false);
        try {
            expect(await tree.apply(operation.action, operation.params)).toBe('ok');
            expect(yaml.load(await tree.read(`${SAFETY_BUNDLE}/personas/shipper.persona.yml`) as string)).toMatchObject({ description: 'Ships' });
            expect(await tree.classify(operation.action, operation.params)).toBe('unchanged');
        } finally {
            await tree.dispose();
        }
    });


    // B0s: field writers of an older core copied the executor's `_sourcePath` into the field yml
    // (his had three). A capture must not ship it on — of any type, since toParams is generic.
    it('never emits a _sourcePath a document carries (B0s)', () => {
        const polluted = bundleConfigs().map((config) => ({ ...config, _sourcePath: '/elsewhere/migrations/0061__update-field-productcode.migration.yml' }));
        const operations = captureBundle(polluted, SAFETY_BUNDLE, B);
        expect(operations.filter((operation) => '_sourcePath' in operation.params)).toEqual([]);
        expect(operations).toEqual(captureBundle(bundleConfigs(), SAFETY_BUNDLE, B));
    });


    // G18 closed by B8a: at HEAD the capture of any bundle that owns an app threw over its instance
    // document. The built-in AppInstance says `capture: 'never'`, so it is skipped like the record —
    // an instance from before B8a (no hid) as one since (derived hid, app). The built-in AppSettings
    // says so too, for a settings document with and without its derived hid.
    it('skips the app registration, its instance document and its settings document', () => {
        const app = { _hid: fixtureHid('App', 'app'), type: 'app', bundle: B, name: 'safety.app', label: 'Safety app' };
        const instances = [
            { type: 'appInstance', bundle: B, name: 'safety.app', host: 'localhost' },
            { _hid: fixtureHid('AppInstance', 'appInstance'), type: 'appInstance', bundle: B, name: 'safety.app', app: app._hid, host: 'localhost' },
        ];
        const settings = [
            { type: 'appSettings', bundle: B, name: 'safety.app', app: app._hid, values: {} },
            { _hid: fixtureHid('AppSettings', 'appSettings'), type: 'appSettings', bundle: B, name: 'safety.app', app: app._hid, values: { url: 'x' } },
        ];

        expect(captureBundle([...bundleConfigs(), app, ...instances, ...settings], SAFETY_BUNDLE, B).map((operation) => operation.action)).toEqual(CAPTURED_ACTIONS);

        // With the registry emptied both fail loud: only `app` is on the legacy skip list.
        ConfigTypeRegistry.getInstance().resetForTests([]);
        try {
            expect(captureBundle([...bundleConfigs(), app], SAFETY_BUNDLE, B).map((operation) => operation.action)).toEqual(CAPTURED_ACTIONS);
            for (const document of [...instances, ...settings]) {
                expect(() => captureBundle([...bundleConfigs(), document], SAFETY_BUNDLE, B))
                    .toThrow(`captureBundle: config type "${document.type}" (${String(document._hid)}) has no emit mapping`);
            }
        } finally {
            ConfigTypeRegistry.getInstance().resetForTests();
        }
    });


    it.each([
        { type: 'list', hid: fixtureHid('List', 'list'), gap: 'S6/G5' },
        // The runtime catalog carries no bundle, so the capture's callers never hand it over.
        { type: 'untranslated', hid: fixtureHid('Translation', 'translationEn'), gap: 'runtime catalog, never filed under a bundle' },
        { type: 'gizmo', hid: 'Gizmo.6ae0c0581091ca8648c09940', gap: 'an unknown type fails loud' },
    ])('a $type document makes the capture throw ($gap)', ({ type, hid }) => {
        const document = { _hid: hid, type, bundle: B, name: 'probe', label: 'Probe' };
        expect(() => captureBundle([...bundleConfigs(), document], SAFETY_BUNDLE, B))
            .toThrow(`captureBundle: config type "${type}" (${hid}) has no emit mapping`);
    });


    // BQ3 (Q3 a, G6 closed on purpose): ordermanagement and graphics hold counters, whose capture
    // threw. Counter is a built-in type with no legacy row: the registry alone ships a counter, right
    // after the workflows, and the create path files it as the counter ymls are filed.
    it('a counter document is captured right after the workflows and written to <bundle>/counters/ (BQ3)', async () => {
        const counter = { _hid: counterHid, type: 'counter', bundle: B, name: 'parcelNumber', label: 'Parcel number', period: 'year', start: 1000, kind: 'serial' };
        const operations = captureBundle([...bundleConfigs(), counter], SAFETY_BUNDLE, B);
        const translation = CAPTURED_ACTIONS.indexOf('ensureTranslation');
        expect(operations.map((operation) => operation.action)).toEqual([
            ...CAPTURED_ACTIONS.slice(0, translation), 'ensureCounter', ...CAPTURED_ACTIONS.slice(translation),
        ]);
        const ensureCounter = operations[translation];
        expect(ensureCounter.params).toStrictEqual({
            _hid: counterHid, name: 'parcelNumber', label: 'Parcel number', period: 'year', start: 1000, kind: 'serial', bundle: SAFETY_BUNDLE, bundleHid: B,
        });
        expect(operations.filter((operation) => operation !== ensureCounter)).toEqual(captureBundle(bundleConfigs(), SAFETY_BUNDLE, B));

        const tree = await ConfigTree.create();
        try {
            expect(await tree.apply(ensureCounter.action, ensureCounter.params)).toBe('ok');
            expect(await tree.read(`${SAFETY_BUNDLE}/counters/parcelNumber.counter.yml`)).toBe([
                `_hid: ${counterHid}`, 'type: counter', `bundle: ${B}`, 'name: parcelNumber', 'label: Parcel number',
                'period: year', 'start: 1000', 'kind: serial', '',
            ].join('\n'));
            expect(await tree.classify(ensureCounter.action, ensureCounter.params)).toBe('unchanged');
        } finally {
            await tree.dispose();
        }

        // Without its descriptor a counter fails loud, as it did before BQ3.
        ConfigTypeRegistry.getInstance().resetForTests(BUILT_IN_CONFIG_TYPES.filter((descriptor) => descriptor !== counterConfigType));
        try {
            expect(() => captureBundle([...bundleConfigs(), counter], SAFETY_BUNDLE, B))
                .toThrow(`captureBundle: config type "counter" (${counterHid}) has no emit mapping`);
        } finally {
            ConfigTypeRegistry.getInstance().resetForTests();
        }
    });


    // B2c: captureBundle asks ConfigTypeRegistry first — a registered type is emitted at its
    // descriptor's capture order (the number its CONFIG_TYPES row states) in place of its legacy row,
    // and the config events name its documents by its descriptor's identity. Registered as their
    // rows say, the types must leave the capture and the tree it writes as they are, and announce the
    // events pinned above.
    describe('registered in ConfigTypeRegistry, the capture is unchanged (B2c)', () => {
        const registry = ConfigTypeRegistry.getInstance();
        const MIGRATION_TYPES = CONFIG_TYPES.flatMap((row) => (row.migration ? [row.type] : []));
        // Counter (BQ3) is captured through the registry alone: it has no legacy row to pin.
        const POSITIONS = CONFIG_TYPES.flatMap((row) => (typeof row.capture === 'object' && row.type !== 'counter' ? [{ type: row.type, order: row.capture.order }] : []));
        const ensureOf = (type: string): string => `ensure${_.upperFirst(type)}`;

        afterEach(() => {
            registry.resetForTests();
        });

        /** The capture of the fixture bundle, and the config events its operations announce. */
        function captureWithEvents(): { operations: Array<IMigrationOperation>; events: Array<IConfigEvent> } {
            const operations = captureBundle(bundleConfigs(), SAFETY_BUNDLE, B);
            return { operations, events: operations.flatMap((operation) => configEvents(operation)) };
        }


        it('every migration type registered: the same operations (golden) and the config events pinned', () => {
            registry.resetForTests(everyRowProbe());
            expect(registry.list().map((descriptor) => descriptor.type)).toEqual(MIGRATION_TYPES);

            const registered = captureWithEvents();
            expect(registered.operations.map((operation) => operation.action)).toEqual(CAPTURED_ACTIONS);
            expectSameAsGolden(import.meta.url, 'capture.golden.json', JSON.stringify(registered.operations, null, 2));
            expect(registered.events).toEqual(CAPTURED_EVENTS);

            // The built-in types announce the same.
            registry.resetForTests();
            expect(captureWithEvents().events).toEqual(CAPTURED_EVENTS);
        });


        // One type registered among the legacy rows: its position must interleave with theirs.
        it.each(MIGRATION_TYPES)('%s registered alone: the same operations (golden)', (type) => {
            registry.resetForTests([rowProbe(type)]);
            expectSameAsGolden(import.meta.url, 'capture.golden.json', JSON.stringify(captureBundle(bundleConfigs(), SAFETY_BUNDLE, B), null, 2));
        });


        // The legacy rows sit at the positions the CONFIG_TYPES rows state, so a registered type lands
        // where its row did: a counter probe one before a type's position is emitted right before
        // it, one at its position right after it (on an equal position the legacy row comes first).
        it.each(POSITIONS)('the legacy row of $type sits at its CONFIG_TYPES position $order', ({ type, order }) => {
            const counter = { _hid: counterHid, type: 'counter', bundle: B, name: 'parcelNumber', label: 'Parcel number' };
            const ensure = ensureOf(type);
            const actionsWithCounterAt = (position: number): Array<string> => {
                registry.resetForTests([rowProbe('counter', 'name', { migration: true, capture: { order: position } })]);
                return captureBundle([...bundleConfigs(), counter], SAFETY_BUNDLE, B).map((operation): string => operation.action);
            };

            const before = actionsWithCounterAt(order - 1);
            expect(before[before.indexOf('ensureCounter') + 1]).toBe(ensure);
            const after = actionsWithCounterAt(order);
            expect(after[after.indexOf('ensureCounter') - 1]).toBe(ensure);
        });


        it('every migration type registered: the app registration and the documents filed beside it are skipped as before', () => {
            const app = { _hid: fixtureHid('App', 'app'), type: 'app', bundle: B, name: 'safety.app', label: 'Safety app' };
            const beside = [
                { type: 'appInstance', bundle: B, name: 'safety.app', host: 'localhost' },
                { type: 'appSettings', bundle: B, name: 'safety.app', app: app._hid, values: {} },
            ];
            const outcome = (documents: Array<IValues>): string => {
                try {
                    return JSON.stringify(captureBundle([...bundleConfigs(), ...documents], SAFETY_BUNDLE, B));
                } catch (error) {
                    return `error: ${error instanceof Error ? error.message : String(error)}`;
                }
            };
            const cases = [[app], ...beside.map((document) => [document])];
            const unregistered = cases.map(outcome);

            // The built-in AppInstance and AppSettings stay registered beside them: they are what skips their documents.
            registry.resetForTests([...everyRowProbe(), appInstanceConfigType, appSettingsConfigType]);
            expect(cases.map(outcome)).toEqual(unregistered);
        });


        // The thirteen descriptors of LEGACY_PAIRS write through the generic operations (B2a); captured and
        // applied with them registered, the fixture bundle must leave the very tree it leaves today.
        it('the thirteen descriptors of LEGACY_PAIRS registered: the capture applied to an empty folder writes the same tree (golden)', async () => {
            registry.resetForTests(LEGACY_PAIRS.map((pair) => pair.descriptor));
            const run = jest.spyOn(ConfigMigrationAdapter.prototype, 'run');
            try {
                expectSameAsGolden(import.meta.url, 'capture-replay.golden.txt', await renderCaptureReplay());
                const ensures = LEGACY_PAIRS.map((pair) => ensureOf(pair.descriptor.type));
                expect([...new Set(run.mock.calls.map(([action]) => action))].sort()).toEqual(ensures.sort());
            } finally {
                run.mockRestore();
            }
        });
    });
});
