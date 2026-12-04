import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import { fileURLToPath } from 'node:url';
import * as yaml from 'js-yaml';
import { CONFIG_TYPES } from 'herp-types';
import type { IMigrationOperation, MigrationAction } from 'herp-types';
import TestSetup from '../../../../test/TestSetup.js';
import { ConfigTree, FIXTURE_BUNDLE, FIXTURE_BUNDLE_HID, fixtureHid, renderChanges } from '../../../../test/configTree/configTree.js';
import { expectGolden, expectSameAsGolden } from '../../../../test/configTree/golden.js';
import { everyRowProbe, rowProbe } from '../../../../test/configTypes/probeDescriptors.js';
import { appConfigType } from '../../apps/model/app.configType.js';
import { appInstanceConfigType } from '../../apps/model/appInstance.configType.js';
import { appSettingsConfigType } from '../../apps/settings/appSettings.configType.js';
import { counterConfigType } from '../../counters/counter.configType.js';
import ConfigTypeRegistry from '../ConfigTypeRegistry.js';
import { BUILT_IN_CONFIG_TYPES } from '../builtInConfigTypes.js';
import ConfigurationReloadService from '../../configurations/ConfigurationReloadService.js';
import ConfigurationService from '../../configurations/ConfigurationService.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import { bundleToEnsureOperations } from '../../migrations/bundleToEnsureOperations.js';
import { configEvents, type IConfigEvent } from '../../migrations/configEvents.js';
import FieldService from '../../fields/FieldService.js';
import FieldWidgetTypeService from '../../fieldWidgets/FieldWidgetTypeService.js';
import FieldWidgetService from '../../fieldWidgets/FieldWidgetService.js';
import BundleService from '../../bundles/BundleService.js';
import FeatureService from '../../features/FeatureService.js';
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
 * @file Characterization test of the config type registry. It pins which config types
 * ConfigurationReloadService rebuilds and in which order. It pins the order bootstrap.ts starts them
 * in, read from its source, with the boot steps between them, and that the reload follows this
 * order. Three kinds are never reloaded. Lists are not, because a rebuild gives every list a new
 * hid. The app registry is not, on purpose. Counters are not, because CounterService reads them on
 * every call. It also pins which types bundleToEnsureOperations emits and in which order, which it skips (an
 * app and the documents filed beside it) and which make it throw (a list). A capture never ships a
 * document's `_sourcePath`.
 * The capture of a bundle that holds every captured type is locked as a golden. So is the tree this
 * capture writes into an empty configuration folder, which covers the create path of every writer.
 * A menu's prefill list and a persona's description reach the yml this way.
 * When the migration types are restated as their CONFIG_TYPES rows describe them, all of them and
 * each in place of its built-in, the capture stays the same and its config events are the ones
 * pinned here.
 * With the built-in types registered (every row of CONFIG_TYPES), the reload order and the capture
 * golden stay the same. The fields, the widget types, the field widgets, the bundles, the entities,
 * the menus, the personas, the timelines, the workflows, the translations, the forms, the displays,
 * the dashboards, the asset types, the layouts and the views reload through their runtimes. The
 * embedded layouts reload with the layouts.
 * The built-in Counter ships a bundle's counters right after its workflows, and a reload leaves
 * counters alone. Without its descriptor a counter fails loud. The built-in AppInstance says
 * `capture: 'never'`, so a capture skips it like the app registration. So the capture of a bundle
 * that owns an app does not throw over its instance document. A reload leaves it to AppService. The
 * built-in AppSettings is the same kind. It is loaded with the app records (no boot call, no reload
 * step) and says `capture: 'never'`, so a capture skips the admin's settings documents like the
 * instance's. Without their descriptors both fail loud. The built-in List changes nothing and has
 * no writer. Its slot is never reloaded, and a list still makes the capture throw. The built-in App
 * changes nothing either. Its slot is never reloaded, and a capture skips the app registration
 * through its descriptor alone, which fails loud without it. The built-in Bundle reloads through its
 * runtime at its own place, and the capture's first step still emits it. So does the built-in
 * Entity, and the capture's own steps still emit it, its `fields` map as docks. So does the built-in
 * Field, first of them all, and the capture's own steps still emit its documents and their docks.
 * The built-in Feature reloads through its runtime right after the bundles, and a capture ships a
 * bundle's features right after the bundle, ahead of its entities and fields. The bundle and the
 * feature of the fixture each hold a `requires` list. The capture ships it and the replay writes it
 * into their yml. The entity, one field and one document of the fixture belong to the feature. The
 * capture ships their `feature` key, and the replay files them below the folder of the feature.
 */

const SPEC_DIR = Path.dirname(fileURLToPath(import.meta.url));

type Reloadable = { reload: () => Promise<void> };

/** ConfigurationReloadService's order (= bootstrap's), by the name it logs a failure under. */
const RELOAD_ORDER: Array<[string, string, () => Reloadable]> = [
    ['fields', 'FieldService', () => FieldService.getInstance()],
    ['widget types', 'FieldWidgetTypeService', () => FieldWidgetTypeService.getInstance()],
    ['field widgets', 'FieldWidgetService', () => FieldWidgetService.getInstance()],
    ['bundles', 'BundleService', () => BundleService.getInstance()],
    ['features', 'FeatureService', () => FeatureService.getInstance()],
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
 * bootstrap.ts's order of the configuration registries, as `<Service>.<method>` of its
 * `<Service>.getInstance().<method>()` calls. Read from the source: the boot needs a database, so
 * this is the cheapest lock on it. LIFECYCLE_SLOTS states the same order (configTypes/lifecycle.spec
 * holds it against this source); a type that later boots through the registry's phases has to
 * keep this list unchanged.
 */
const BOOTSTRAP_ORDER: Array<string> = [
    'SystemConfigurationService.init', 'MigrationService.init', 'ConfigurationService.loadConfigurations',
    'ListService.init', 'FieldService.init', 'FieldWidgetTypeService.init', 'FieldWidgetService.init', 'BundleService.init',
    'FeatureService.init', 'EntityService.init', 'MenuService.init', 'PersonaService.init', 'ContentService.init', 'TimelineConfigService.init',
    'WorkflowConfigService.init', 'AppService.init', 'TranslationService.init', 'FormService.init', 'DisplayService.init',
    'DashboardService.init', 'AssetTypeService.init', 'LayoutService.init', 'ViewService.init',
];

/**
 * Every `<Service>.getInstance().init()` / `.loadConfigurations()` of bootstrap.ts, in source
 * order: the configuration registries (BOOTSTRAP_ORDER) and the boot steps between them. The
 * phases stay exactly where they are. A registry phase may not move past one of these steps either
 * (layouts boot after the blob and asset services, the timelines after the cron and notification
 * services, the workflows before the node types). The registries' relative order alone would not
 * show this.
 */
const BOOT_SEQUENCE: Array<string> = [
    'MongoAdapter.init', 'CounterService.init', 'SecretService.init', 'SystemConfigurationService.init', 'MigrationService.init', 'CoreIdentityService.init',
    'ConfigurationService.loadConfigurations', 'ListService.init', 'FieldService.init', 'FieldWidgetTypeService.init',
    'FieldWidgetService.init', 'BundleService.init', 'FeatureService.init', 'EntityService.init', 'MenuService.init', 'PersonaService.init',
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

const B = FIXTURE_BUNDLE_HID;
const ENTITY = fixtureHid('Entity', 'entity');
const WIDTH = fixtureHid('Field__number', 'widthField');
const NOTE = fixtureHid('Field__string', 'noteField');
const LAYOUT = fixtureHid('Layout', 'layoutDoc');
const VIEW = fixtureHid('View', 'viewDoc');
const MENU = fixtureHid('Menu', 'menuDoc');
const PREFILL = [{ field: 'customer', source: '{{contentId}}' }];
const FEATURE = fixtureHid('Feature', 'feature');
const SECOND_BUNDLE = fixtureHid('Bundle', 'secondBundle');

function bundleConfigs(): Array<IValues> {
    return [
        // The core of the bundle needs another bundle: the capture ships the list with the bundle.
        { _hid: B, type: 'bundle', name: FIXTURE_BUNDLE, label: 'Safety net', icon: 'shield', color: '#3366ff', requires: [{ bundle: SECOND_BUNDLE, label: 'Parcels' }] },
        // The entity, the note field and the timeline belong to the feature of the bundle.
        { _hid: ENTITY, type: 'entity', bundle: B, feature: FEATURE, name: 'parcel', label: 'Parcel', description: 'A parcel', disableVersion: false, fields: { width: WIDTH, note: NOTE } },
        { _hid: WIDTH, type: 'field', bundle: B, name: 'width', fieldType: 'number', label: 'Width', defaultValue: 0, options: { min: 0 } },
        { _hid: NOTE, type: 'field', bundle: B, feature: FEATURE, name: 'note', fieldType: 'string', label: 'Note', optional: true },
        { _hid: fixtureHid('Workflow', 'workflow'), type: 'workflow', bundle: B, name: 'notify', label: 'Notify', nodes: [{ id: 'start', type: 'contentEvent' }], edges: [] },
        { _hid: fixtureHid('Timeline', 'timeline'), type: 'timeline', bundle: B, feature: FEATURE, name: 'feed', label: 'Feed', target: ENTITY, sources: { versions: true }, pageSize: 20 },
        { _hid: fixtureHid('AssetType', 'assetType'), type: 'assetType', bundle: B, name: 'notes', label: 'Notes', allowed: { extensions: ['pdf'] } },
        { _hid: fixtureHid('FieldWidget', 'fieldWidget'), type: 'fieldWidget', bundle: B, name: 'weight', label: 'Weight', widgetType: 'input', forField: WIDTH },
        { _hid: fixtureHid('Persona', 'persona'), type: 'persona', bundle: B, name: 'shipper', label: 'Shipper', primaryMenu: MENU, description: 'Ships' },
        { _hid: MENU, type: 'menu', bundle: B, name: 'parcels', label: 'Parcels', action: { link: VIEW }, weight: 1, prefill: PREFILL },
        // A delivered soft-deleted document: captured with its flag.
        { _hid: fixtureHid('Menu', 'menuSibling'), type: 'menu', bundle: B, name: 'retired', label: 'Retired', action: {}, deleted: true },
        { _hid: fixtureHid('Dashboard', 'dashboard'), type: 'dashboard', bundle: B, name: 'overview', label: 'Overview', layouts: [LAYOUT] },
        { _hid: fixtureHid('Display', 'displayDoc'), type: 'display', bundle: B, name: 'parcelDisplay', label: 'Parcel', entity: ENTITY, layouts: [LAYOUT] },
        { _hid: fixtureHid('Form', 'formDoc'), type: 'form', bundle: B, name: 'parcelForm', label: 'Parcel', entity: ENTITY, layouts: [LAYOUT] },
        { _hid: VIEW, type: 'view', bundle: B, name: 'parcels', label: 'Parcels', entity: ENTITY, viewType: { table: {} }, defaultLimit: 25 },
        { _hid: fixtureHid('LayoutEmbedded', 'layoutEmbedded'), type: 'layoutEmbedded', bundle: B, name: 'actions', label: 'Actions', embeddedType: { app: { app: fixtureHid('App', 'app'), endpoint: 'ui/actions' } } },
        { _hid: LAYOUT, type: 'layout', bundle: B, name: 'parcelLayout', label: 'Parcel layout', root: { direction: 'row', elements: [] }, template: true },
        { _hid: fixtureHid('FieldWidgetType', 'fieldWidgetType'), type: 'fieldWidgetType', bundle: B, name: 'priceInput', label: 'Price', widgetType: 'input', forFieldsOf: 'Field__document' },
        { _hid: fixtureHid('Translation', 'translationDe'), type: 'translation', bundle: B, language: 'de', strings: { Parcel: 'Paket' } },
        // An optional part of the bundle. It is last here and still emitted right after the bundle.
        {
            _hid: FEATURE, type: 'feature', bundle: B, name: 'tracking', label: 'Tracking', description: 'Tracks a parcel', enabledByDefault: true,
            requires: [{ bundle: SECOND_BUNDLE, label: 'Parcels' }],
        },
    ];
}

/** The order bundleToEnsureOperations emits: bundle, features, entities, fields, docks, then the other document types by position. */
const CAPTURED_ACTIONS: Array<MigrationAction> = [
    'ensureBundle', 'ensureFeature', 'ensureEntity', 'ensureField', 'ensureField', 'ensureFieldInEntity', 'ensureFieldInEntity',
    'ensureFieldWidgetType', 'ensureLayout', 'ensureLayoutEmbedded', 'ensureView', 'ensureForm', 'ensureDisplay', 'ensureDashboard',
    'ensureMenu', 'ensureMenu', 'ensurePersona', 'ensureFieldWidget', 'ensureAssetType', 'ensureTimeline', 'ensureWorkflow', 'ensureTranslation',
];

/** The update a captured document of `type` announces: `[type, bundle, name, hid?]`. */
const updateOf = (type: string, name: string, hid?: string): IConfigEvent => ({
    source: hid ? [type, FIXTURE_BUNDLE, name, hid] : [type, FIXTURE_BUNDLE, name], action: 'update', hid,
});

/**
 * The config events of the capture's operations, in their order: the bundle by its own name, a
 * dock as the entity whose field list it changes, a translation by its language.
 */
const CAPTURED_EVENTS: Array<IConfigEvent> = [
    { source: ['bundle', FIXTURE_BUNDLE, B], action: 'update', hid: B },
    updateOf('feature', 'tracking', FEATURE),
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
    const operations: Array<IMigrationOperation> = bundleToEnsureOperations(bundleConfigs(), FIXTURE_BUNDLE, B);
    const tree = await ConfigTree.create({}, false);
    try {
        const before = await tree.snapshot();
        const results: Array<string> = [];
        for (const { action, params } of operations) {
            results.push(`${action} ${String(params.name ?? params.language ?? params.key)}: ${await tree.apply(action, params)}`);
        }
        const after = await tree.snapshot();
        return [
            '# Golden: bundleToEnsureOperations of the fixture bundle, applied operation by operation to an empty',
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


describe('reload and capture coverage per config type', () => {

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

    // Not reloaded, on purpose or not: lists (a hand-edited list needs a restart), the
    // app registry (AppService keeps itself current and holds runtime state, see the class comment
    // of ConfigurationReloadService), the code-seeded system configurations (a second init would
    // double them), and counters (CounterService reads their definitions on every call, below).
    it('reloads the snapshot, then every registry in bootstrap order — lists and system configurations never', async () => {
        const calls: Array<string> = [];
        spyReloads(calls);

        await ConfigurationReloadService.getInstance().reload();

        expect(calls).toEqual(expectedReloads());
    });


    it('bootstrap.ts initialises the configuration registries in the lifecycle order, between the same boot steps', () => {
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


    it('a list rebuild gives every list a new hid (seeds carry none, lists are addressed by name)', async () => {
        const lists = ListService.getInstance();
        const before = lists.getLists().map((list) => [list.name, String(list._hid)]);

        await lists.reload();

        const after = new Map(lists.getLists().map((list) => [list.name, String(list._hid)]));
        expect(before.length).toBeGreaterThan(0);
        for (const [name, hid] of before) {
            expect([name, after.get(name) === hid]).toEqual([name, false]);
        }
    });


    // Timeline is a built-in type. The reload order and the capture golden stay the same: the
    // timelines reload through the runtime of their descriptor at their own place, and the capture
    // ships them at their position. The built-in Counter changes neither. Its slot is never
    // reloaded, and the fixture holds no counter.
    // Nor do AppInstance and AppSettings: the app records load them, and the fixture holds neither.
    // Nor does List: its slot is never reloaded, and the fixture holds no list.
    // Nor does App: its slot is never reloaded, and the fixture holds no app.
    // The built-in View, Menu, Dashboard, Persona, FieldWidget, Display, Form, Layout, AssetType, FieldWidgetType, Workflow and Translation reload through their runtimes at their own places too, and are shipped at their positions.
    // The built-in LayoutEmbedded has no slot of its own: the layouts' slot reloads it, and it is shipped at its position.
    // The built-in Bundle reloads through its runtime at its own place too, and the capture's first step still emits it.
    // The built-in Entity reloads through its runtime at its own place too, and the capture's own steps still emit it.
    // The built-in Field reloads through its runtime at its own place, the first one, and the capture's own steps still emit it.
    // The built-in Feature reloads through its runtime right after the bundles, and is shipped right after the bundle, ahead of the entities and fields.
    it('the built-in types: the same reloads in the same order, the fields, the widget types, the field widgets, the bundles, the entities, the menus, the personas, the timelines, the workflows, the translations, the forms, the displays, the dashboards, the asset types, the layouts and the views through their runtimes, and the same capture', async () => {
        const registry = ConfigTypeRegistry.getInstance();
        expect(registry.list().map((descriptor) => descriptor.type)).toEqual([
            'timeline', 'counter', 'appInstance', 'appSettings', 'view', 'menu', 'layoutEmbedded', 'dashboard', 'persona', 'fieldWidget', 'display', 'form', 'layout', 'assetType', 'fieldWidgetType', 'workflow', 'translation', 'list', 'app', 'bundle', 'entity', 'field', 'feature',
        ]);
        const runtimeOf = jest.spyOn(registry, 'runtimeOf');
        spies.push(runtimeOf);
        const calls: Array<string> = [];
        spyReloads(calls);
        await ConfigurationReloadService.getInstance().reload();

        expect(calls).toEqual(expectedReloads());
        expect(runtimeOf.mock.calls.map(([type]) => type)).toEqual(['field', 'fieldWidgetType', 'fieldWidget', 'bundle', 'feature', 'entity', 'menu', 'persona', 'timeline', 'workflow', 'translation', 'form', 'display', 'dashboard', 'assetType', 'layout', 'view']);
        expectSameAsGolden(import.meta.url, 'capture.golden.json', JSON.stringify(bundleToEnsureOperations(bundleConfigs(), FIXTURE_BUNDLE, B), null, 2));
    });


    // ── capture ───────────────────────────────────────────────────────

    it('captures every config type with a migration writer, in dependency order', () => {
        const operations = bundleToEnsureOperations(bundleConfigs(), FIXTURE_BUNDLE, B);
        expect(operations.map((operation) => operation.action)).toEqual(CAPTURED_ACTIONS);
    });


    it('the capture of a bundle holding every captured type is unchanged (golden)', () => {
        const operations = bundleToEnsureOperations(bundleConfigs(), FIXTURE_BUNDLE, B);
        expectGolden(import.meta.url, 'capture.golden.json', JSON.stringify(operations, null, 2));
    });


    it('applying that capture to an empty configuration folder writes the same tree (golden)', async () => {
        expectGolden(import.meta.url, 'capture-replay.golden.txt', await renderCaptureReplay());
    });


    it('a menu\'s prefill list travels with the capture and reaches the yml when the capture is applied', async () => {
        const operation = bundleToEnsureOperations(bundleConfigs(), FIXTURE_BUNDLE, B).find(({ params }) => params._hid === MENU) as IMigrationOperation;
        expect(operation.params.prefill).toEqual(PREFILL);

        const tree = await ConfigTree.create({}, false);
        try {
            expect(await tree.apply(operation.action, operation.params)).toBe('ok');
            expect(yaml.load(await tree.read(`${FIXTURE_BUNDLE}/menus/parcels.menu.yml`) as string)).toMatchObject({ prefill: PREFILL });
            expect(await tree.classify(operation.action, operation.params)).toBe('unchanged');
        } finally {
            await tree.dispose();
        }
    });


    it('a persona\'s description travels with the capture and reaches the yml when the capture is applied', async () => {
        const operation = bundleToEnsureOperations(bundleConfigs(), FIXTURE_BUNDLE, B).find(({ params }) => params._hid === fixtureHid('Persona', 'persona')) as IMigrationOperation;
        expect(operation.params.description).toBe('Ships');

        const tree = await ConfigTree.create({}, false);
        try {
            expect(await tree.apply(operation.action, operation.params)).toBe('ok');
            expect(yaml.load(await tree.read(`${FIXTURE_BUNDLE}/personas/shipper.persona.yml`) as string)).toMatchObject({ description: 'Ships' });
            expect(await tree.classify(operation.action, operation.params)).toBe('unchanged');
        } finally {
            await tree.dispose();
        }
    });


    // Field writers of an older core copied the executor's `_sourcePath` into the field yml. A
    // capture must not ship it on, for any type. bundleToEnsureOperations builds the params of every
    // type with the same storedConfigToParams, so this one check covers all types.
    it('never emits a _sourcePath a document carries', () => {
        const polluted = bundleConfigs().map((config) => ({ ...config, _sourcePath: '/elsewhere/migrations/0061__update-field-productcode.migration.yml' }));
        const operations = bundleToEnsureOperations(polluted, FIXTURE_BUNDLE, B);
        expect(operations.filter((operation) => '_sourcePath' in operation.params)).toEqual([]);
        expect(operations).toEqual(bundleToEnsureOperations(bundleConfigs(), FIXTURE_BUNDLE, B));
    });


    // The built-in AppInstance says `capture: 'never'`, so a capture skips it like the app record.
    // This holds for an older instance without a hid and for a new one with its derived hid and app.
    // Without this, the capture of a bundle that owns an app would throw over its instance document.
    // The built-in AppSettings says `capture: 'never'` too, for a settings document with and without
    // its derived hid.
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

        expect(bundleToEnsureOperations([...bundleConfigs(), app, ...instances, ...settings], FIXTURE_BUNDLE, B).map((operation) => operation.action)).toEqual(CAPTURED_ACTIONS);

        // Without their descriptors all of them fail loud: nothing but a descriptor skips a type.
        const owners = new Set<string>(['app', 'appInstance', 'appSettings']);
        ConfigTypeRegistry.getInstance().resetForTests(BUILT_IN_CONFIG_TYPES.filter((descriptor) => !owners.has(descriptor.type)));
        try {
            expect(bundleToEnsureOperations(bundleConfigs(), FIXTURE_BUNDLE, B).map((operation) => operation.action)).toEqual(CAPTURED_ACTIONS);
            for (const document of [app, ...instances, ...settings]) {
                expect(() => bundleToEnsureOperations([...bundleConfigs(), document], FIXTURE_BUNDLE, B))
                    .toThrow(`bundleToEnsureOperations: config type "${document.type}" (${String(document._hid)}) has no emit mapping`);
            }
        } finally {
            ConfigTypeRegistry.getInstance().resetForTests();
        }
    });


    it.each([
        { type: 'list', hid: fixtureHid('List', 'list'), gap: 'no capture operation exists for a list' },
        // The runtime catalog carries no bundle, so the capture's callers never hand it over.
        { type: 'untranslated', hid: fixtureHid('Translation', 'translationEn'), gap: 'runtime catalog, never filed under a bundle' },
        { type: 'gizmo', hid: 'Gizmo.6ae0c0581091ca8648c09940', gap: 'an unknown type fails loud' },
    ])('a $type document makes the capture throw ($gap)', ({ type, hid }) => {
        const document = { _hid: hid, type, bundle: B, name: 'probe', label: 'Probe' };
        expect(() => bundleToEnsureOperations([...bundleConfigs(), document], FIXTURE_BUNDLE, B))
            .toThrow(`bundleToEnsureOperations: config type "${type}" (${hid}) has no emit mapping`);
    });


    // Apps such as ordermanagement and graphics hold counters, so a capture must ship them. Counter
    // is a built-in type. The registry ships a counter through its descriptor, right after the
    // workflows, and the create path files it where the counter ymls are filed.
    it('a counter document is captured right after the workflows and written to <bundle>/counters/', async () => {
        const counter = { _hid: counterHid, type: 'counter', bundle: B, name: 'parcelNumber', label: 'Parcel number', period: 'year', start: 1000, kind: 'serial' };
        const operations = bundleToEnsureOperations([...bundleConfigs(), counter], FIXTURE_BUNDLE, B);
        const translation = CAPTURED_ACTIONS.indexOf('ensureTranslation');
        expect(operations.map((operation) => operation.action)).toEqual([
            ...CAPTURED_ACTIONS.slice(0, translation), 'ensureCounter', ...CAPTURED_ACTIONS.slice(translation),
        ]);
        const ensureCounter = operations[translation];
        expect(ensureCounter.params).toStrictEqual({
            _hid: counterHid, name: 'parcelNumber', label: 'Parcel number', period: 'year', start: 1000, kind: 'serial', bundle: FIXTURE_BUNDLE, bundleHid: B,
        });
        expect(operations.filter((operation) => operation !== ensureCounter)).toEqual(bundleToEnsureOperations(bundleConfigs(), FIXTURE_BUNDLE, B));

        const tree = await ConfigTree.create();
        try {
            expect(await tree.apply(ensureCounter.action, ensureCounter.params)).toBe('ok');
            expect(await tree.read(`${FIXTURE_BUNDLE}/counters/parcelNumber.counter.yml`)).toBe([
                `_hid: ${counterHid}`, 'type: counter', `bundle: ${B}`, 'name: parcelNumber', 'label: Parcel number',
                'period: year', 'start: 1000', 'kind: serial', '',
            ].join('\n'));
            expect(await tree.classify(ensureCounter.action, ensureCounter.params)).toBe('unchanged');
        } finally {
            await tree.dispose();
        }

        // Without its descriptor a counter fails loud.
        ConfigTypeRegistry.getInstance().resetForTests(BUILT_IN_CONFIG_TYPES.filter((descriptor) => descriptor !== counterConfigType));
        try {
            expect(() => bundleToEnsureOperations([...bundleConfigs(), counter], FIXTURE_BUNDLE, B))
                .toThrow(`bundleToEnsureOperations: config type "counter" (${counterHid}) has no emit mapping`);
        } finally {
            ConfigTypeRegistry.getInstance().resetForTests();
        }
    });


    // bundleToEnsureOperations takes the document types from ConfigTypeRegistry — a type is emitted at its
    // descriptor's capture order (the number its CONFIG_TYPES row states), and the config events name
    // its documents by its descriptor's identity. Restated as their rows say, the types must leave the
    // capture and the tree it writes as they are, and announce the events pinned above.
    describe('registered in ConfigTypeRegistry, the capture is unchanged', () => {
        const registry = ConfigTypeRegistry.getInstance();
        const MIGRATION_TYPES = CONFIG_TYPES.flatMap((row) => (row.migration ? [row.type] : []));

        afterEach(() => {
            registry.resetForTests();
        });

        /** The capture of the fixture bundle, and the config events its operations announce. */
        function captureWithEvents(): { operations: Array<IMigrationOperation>; events: Array<IConfigEvent> } {
            const operations = bundleToEnsureOperations(bundleConfigs(), FIXTURE_BUNDLE, B);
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


        // One type restated as its row among the built-ins: its position must interleave with theirs.
        it.each(MIGRATION_TYPES)('%s restated as its row, in place of its built-in: the same operations (golden)', (type) => {
            registry.resetForTests(BUILT_IN_CONFIG_TYPES.map((descriptor) => (descriptor.type === type ? rowProbe(type) : descriptor)));
            expect(registry.get(type)).not.toBe(BUILT_IN_CONFIG_TYPES.find((descriptor) => descriptor.type === type));
            expectSameAsGolden(import.meta.url, 'capture.golden.json', JSON.stringify(bundleToEnsureOperations(bundleConfigs(), FIXTURE_BUNDLE, B), null, 2));
        });


        it('every migration type registered: the app registration and the documents filed beside it are skipped as before', () => {
            const app = { _hid: fixtureHid('App', 'app'), type: 'app', bundle: B, name: 'safety.app', label: 'Safety app' };
            const beside = [
                { type: 'appInstance', bundle: B, name: 'safety.app', host: 'localhost' },
                { type: 'appSettings', bundle: B, name: 'safety.app', app: app._hid, values: {} },
            ];
            const outcome = (documents: Array<IValues>): string => {
                try {
                    return JSON.stringify(bundleToEnsureOperations([...bundleConfigs(), ...documents], FIXTURE_BUNDLE, B));
                } catch (error) {
                    return `error: ${error instanceof Error ? error.message : String(error)}`;
                }
            };
            const cases = [[app], ...beside.map((document) => [document])];
            const builtIns = cases.map(outcome);

            // The built-in App, AppInstance and AppSettings stay registered beside them: they are what skips their documents.
            registry.resetForTests([...everyRowProbe(), appConfigType, appInstanceConfigType, appSettingsConfigType]);
            expect(cases.map(outcome)).toEqual(builtIns);
        });
    });
});
