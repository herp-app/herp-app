import { jest } from '@jest/globals';
import _ from 'lodash';
import { CONFIG_TYPES } from 'herp-types';
import type { IConfigTypeInfo } from 'herp-types';
import type BaseCollection from '../fields/BaseCollection.js';
import type { IValues } from '../fields/BaseCollection.js';
import TimelineSchema from '../timelines/TimelineSchema.js';
import TranslationSchema from '../translations/TranslationSchema.js';
import ListSchema from '../lists/ListSchema.js';
import AppSchema from '../apps/model/AppSchema.js';
import BundleSchema from '../bundles/BundleSchema.js';
import EntitySchema from '../entities/EntitySchema.js';
import { timelineConfigType } from '../timelines/timeline.configType.js';
import { counterConfigType } from '../counters/counter.configType.js';
import { appInstanceConfigType } from '../apps/model/appInstance.configType.js';
import { appSettingsConfigType } from '../apps/settings/appSettings.configType.js';
import { viewConfigType } from '../views/view.configType.js';
import { menuConfigType } from '../menu/menu.configType.js';
import { layoutEmbeddedConfigType } from '../layout/embedded/layoutEmbedded.configType.js';
import { dashboardConfigType } from '../dashboards/dashboard.configType.js';
import { personaConfigType } from '../personas/persona.configType.js';
import { fieldWidgetConfigType } from '../fieldWidgets/fieldWidget.configType.js';
import { displayConfigType } from '../displays/display.configType.js';
import { formConfigType } from '../forms/form.configType.js';
import { layoutConfigType } from '../layout/layout.configType.js';
import { assetTypeConfigType } from '../assetTypes/assetType.configType.js';
import { fieldWidgetTypeConfigType } from '../fieldWidgets/fieldWidgetType.configType.js';
import { workflowConfigType } from '../workflows/workflow.configType.js';
import { translationConfigType } from '../translations/translation.configType.js';
import { listConfigType } from '../lists/list.configType.js';
import { appConfigType } from '../apps/model/app.configType.js';
import { bundleConfigType } from '../bundles/bundle.configType.js';
import { entityConfigType } from '../entities/entity.configType.js';
import { fieldConfigType } from '../fields/field.configType.js';
import { featureConfigType } from '../features/feature.configType.js';
import FeatureSchema from '../features/FeatureSchema.js';
import FeatureService from '../features/FeatureService.js';
import { ENTITY_KEYS } from '../entities/entityMigrationOperations.js';
import AppService from '../apps/AppService.js';
import AssetTypeService from '../assetTypes/AssetTypeService.js';
import BundleService from '../bundles/BundleService.js';
import CounterService from '../counters/CounterService.js';
import DashboardService from '../dashboards/DashboardService.js';
import DisplayService from '../displays/DisplayService.js';
import EntityService from '../entities/EntityService.js';
import FieldService from '../fields/FieldService.js';
import FieldWidgetService from '../fieldWidgets/FieldWidgetService.js';
import FieldWidgetTypeService from '../fieldWidgets/FieldWidgetTypeService.js';
import FormService from '../forms/FormService.js';
import LayoutService from '../layout/LayoutService.js';
import MenuService from '../menu/MenuService.js';
import PersonaService from '../personas/PersonaService.js';
import TranslationService from '../translations/TranslationService.js';
import ViewService from '../views/ViewService.js';
import WorkflowConfigService from '../workflows/WorkflowConfigService.js';
import SchemaService from '../schemas/SchemaService.js';
import HerpId from '../utils/idProvider/IdProvider.js';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { BUILT_IN_CONFIG_TYPES } from './builtInConfigTypes.js';
import { configParams } from './configParams.js';
import { createdFilePath } from './configTypeOperations.js';
import { DaoConfigStore } from './ConfigStore.js';
import { configTypeInfo, defineConfigType, type IConfigTypeDescriptor } from './defineConfigType.js';
import { reloadSlots } from './lifecycle.js';

/**
 * @file The config type registry. It holds the built-in types (Timeline, Counter, AppInstance,
 * AppSettings, View, Menu, LayoutEmbedded, Dashboard, Persona, FieldWidget, Display, Form, Layout,
 * AssetType, FieldWidgetType, Workflow, Translation, List, App, Bundle, Entity, Field and Feature, so
 * every row of CONFIG_TYPES) and knows nothing of an unregistered type. With probe descriptors registered,
 * this spec covers the lookup by type and by hid prefix (prefix families through their members only,
 * plain prefixes for the Resolver in any letter case) and the migration actions the registry claims.
 * It covers the designer params: a count cleared since the values before travels as null, the clears
 * of a designer's input are named as null (the description's among them), and a list of hid
 * references is sent item by item, as the form and display builders map their actions. It covers lazy
 * schema and runtime loading (a prefix family may have no schema of its own), linkable and cache per
 * hid, and resolution only of resolvable types. The registry asks the runtime of a globally named
 * type for the names holding state (Counter's draws). It throws when that runtime does not report
 * them. It also covers capture entries in order, the DAO store of a dao type, and `resetForTests`
 * (a built-in type keeps the schema class it had loaded, a probe does not). The hid and type-name
 * readers come from the herp-types hid module and lodash, and they read as the old local helpers did.
 */

const HEX = '6ae0c03022deadc225d9a689';

/** The `ensure<Type>` / `remove<Type>` of the given types the registry claims, in their order. */
function claimedActions(types: ReadonlyArray<string>): Array<string> {
    return types.flatMap((type) => [`ensure${_.upperFirst(type)}`, `remove${_.upperFirst(type)}`])
        .filter((action) => ConfigTypeRegistry.getInstance().operationFor(action) !== undefined);
}

const fieldFamily = defineConfigType({
    info: configTypeInfo('field'), prefixFamily: true, noun: 'field', nounCapitalized: 'Field',
    schema: async () => TimelineSchema,
    runtime: async () => ({ getById: () => undefined }),
    lifecycle: { slot: 'field' },
    persistence: {
        kind: 'migration', identity: ['name'], writeIdentifiers: ['_hid', 'type'], keys: [], remove: 'soft', changeKind: 'keys',
        hooks: { ensure: async () => undefined, remove: async () => undefined, changeKind: async () => 'unchanged' },
    },
});

/** The same family without a schema of its own: each member has one. */
const schemaLessFamily = defineConfigType({ ...fieldFamily, schema: undefined });

const appDao = defineConfigType({
    info: configTypeInfo('app'), noun: 'app', nounCapitalized: 'App',
    schema: async () => TimelineSchema,
    runtime: async () => ({ getById: () => undefined }),
    lifecycle: { slot: 'app' },
    persistence: { kind: 'dao', read: 'raw' },
});

/** The built-in timeline (linkable "server"), its lookup a mock. */
function serverTimeline(getById: (hid: string) => BaseCollection | undefined): IConfigTypeDescriptor {
    return defineConfigType({ ...timelineConfigType, runtime: async () => ({ getById }) });
}

/** The built-in timeline with its `actions` declared a list of hid references (`reference: 'each'`). */
function timelineWithListedActions(): IConfigTypeDescriptor {
    const { persistence } = timelineConfigType;
    if (persistence.kind !== 'migration') {
        throw new Error('timeline is written through migrations');
    }
    const keys = persistence.keys.map((rule) => (rule.key === 'actions' ? { ...rule, reference: 'each' as const } : rule));
    return defineConfigType({ ...timelineConfigType, persistence: { ...persistence, keys } });
}

/** A probe timeline that is not linkable. It is cached, as every migration type is by default. */
function unlinkedTimeline(runtime: IConfigTypeDescriptor['runtime']): IConfigTypeDescriptor {
    const info: IConfigTypeInfo = { ...configTypeInfo('timeline'), linkable: false };
    return defineConfigType({ ...timelineConfigType, info, cache: true, runtime });
}

describe('ConfigTypeRegistry', () => {
    const registry = ConfigTypeRegistry.getInstance();

    afterEach(() => {
        registry.resetForTests();
    });

    it('holds the built-in types: Timeline, resolvable by server code only and never cached, captured and reloaded in its own slot', () => {
        expect(BUILT_IN_CONFIG_TYPES).toEqual([
            timelineConfigType, counterConfigType, appInstanceConfigType, appSettingsConfigType, viewConfigType, menuConfigType, layoutEmbeddedConfigType,
            dashboardConfigType, personaConfigType, fieldWidgetConfigType, displayConfigType, formConfigType, layoutConfigType, assetTypeConfigType, fieldWidgetTypeConfigType,
            workflowConfigType, translationConfigType, listConfigType, appConfigType, bundleConfigType, entityConfigType, fieldConfigType,
            featureConfigType,
        ]);
        expect(registry.list()).toEqual([
            timelineConfigType, counterConfigType, appInstanceConfigType, appSettingsConfigType, viewConfigType, menuConfigType, layoutEmbeddedConfigType,
            dashboardConfigType, personaConfigType, fieldWidgetConfigType, displayConfigType, formConfigType, layoutConfigType, assetTypeConfigType, fieldWidgetTypeConfigType,
            workflowConfigType, translationConfigType, listConfigType, appConfigType, bundleConfigType, entityConfigType, fieldConfigType,
            featureConfigType,
        ]);
        expect(registry.byPrefix(`Timeline.${HEX}`)).toBe(timelineConfigType);
        expect(registry.operationFor('ensureTimeline')).toEqual({ descriptor: timelineConfigType, verb: 'ensure' });
        expect(claimedActions(registry.list().map(({ type }) => type))).toEqual([
            'ensureTimeline', 'removeTimeline', 'ensureCounter', 'removeCounter', 'ensureView', 'removeView', 'ensureMenu', 'removeMenu',
            'ensureLayoutEmbedded', 'removeLayoutEmbedded', 'ensureDashboard', 'removeDashboard', 'ensurePersona', 'removePersona',
            'ensureFieldWidget', 'removeFieldWidget', 'ensureDisplay', 'removeDisplay', 'ensureForm', 'removeForm', 'ensureLayout', 'removeLayout',
            'ensureAssetType', 'removeAssetType', 'ensureFieldWidgetType', 'removeFieldWidgetType', 'ensureWorkflow', 'removeWorkflow',
            'ensureTranslation', 'removeTranslation', 'ensureBundle', 'removeBundle', 'ensureEntity', 'removeEntity', 'ensureField', 'removeField', 'ensureFeature', 'removeFeature',
        ]);
        expect(registry.captureEntries()).toEqual([
            { type: 'feature', action: 'ensureFeature', order: 5 },
            { type: 'fieldWidgetType', action: 'ensureFieldWidgetType', order: 10 },
            { type: 'layout', action: 'ensureLayout', order: 20 }, { type: 'layoutEmbedded', action: 'ensureLayoutEmbedded', order: 30 },
            { type: 'view', action: 'ensureView', order: 40 }, { type: 'form', action: 'ensureForm', order: 50 },
            { type: 'display', action: 'ensureDisplay', order: 60 }, { type: 'dashboard', action: 'ensureDashboard', order: 70 },
            { type: 'menu', action: 'ensureMenu', order: 80 }, { type: 'persona', action: 'ensurePersona', order: 90 },
            { type: 'fieldWidget', action: 'ensureFieldWidget', order: 100 }, { type: 'assetType', action: 'ensureAssetType', order: 110 },
            { type: 'timeline', action: 'ensureTimeline', order: 120 }, { type: 'workflow', action: 'ensureWorkflow', order: 130 },
            { type: 'counter', action: 'ensureCounter', order: 135 }, { type: 'translation', action: 'ensureTranslation', order: 140 },
        ]);
        expect([...registry.notCapturedTypes()]).toEqual(['appInstance', 'appSettings', 'app']);
        expect(registry.byPrefix(`Timeline.${HEX}`)?.linkable).toBe('server');
        expect(registry.byPrefix(`Timeline.${HEX}`)?.cache).toBe(false);
        expect(registry.nameParamOf('timeline')).toBe('name');
        expect(registry.isNamedGlobally('timeline')).toBe(false);
        expect(timelineConfigType.lifecycle).toEqual({ slot: 'timeline' });
    });

    it('holds the built-in types: Counter, written by ensureCounter / removeCounter, captured after workflow, named globally, not linkable, never reloaded', async () => {
        expect(registry.get('counter')).toBe(counterConfigType);
        expect(registry.byPrefix(`Counter.${HEX}`)).toBe(counterConfigType);
        expect(registry.operationFor('ensureCounter')).toEqual({ descriptor: counterConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeCounter')).toEqual({ descriptor: counterConfigType, verb: 'remove' });
        expect(registry.byPrefix(`Counter.${HEX}`)?.linkable).toBe(false);
        expect(await registry.resolve(`Counter.${HEX}`)).toBeUndefined();
        expect(registry.nameParamOf('counter')).toBe('name');
        expect(registry.isNamedGlobally('counter')).toBe(true);
        expect(counterConfigType).toMatchObject({ type: 'counter', prefix: 'Counter', capture: { order: 135 }, lifecycle: { slot: 'counter' } });
        // Its slot is never reloaded: the plan has no counter step and never loads its runtime.
        const runtimeOf = jest.spyOn(registry, 'runtimeOf');
        try {
            registry.reloadPlan(reloadSlots().map((slot) => ({ name: slot.reloadName, reload: async () => undefined })));
            expect(runtimeOf.mock.calls.map(([type]) => type)).not.toContain('counter');
        } finally {
            runtimeOf.mockRestore();
        }
    });

    it('asks the runtime of a globally named type for the names holding state: Counter through CounterService, never another type, and throws for one that does not report it', async () => {
        const names = jest.spyOn(CounterService.getInstance(), 'namesInUse').mockResolvedValue(new Set(['orderNumber']));
        const runtimeOf = jest.spyOn(registry, 'runtimeOf');
        try {
            expect(await registry.namesInUse('counter')).toEqual(new Set(['orderNumber']));
            expect(names).toHaveBeenCalledTimes(1);
            // Not named globally: its runtime is not even loaded.
            expect(await registry.namesInUse('timeline')).toBeUndefined();
            expect(await registry.namesInUse('appInstance')).toBeUndefined();
            expect(runtimeOf.mock.calls.map(([type]) => type)).toEqual(['counter']);
            // Every built-in globally named type reports its state.
            for (const descriptor of BUILT_IN_CONFIG_TYPES.filter(({ type }) => registry.isNamedGlobally(type))) {
                expect((await registry.runtimeOf(descriptor.type)).namesInUse).toEqual(expect.any(Function));
            }
            // Named globally, but its runtime does not report the names holding state: fails loud.
            registry.resetForTests([defineConfigType({ ...counterConfigType, runtime: async () => ({ getById: () => undefined }) })]);
            await expect(registry.namesInUse('counter')).rejects.toThrow('ConfigTypeRegistry: config type "counter" is named globally, but its runtime does not report the names holding state (namesInUse)');
            registry.resetForTests([]);
            expect(await registry.namesInUse('counter')).toBeUndefined();
            expect(names).toHaveBeenCalledTimes(1);
        } finally {
            names.mockRestore();
            runtimeOf.mockRestore();
        }
    });

    it('holds the built-in types: AppInstance, written by AppService through the DAO, resolvable by server code only and never cached, never captured, loaded with the apps', async () => {
        expect(registry.get('appInstance')).toBe(appInstanceConfigType);
        expect(registry.byPrefix(`AppInstance.${HEX}`)).toBe(appInstanceConfigType);
        expect(appInstanceConfigType).toMatchObject({
            type: 'appInstance', prefix: 'AppInstance', linkable: 'server', cache: false, capture: 'never',
            lifecycle: { owner: 'app' }, persistence: { kind: 'dao', read: 'substituted' },
        });
        expect(registry.operationFor('ensureAppInstance')).toBeUndefined();
        expect(registry.nameParamOf('appInstance')).toBeUndefined();
        expect(registry.store('appInstance')).toMatchObject({ directory: 'system/apps', read: 'substituted' });
        expect(registry.byPrefix(`AppInstance.${HEX}`)?.cache).toBe(false);
        // Looked up in AppService's loaded apps on every call.
        const instance = { _hid: `AppInstance.${HEX}` } as unknown as ReturnType<AppService['getAppInstanceByHid']>;
        const lookup = jest.spyOn(AppService.getInstance(), 'getAppInstanceByHid').mockImplementation((hid) => (hid === `AppInstance.${HEX}` ? instance : undefined));
        const runtimeOf = jest.spyOn(registry, 'runtimeOf');
        try {
            expect(await registry.resolve(`AppInstance.${HEX}`)).toBe(instance);
            expect(await registry.resolve(`AppInstance.${HEX.replace('6', '7')}`)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`AppInstance.${HEX}`, `AppInstance.${HEX.replace('6', '7')}`]);
            // No lifecycle slot: a reload never loads its runtime.
            runtimeOf.mockClear();
            registry.reloadPlan(reloadSlots().map((slot) => ({ name: slot.reloadName, reload: async () => undefined })));
            expect(runtimeOf.mock.calls.map(([type]) => type)).not.toContain('appInstance');
        } finally {
            lookup.mockRestore();
            runtimeOf.mockRestore();
        }
    });

    it('holds the built-in types: AppSettings, written by AppSettingsService through the DAO, read raw, resolvable by server code only and never cached, never captured, loaded with the apps', async () => {
        expect(registry.get('appSettings')).toBe(appSettingsConfigType);
        expect(registry.byPrefix(`AppSettings.${HEX}`)).toBe(appSettingsConfigType);
        expect(appSettingsConfigType).toMatchObject({
            type: 'appSettings', prefix: 'AppSettings', linkable: 'server', cache: false, capture: 'never',
            lifecycle: { owner: 'app' }, persistence: { kind: 'dao', read: 'raw' },
        });
        expect(registry.operationFor('ensureAppSettings')).toBeUndefined();
        expect(registry.nameParamOf('appSettings')).toBeUndefined();
        expect(registry.store('appSettings')).toMatchObject({ directory: 'system/apps', read: 'raw' });
        expect(registry.byPrefix(`AppSettings.${HEX}`)?.cache).toBe(false);
        // Looked up through AppService's loaded apps on every call.
        const settings = { _hid: `AppSettings.${HEX}` } as unknown as Awaited<ReturnType<AppService['getAppSettingsByHid']>>;
        const lookup = jest.spyOn(AppService.getInstance(), 'getAppSettingsByHid').mockImplementation(async (hid) => (hid === `AppSettings.${HEX}` ? settings : undefined));
        const runtimeOf = jest.spyOn(registry, 'runtimeOf');
        try {
            expect(await registry.resolve(`AppSettings.${HEX}`)).toBe(settings);
            expect(await registry.resolve(`AppSettings.${HEX.replace('6', '7')}`)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`AppSettings.${HEX}`, `AppSettings.${HEX.replace('6', '7')}`]);
            // No lifecycle slot: a reload never loads its runtime.
            runtimeOf.mockClear();
            registry.reloadPlan(reloadSlots().map((slot) => ({ name: slot.reloadName, reload: async () => undefined })));
            expect(runtimeOf.mock.calls.map(([type]) => type)).not.toContain('appSettings');
        } finally {
            lookup.mockRestore();
            runtimeOf.mockRestore();
        }
    });

    it('holds the built-in types: View, resolvable and cached, written by ensureView / removeView, captured after the embedded layouts, reloaded in its own slot', async () => {
        const MISSING = `View.${HEX.replace('6', '7')}`;
        expect(registry.get('view')).toBe(viewConfigType);
        expect(registry.byPrefix(`View.${HEX}`)).toBe(viewConfigType);
        expect(registry.byPrefixIgnoringCase(`view.${HEX}`)).toBe(viewConfigType);
        expect(registry.operationFor('ensureView')).toEqual({ descriptor: viewConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeView')).toEqual({ descriptor: viewConfigType, verb: 'remove' });
        expect(viewConfigType).toMatchObject({
            type: 'view', prefix: 'View', linkable: true, cache: true, capture: { order: 40 }, resolverNoun: 'view',
            lifecycle: { slot: 'view' }, persistence: { kind: 'migration', identity: ['name'], remove: 'soft', changeKind: 'keys' },
        });
        expect(registry.byPrefix(`View.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`View.${HEX}`)?.cache).toBe(true);
        expect(registry.nameParamOf('view')).toBe('name');
        expect(registry.isNamedGlobally('view')).toBe(false);
        // Looked up in ViewService's loaded views; its slot reloads through ViewService, not the step handed for it.
        const view = { _hid: `View.${HEX}` } as unknown as ReturnType<ViewService['getViewById']>;
        const lookup = jest.spyOn(ViewService.getInstance(), 'getViewById').mockImplementation((hid) => (hid === `View.${HEX}` ? view : undefined));
        const reload = jest.spyOn(ViewService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            expect(await registry.resolve(`View.${HEX}`)).toBe(view);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`View.${HEX}`, MISSING]);
            const handedViews = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'views' ? handedViews : async () => undefined,
            })));
            await plan.find((step) => step.name === 'views')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedViews).not.toHaveBeenCalled();
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
        }
    });

    it('holds the built-in types: Menu, resolvable and cached, written by ensureMenu / removeMenu, captured after the dashboards, reloaded in its own slot', async () => {
        const MISSING = `Menu.${HEX.replace('6', '7')}`;
        expect(registry.get('menu')).toBe(menuConfigType);
        expect(registry.byPrefix(`Menu.${HEX}`)).toBe(menuConfigType);
        expect(registry.byPrefixIgnoringCase(`menu.${HEX}`)).toBe(menuConfigType);
        expect(registry.operationFor('ensureMenu')).toEqual({ descriptor: menuConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeMenu')).toEqual({ descriptor: menuConfigType, verb: 'remove' });
        expect(menuConfigType).toMatchObject({
            type: 'menu', prefix: 'Menu', linkable: true, cache: true, capture: { order: 80 }, resolverNoun: 'menu',
            lifecycle: { slot: 'menu' }, persistence: { kind: 'migration', identity: ['name'], remove: 'soft', changeKind: 'keys' },
        });
        expect(registry.byPrefix(`Menu.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`Menu.${HEX}`)?.cache).toBe(true);
        expect(registry.nameParamOf('menu')).toBe('name');
        expect(registry.isNamedGlobally('menu')).toBe(false);
        // Looked up in MenuService's loaded menus; its slot reloads through MenuService, not the step handed for it.
        const menu = { _hid: `Menu.${HEX}` } as unknown as ReturnType<MenuService['getMenuById']>;
        const lookup = jest.spyOn(MenuService.getInstance(), 'getMenuById').mockImplementation((hid) => (hid === `Menu.${HEX}` ? menu : undefined));
        const reload = jest.spyOn(MenuService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            expect(await registry.resolve(`Menu.${HEX}`)).toBe(menu);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`Menu.${HEX}`, MISSING]);
            const handedMenus = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'menus' ? handedMenus : async () => undefined,
            })));
            await plan.find((step) => step.name === 'menus')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedMenus).not.toHaveBeenCalled();
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
        }
    });

    it('holds the built-in types: LayoutEmbedded, resolvable and cached, written by ensureLayoutEmbedded / removeLayoutEmbedded, captured after the layouts, loaded with the layouts', async () => {
        const MISSING = `LayoutEmbedded.${HEX.replace('6', '7')}`;
        expect(registry.get('layoutEmbedded')).toBe(layoutEmbeddedConfigType);
        expect(registry.byPrefix(`LayoutEmbedded.${HEX}`)).toBe(layoutEmbeddedConfigType);
        expect(registry.byPrefixIgnoringCase(`layoutembedded.${HEX}`)).toBe(layoutEmbeddedConfigType);
        expect(registry.operationFor('ensureLayoutEmbedded')).toEqual({ descriptor: layoutEmbeddedConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeLayoutEmbedded')).toEqual({ descriptor: layoutEmbeddedConfigType, verb: 'remove' });
        expect(layoutEmbeddedConfigType).toMatchObject({
            type: 'layoutEmbedded', prefix: 'LayoutEmbedded', linkable: true, cache: true, capture: { order: 30 }, resolverNoun: 'layoutEmbedded',
            lifecycle: { owner: 'layout' }, persistence: { kind: 'migration', identity: ['name'], remove: 'unlink', changeKind: 'keys' },
        });
        expect(registry.byPrefix(`LayoutEmbedded.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`LayoutEmbedded.${HEX}`)?.cache).toBe(true);
        expect(registry.nameParamOf('layoutEmbedded')).toBe('name');
        expect(registry.isNamedGlobally('layoutEmbedded')).toBe(false);
        // Looked up in LayoutService's loaded embedded layouts; no slot of its own: the layouts' slot reloads them through Layout's runtime.
        const embedded = { _hid: `LayoutEmbedded.${HEX}` } as unknown as ReturnType<LayoutService['getLayoutEmbeddedById']>;
        const lookup = jest.spyOn(LayoutService.getInstance(), 'getLayoutEmbeddedById').mockImplementation((hid) => (hid === `LayoutEmbedded.${HEX}` ? embedded : undefined));
        const reload = jest.spyOn(LayoutService.getInstance(), 'reload').mockResolvedValue(undefined);
        const runtimeOf = jest.spyOn(registry, 'runtimeOf');
        try {
            expect(await registry.resolve(`LayoutEmbedded.${HEX}`)).toBe(embedded);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`LayoutEmbedded.${HEX}`, MISSING]);
            runtimeOf.mockClear();
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({ name: slot.reloadName, reload: async () => undefined })));
            await plan.find((step) => step.name === 'layouts')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(runtimeOf.mock.calls.map(([type]) => type)).toEqual(['layout']);
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
            runtimeOf.mockRestore();
        }
    });

    it('holds the built-in types: Dashboard, resolvable and cached, written by ensureDashboard / removeDashboard, captured after the displays, reloaded in its own slot', async () => {
        const MISSING = `Dashboard.${HEX.replace('6', '7')}`;
        expect(registry.get('dashboard')).toBe(dashboardConfigType);
        expect(registry.byPrefix(`Dashboard.${HEX}`)).toBe(dashboardConfigType);
        expect(registry.byPrefixIgnoringCase(`dashboard.${HEX}`)).toBe(dashboardConfigType);
        expect(registry.operationFor('ensureDashboard')).toEqual({ descriptor: dashboardConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeDashboard')).toEqual({ descriptor: dashboardConfigType, verb: 'remove' });
        expect(dashboardConfigType).toMatchObject({
            type: 'dashboard', prefix: 'Dashboard', linkable: true, cache: true, capture: { order: 70 }, resolverNoun: 'dashboard',
            lifecycle: { slot: 'dashboard' }, persistence: { kind: 'migration', identity: ['name'], remove: 'soft', changeKind: 'keys' },
        });
        expect(registry.byPrefix(`Dashboard.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`Dashboard.${HEX}`)?.cache).toBe(true);
        expect(registry.nameParamOf('dashboard')).toBe('name');
        expect(registry.isNamedGlobally('dashboard')).toBe(false);
        // Looked up in DashboardService's loaded dashboards; its slot reloads through DashboardService, not the step handed for it.
        const dashboard = { _hid: `Dashboard.${HEX}` } as unknown as ReturnType<DashboardService['getDashboardById']>;
        const lookup = jest.spyOn(DashboardService.getInstance(), 'getDashboardById').mockImplementation((hid) => (hid === `Dashboard.${HEX}` ? dashboard : undefined));
        const reload = jest.spyOn(DashboardService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            expect(await registry.resolve(`Dashboard.${HEX}`)).toBe(dashboard);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`Dashboard.${HEX}`, MISSING]);
            const handedDashboards = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'dashboards' ? handedDashboards : async () => undefined,
            })));
            await plan.find((step) => step.name === 'dashboards')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedDashboards).not.toHaveBeenCalled();
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
        }
    });

    it('holds the built-in types: Persona, resolvable and cached, written by ensurePersona / removePersona, captured after the menus, reloaded in its own slot', async () => {
        const MISSING = `Persona.${HEX.replace('6', '7')}`;
        expect(registry.get('persona')).toBe(personaConfigType);
        expect(registry.byPrefix(`Persona.${HEX}`)).toBe(personaConfigType);
        expect(registry.byPrefixIgnoringCase(`persona.${HEX}`)).toBe(personaConfigType);
        expect(registry.operationFor('ensurePersona')).toEqual({ descriptor: personaConfigType, verb: 'ensure' });
        expect(registry.operationFor('removePersona')).toEqual({ descriptor: personaConfigType, verb: 'remove' });
        expect(personaConfigType).toMatchObject({
            type: 'persona', prefix: 'Persona', linkable: true, cache: true, capture: { order: 90 }, resolverNoun: 'persona',
            lifecycle: { slot: 'persona' }, persistence: { kind: 'migration', identity: ['name'], remove: 'soft', changeKind: 'keys' },
        });
        expect(registry.byPrefix(`Persona.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`Persona.${HEX}`)?.cache).toBe(true);
        expect(registry.nameParamOf('persona')).toBe('name');
        expect(registry.isNamedGlobally('persona')).toBe(false);
        // Looked up in PersonaService's loaded personas; its slot reloads through PersonaService, not the step handed for it.
        const persona = { _hid: `Persona.${HEX}` } as unknown as ReturnType<PersonaService['getPersonaById']>;
        const lookup = jest.spyOn(PersonaService.getInstance(), 'getPersonaById').mockImplementation((hid) => (hid === `Persona.${HEX}` ? persona : undefined));
        const reload = jest.spyOn(PersonaService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            expect(await registry.resolve(`Persona.${HEX}`)).toBe(persona);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`Persona.${HEX}`, MISSING]);
            const handedPersonas = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'personas' ? handedPersonas : async () => undefined,
            })));
            await plan.find((step) => step.name === 'personas')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedPersonas).not.toHaveBeenCalled();
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
        }
    });

    it('holds the built-in types: FieldWidget, resolvable and cached, written by ensureFieldWidget / removeFieldWidget, captured after the personas, reloaded in its own slot', async () => {
        const MISSING = `FieldWidget.${HEX.replace('6', '7')}`;
        expect(registry.get('fieldWidget')).toBe(fieldWidgetConfigType);
        expect(registry.byPrefix(`FieldWidget.${HEX}`)).toBe(fieldWidgetConfigType);
        expect(registry.byPrefixIgnoringCase(`fieldwidget.${HEX}`)).toBe(fieldWidgetConfigType);
        expect(registry.byPrefix(`FieldWidgetType.${HEX}`)).not.toBe(fieldWidgetConfigType);
        expect(registry.operationFor('ensureFieldWidget')).toEqual({ descriptor: fieldWidgetConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeFieldWidget')).toEqual({ descriptor: fieldWidgetConfigType, verb: 'remove' });
        expect(fieldWidgetConfigType).toMatchObject({
            type: 'fieldWidget', prefix: 'FieldWidget', linkable: true, cache: true, capture: { order: 100 }, resolverNoun: 'fieldWidget',
            lifecycle: { slot: 'fieldWidget' }, persistence: { kind: 'migration', identity: ['name'], remove: 'soft', changeKind: 'keys' },
        });
        expect(registry.byPrefix(`FieldWidget.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`FieldWidget.${HEX}`)?.cache).toBe(true);
        expect(registry.nameParamOf('fieldWidget')).toBe('name');
        expect(registry.isNamedGlobally('fieldWidget')).toBe(false);
        // Looked up in FieldWidgetService's loaded widgets; its slot reloads through FieldWidgetService, not the step handed for it.
        const widget = { _hid: `FieldWidget.${HEX}` } as unknown as ReturnType<FieldWidgetService['getFieldWidgetById']>;
        const lookup = jest.spyOn(FieldWidgetService.getInstance(), 'getFieldWidgetById').mockImplementation((hid) => (hid === `FieldWidget.${HEX}` ? widget : undefined));
        const reload = jest.spyOn(FieldWidgetService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            expect(await registry.resolve(`FieldWidget.${HEX}`)).toBe(widget);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`FieldWidget.${HEX}`, MISSING]);
            const handedFieldWidgets = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'field widgets' ? handedFieldWidgets : async () => undefined,
            })));
            await plan.find((step) => step.name === 'field widgets')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedFieldWidgets).not.toHaveBeenCalled();
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
        }
    });

    it('holds the built-in types: Display, resolvable and cached, written by ensureDisplay / removeDisplay, captured after the forms, reloaded in its own slot', async () => {
        const MISSING = `Display.${HEX.replace('6', '7')}`;
        expect(registry.get('display')).toBe(displayConfigType);
        expect(registry.byPrefix(`Display.${HEX}`)).toBe(displayConfigType);
        expect(registry.byPrefixIgnoringCase(`display.${HEX}`)).toBe(displayConfigType);
        expect(registry.operationFor('ensureDisplay')).toEqual({ descriptor: displayConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeDisplay')).toEqual({ descriptor: displayConfigType, verb: 'remove' });
        expect(displayConfigType).toMatchObject({
            type: 'display', prefix: 'Display', linkable: true, cache: true, capture: { order: 60 }, resolverNoun: 'display',
            lifecycle: { slot: 'display' }, persistence: { kind: 'migration', identity: ['name'], remove: 'soft', changeKind: 'keys' },
        });
        expect(registry.byPrefix(`Display.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`Display.${HEX}`)?.cache).toBe(true);
        expect(registry.nameParamOf('display')).toBe('name');
        expect(registry.isNamedGlobally('display')).toBe(false);
        // A designer save sends its menu actions item by item as strings.
        const menu = new HerpId('Menu.6ae0c0360d9019a408145560');
        const values = { _hid: `Display.${HEX}`, bundle: 'Bundle.6ae0c02263af6111bc32e306', name: 'parcel', label: 'Parcel', actions: [menu, null] } as unknown as IValues;
        expect(registry.toParams('display', values, 'safety').actions).toStrictEqual([String(menu), undefined]);
        // Looked up in DisplayService's loaded displays; its slot reloads through DisplayService, not the step handed for it.
        const display = { _hid: `Display.${HEX}` } as unknown as ReturnType<DisplayService['getDisplayById']>;
        const lookup = jest.spyOn(DisplayService.getInstance(), 'getDisplayById').mockImplementation((hid) => (hid === `Display.${HEX}` ? display : undefined));
        const reload = jest.spyOn(DisplayService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            expect(await registry.resolve(`Display.${HEX}`)).toBe(display);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`Display.${HEX}`, MISSING]);
            const handedDisplays = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'displays' ? handedDisplays : async () => undefined,
            })));
            await plan.find((step) => step.name === 'displays')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedDisplays).not.toHaveBeenCalled();
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
        }
    });

    it('holds the built-in types: Form, resolvable and cached, written by ensureForm / removeForm, captured after the views, reloaded in its own slot', async () => {
        const MISSING = `Form.${HEX.replace('6', '7')}`;
        expect(registry.get('form')).toBe(formConfigType);
        expect(registry.byPrefix(`Form.${HEX}`)).toBe(formConfigType);
        expect(registry.byPrefixIgnoringCase(`form.${HEX}`)).toBe(formConfigType);
        expect(registry.operationFor('ensureForm')).toEqual({ descriptor: formConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeForm')).toEqual({ descriptor: formConfigType, verb: 'remove' });
        expect(formConfigType).toMatchObject({
            type: 'form', prefix: 'Form', linkable: true, cache: true, capture: { order: 50 }, resolverNoun: 'form',
            lifecycle: { slot: 'form' }, persistence: { kind: 'migration', identity: ['name'], remove: 'soft', changeKind: 'keys' },
        });
        expect(registry.byPrefix(`Form.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`Form.${HEX}`)?.cache).toBe(true);
        expect(registry.nameParamOf('form')).toBe('name');
        expect(registry.isNamedGlobally('form')).toBe(false);
        // A designer save sends its menu actions item by item as strings, its action layout as it is.
        const menu = new HerpId('Menu.6ae0c0360d9019a408145560');
        const actionLayout = ['save', String(menu)];
        const values = {
            _hid: `Form.${HEX}`, bundle: 'Bundle.6ae0c02263af6111bc32e306', name: 'parcel', label: 'Parcel', actions: [menu, null], actionLayout,
        } as unknown as IValues;
        const params = registry.toParams('form', values, 'safety');
        expect(params.actions).toStrictEqual([String(menu), undefined]);
        expect(params.actionLayout).toBe(actionLayout);
        // Looked up in FormService's loaded forms; its slot reloads through FormService, not the step handed for it.
        const form = { _hid: `Form.${HEX}` } as unknown as ReturnType<FormService['getFormById']>;
        const lookup = jest.spyOn(FormService.getInstance(), 'getFormById').mockImplementation((hid) => (hid === `Form.${HEX}` ? form : undefined));
        const reload = jest.spyOn(FormService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            expect(await registry.resolve(`Form.${HEX}`)).toBe(form);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`Form.${HEX}`, MISSING]);
            const handedForms = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'forms' ? handedForms : async () => undefined,
            })));
            await plan.find((step) => step.name === 'forms')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedForms).not.toHaveBeenCalled();
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
        }
    });

    it('holds the built-in types: Layout, resolvable and cached, written by ensureLayout / removeLayout, captured before the embedded layouts, reloaded in its own slot', async () => {
        const MISSING = `Layout.${HEX.replace('6', '7')}`;
        expect(registry.get('layout')).toBe(layoutConfigType);
        expect(registry.byPrefix(`Layout.${HEX}`)).toBe(layoutConfigType);
        expect(registry.byPrefixIgnoringCase(`layout.${HEX}`)).toBe(layoutConfigType);
        expect(registry.byPrefix(`LayoutEmbedded.${HEX}`)).not.toBe(layoutConfigType);
        expect(registry.operationFor('ensureLayout')).toEqual({ descriptor: layoutConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeLayout')).toEqual({ descriptor: layoutConfigType, verb: 'remove' });
        expect(layoutConfigType).toMatchObject({
            type: 'layout', prefix: 'Layout', linkable: true, cache: true, capture: { order: 20 }, resolverNoun: 'layout',
            lifecycle: { slot: 'layout' }, persistence: { kind: 'migration', identity: ['name'], remove: 'unlink', changeKind: 'keys' },
        });
        expect(registry.byPrefix(`Layout.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`Layout.${HEX}`)?.cache).toBe(true);
        expect(registry.nameParamOf('layout')).toBe('name');
        expect(registry.isNamedGlobally('layout')).toBe(false);
        // A designer save sends the region tree as it is, and neither the template marker nor `deleted`.
        const root = { id: 'root', layout: 'stack', elements: [] };
        const values = { _hid: `Layout.${HEX}`, bundle: 'Bundle.6ae0c02263af6111bc32e306', name: 'parcel', label: 'Parcel', root, template: true, deleted: true } as unknown as IValues;
        const params = registry.toParams('layout', values, 'safety');
        expect(params.root).toBe(root);
        expect(Object.keys(params)).toEqual(['_hid', 'name', 'bundle', 'bundleHid', 'label', 'root', 'sidebarRail']);
        // Looked up in LayoutService's loaded layouts; its slot reloads through LayoutService, not the step handed for it.
        const layout = { _hid: `Layout.${HEX}` } as unknown as ReturnType<LayoutService['getLayoutById']>;
        const lookup = jest.spyOn(LayoutService.getInstance(), 'getLayoutById').mockImplementation((hid) => (hid === `Layout.${HEX}` ? layout : undefined));
        const reload = jest.spyOn(LayoutService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            expect(await registry.resolve(`Layout.${HEX}`)).toBe(layout);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`Layout.${HEX}`, MISSING]);
            const handedLayouts = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'layouts' ? handedLayouts : async () => undefined,
            })));
            await plan.find((step) => step.name === 'layouts')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedLayouts).not.toHaveBeenCalled();
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
        }
    });

    it('holds the built-in types: AssetType, resolvable and cached, written by ensureAssetType / removeAssetType, a create in its own order and with `deleted`, reloaded in its own slot', async () => {
        const MISSING = `AssetType.${HEX.replace('6', '7')}`;
        expect(registry.get('assetType')).toBe(assetTypeConfigType);
        expect(registry.byPrefix(`AssetType.${HEX}`)).toBe(assetTypeConfigType);
        expect(registry.byPrefixIgnoringCase(`assettype.${HEX}`)).toBe(assetTypeConfigType);
        expect(registry.operationFor('ensureAssetType')).toEqual({ descriptor: assetTypeConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeAssetType')).toEqual({ descriptor: assetTypeConfigType, verb: 'remove' });
        expect(assetTypeConfigType).toMatchObject({
            type: 'assetType', prefix: 'AssetType', linkable: true, cache: true, capture: { order: 110 }, resolverNoun: 'assetType',
            lifecycle: { slot: 'assetType' },
            persistence: {
                kind: 'migration', identity: ['name'], remove: 'soft', changeKind: 'keys',
                createOrder: ['description', 'allowed', 'fields', 'viewer', 'previewService', 'constraints', 'versioning', 'deleted'],
            },
        });
        expect(registry.byPrefix(`AssetType.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`AssetType.${HEX}`)?.cache).toBe(true);
        expect(registry.nameParamOf('assetType')).toBe('name');
        expect(registry.isNamedGlobally('assetType')).toBe(false);
        // Looked up in AssetTypeService's loaded types; its slot reloads through AssetTypeService, not the step handed for it.
        const assetType = { _hid: `AssetType.${HEX}` } as unknown as ReturnType<AssetTypeService['getAssetTypeById']>;
        const lookup = jest.spyOn(AssetTypeService.getInstance(), 'getAssetTypeById').mockImplementation((hid) => (hid === `AssetType.${HEX}` ? assetType : undefined));
        const reload = jest.spyOn(AssetTypeService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            expect(await registry.resolve(`AssetType.${HEX}`)).toBe(assetType);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`AssetType.${HEX}`, MISSING]);
            const handedAssetTypes = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'asset types' ? handedAssetTypes : async () => undefined,
            })));
            await plan.find((step) => step.name === 'asset types')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedAssetTypes).not.toHaveBeenCalled();
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
        }
    });

    it('holds the built-in types: FieldWidgetType, resolvable and cached, written by ensureFieldWidgetType / removeFieldWidgetType, a remove unlinking its file, captured first, reloaded in its own slot', async () => {
        const MISSING = `FieldWidgetType.${HEX.replace('6', '7')}`;
        expect(registry.get('fieldWidgetType')).toBe(fieldWidgetTypeConfigType);
        expect(registry.byPrefix(`FieldWidgetType.${HEX}`)).toBe(fieldWidgetTypeConfigType);
        expect(registry.byPrefixIgnoringCase(`fieldwidgettype.${HEX}`)).toBe(fieldWidgetTypeConfigType);
        expect(registry.byPrefix(`FieldWidget.${HEX}`)).toBe(fieldWidgetConfigType);
        expect(registry.operationFor('ensureFieldWidgetType')).toEqual({ descriptor: fieldWidgetTypeConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeFieldWidgetType')).toEqual({ descriptor: fieldWidgetTypeConfigType, verb: 'remove' });
        expect(fieldWidgetTypeConfigType).toMatchObject({
            type: 'fieldWidgetType', prefix: 'FieldWidgetType', linkable: true, cache: true, capture: { order: 10 }, resolverNoun: 'fieldWidgetType',
            lifecycle: { slot: 'fieldWidgetType' }, persistence: { kind: 'migration', identity: ['name'], remove: 'unlink', changeKind: 'keys' },
        });
        expect(registry.byPrefix(`FieldWidgetType.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`FieldWidgetType.${HEX}`)?.cache).toBe(true);
        expect(registry.nameParamOf('fieldWidgetType')).toBe('name');
        expect(registry.isNamedGlobally('fieldWidgetType')).toBe(false);
        // Looked up in FieldWidgetTypeService; its slot reloads through FieldWidgetTypeService, not the step handed for it.
        const widgetType = { _hid: `FieldWidgetType.${HEX}` } as unknown as ReturnType<FieldWidgetTypeService['getFieldWidgetTypeById']>;
        // The service builds its code types when it is created, which takes a booted system: a stand-in instead.
        const service = {
            getFieldWidgetTypeById: jest.fn((hid: string) => (hid === `FieldWidgetType.${HEX}` ? widgetType : undefined)),
            reload: jest.fn(async () => undefined),
        };
        const getInstance = jest.spyOn(FieldWidgetTypeService, 'getInstance').mockReturnValue(service as unknown as FieldWidgetTypeService);
        try {
            expect(await registry.resolve(`FieldWidgetType.${HEX}`)).toBe(widgetType);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(service.getFieldWidgetTypeById.mock.calls.map(([hid]) => hid)).toEqual([`FieldWidgetType.${HEX}`, MISSING]);
            const handedWidgetTypes = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'widget types' ? handedWidgetTypes : async () => undefined,
            })));
            await plan.find((step) => step.name === 'widget types')?.reload();
            expect(service.reload).toHaveBeenCalledTimes(1);
            expect(handedWidgetTypes).not.toHaveBeenCalled();
        } finally {
            getInstance.mockRestore();
        }
    });

    it('holds the built-in types: Workflow, resolvable and cached, written by ensureWorkflow / removeWorkflow with clear-aware change detection, captured before the counters, reloaded in its own slot', async () => {
        const MISSING = `Workflow.${HEX.replace('6', '7')}`;
        expect(registry.get('workflow')).toBe(workflowConfigType);
        expect(registry.byPrefix(`Workflow.${HEX}`)).toBe(workflowConfigType);
        expect(registry.byPrefixIgnoringCase(`workflow.${HEX}`)).toBe(workflowConfigType);
        expect(registry.operationFor('ensureWorkflow')).toEqual({ descriptor: workflowConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeWorkflow')).toEqual({ descriptor: workflowConfigType, verb: 'remove' });
        expect(workflowConfigType).toMatchObject({
            type: 'workflow', prefix: 'Workflow', linkable: true, cache: true, capture: { order: 130 }, resolverNoun: 'workflow',
            lifecycle: { slot: 'workflow' }, persistence: { kind: 'migration', identity: ['name'], remove: 'soft', changeKind: 'clearAware' },
        });
        expect(registry.byPrefix(`Workflow.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`Workflow.${HEX}`)?.cache).toBe(true);
        expect(registry.nameParamOf('workflow')).toBe('name');
        expect(registry.isNamedGlobally('workflow')).toBe(false);
        // A designer save sends the run-as user as a string and the graph as it is, and never `deleted`.
        const nodes = [{ id: 'start', nodeType: 'NodeTypeMeta.60bd8989fbb09614608860b6' }];
        const runAs = { toString: () => `Content__system__users.${HEX}` };
        const values = { _hid: `Workflow.${HEX}`, bundle: 'Bundle.6ae0c02263af6111bc32e306', name: 'notify', label: 'Notify', runAs, nodes, deleted: true } as unknown as IValues;
        const params = registry.toParams('workflow', values, 'safety');
        expect(params.runAs).toBe(`Content__system__users.${HEX}`);
        expect(params.nodes).toBe(nodes);
        expect(Object.keys(params)).toEqual(['_hid', 'name', 'bundle', 'bundleHid', 'label', 'description', 'icon', 'debug', 'disabled', 'cancellable', 'concurrency', 'priority', 'timeout', 'runAs', 'nodes', 'edges']);
        // Looked up in WorkflowConfigService's loaded workflows; its slot reloads through the service, not the step handed for it.
        const workflow = { _hid: `Workflow.${HEX}` } as unknown as ReturnType<WorkflowConfigService['getWorkflowById']>;
        const lookup = jest.spyOn(WorkflowConfigService.getInstance(), 'getWorkflowById').mockImplementation((hid) => (hid === `Workflow.${HEX}` ? workflow : undefined));
        const reload = jest.spyOn(WorkflowConfigService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            expect(await registry.resolve(`Workflow.${HEX}`)).toBe(workflow);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`Workflow.${HEX}`, MISSING]);
            const handedWorkflows = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'workflows' ? handedWorkflows : async () => undefined,
            })));
            await plan.find((step) => step.name === 'workflows')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedWorkflows).not.toHaveBeenCalled();
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
        }
    });

    it('holds the built-in types: Translation, found by its language and written through hooks, not resolvable, captured last, reloaded in its own slot', async () => {
        expect(registry.get('translation')).toBe(translationConfigType);
        expect(registry.byPrefix(`Translation.${HEX}`)).toBe(translationConfigType);
        expect(registry.byPrefixIgnoringCase(`translation.${HEX}`)).toBe(translationConfigType);
        expect(registry.operationFor('ensureTranslation')).toEqual({ descriptor: translationConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeTranslation')).toEqual({ descriptor: translationConfigType, verb: 'remove' });
        expect(translationConfigType).toMatchObject({
            type: 'translation', prefix: 'Translation', linkable: false, cache: true, capture: { order: 140 }, resolverNoun: 'translation',
            lifecycle: { slot: 'translation' },
            persistence: { kind: 'migration', identity: ['language'], writeIdentifiers: ['language', 'type'], keys: [{ key: 'strings' }], remove: 'soft', changeKind: 'keys' },
        });
        expect(await translationConfigType.schema()).toBe(TranslationSchema);
        // Named by its language, filed at its bundle's root.
        expect(registry.nameParamOf('translation')).toBe('language');
        expect(registry.isNamedGlobally('translation')).toBe(false);
        expect(createdFilePath(translationConfigType, { bundle: 'safety', language: 'de' })).toBe('safety/translation.safety.de.yml');
        // Not resolvable: a hid is never asked for, and its slot reloads through the service, not the step handed for it.
        expect(registry.byPrefix(`Translation.${HEX}`)?.linkable).toBe(false);
        expect(registry.byPrefix(`Translation.${HEX}`)?.cache).toBe(true);
        expect(await registry.resolve(`Translation.${HEX}`)).toBeUndefined();
        expect(await (await registry.runtimeOf('translation')).getById(`Translation.${HEX}`)).toBeUndefined();
        const reload = jest.spyOn(TranslationService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            const handedTranslations = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'translations' ? handedTranslations : async () => undefined,
            })));
            await plan.find((step) => step.name === 'translations')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedTranslations).not.toHaveBeenCalled();
        } finally {
            reload.mockRestore();
        }
    });

    it('holds the built-in types: List, without a writer: no migration action, no capture, not resolvable, its slot never reloaded', async () => {
        expect(registry.get('list')).toBe(listConfigType);
        expect(registry.byPrefix(`List.${HEX}`)).toBe(listConfigType);
        expect(registry.byPrefixIgnoringCase(`list.${HEX}`)).toBe(listConfigType);
        expect(listConfigType).toMatchObject({
            type: 'list', prefix: 'List', linkable: false, cache: true, capture: 'unmapped', resolverNoun: 'list',
            lifecycle: { slot: 'list' }, persistence: { kind: 'none' },
        });
        expect(await listConfigType.schema()).toBe(ListSchema);
        // No writer: it claims no action, names no document, and is no DAO type either.
        expect(registry.operationFor('ensureList')).toBeUndefined();
        expect(registry.operationFor('removeList')).toBeUndefined();
        expect(registry.nameParamOf('list')).toBeUndefined();
        expect(registry.isNamedGlobally('list')).toBe(false);
        expect(() => registry.store('list')).toThrow('ConfigTypeRegistry: config type "list" is not persisted through the DAO');
        // Neither emitted nor skipped: a capture of a bundle holding a list throws.
        expect(registry.captureEntries().map(({ type }) => type)).not.toContain('list');
        expect(registry.notCapturedTypes().has('list')).toBe(false);
        // Not resolvable: a hid is never asked for.
        expect(registry.byPrefix(`List.${HEX}`)?.linkable).toBe(false);
        expect(registry.byPrefix(`List.${HEX}`)?.cache).toBe(true);
        expect(await registry.resolve(`List.${HEX}`)).toBeUndefined();
        // Booted by its explicit line and never reloaded: the runtime offers the lookup alone, and the plan has no list step.
        const runtime = await registry.runtimeOf('list');
        expect(Object.keys(runtime)).toEqual(['getById']);
        expect(await runtime.getById(`List.${HEX}`)).toBeUndefined();
        expect(reloadSlots().map((slot) => slot.slot)).not.toContain('list');
    });

    it('holds the built-in types: App, written by persistApp through the DAO, resolvable and cached unlike the documents beside it, never captured, its slot never reloaded', async () => {
        const MISSING = `App.${HEX.replace('6', '7')}`;
        expect(registry.get('app')).toBe(appConfigType);
        expect(registry.byPrefix(`App.${HEX}`)).toBe(appConfigType);
        expect(registry.byPrefixIgnoringCase(`app.${HEX}`)).toBe(appConfigType);
        expect(appConfigType).toMatchObject({
            type: 'app', prefix: 'App', linkable: true, cache: true, capture: 'never', resolverNoun: 'app',
            lifecycle: { slot: 'app' }, persistence: { kind: 'dao', read: 'substituted' },
        });
        expect(await appConfigType.schema()).toBe(AppSchema);
        // Past MigrationService: it claims no action, and its store is the row's folder.
        expect(registry.operationFor('ensureApp')).toBeUndefined();
        expect(registry.operationFor('removeApp')).toBeUndefined();
        expect(registry.nameParamOf('app')).toBeUndefined();
        expect(registry.isNamedGlobally('app')).toBe(false);
        expect(registry.store('app')).toMatchObject({ directory: 'system/apps', read: 'substituted' });
        // Skipped by a capture, never emitted.
        expect(registry.captureEntries().map(({ type }) => type)).not.toContain('app');
        expect(registry.notCapturedTypes().has('app')).toBe(true);
        // Resolvable and cached: its owner answers with the record AppService holds.
        expect(registry.byPrefix(`App.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`App.${HEX}`)?.cache).toBe(true);
        const app = { _hid: `App.${HEX}` } as unknown as ReturnType<AppService['getAppById']>;
        const lookup = jest.spyOn(AppService.getInstance(), 'getAppById').mockImplementation((hid) => (hid === `App.${HEX}` ? app : undefined));
        try {
            expect(await registry.resolve(`App.${HEX}`)).toBe(app);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`App.${HEX}`, MISSING]);
            // Booted by its explicit line and never reloaded: the runtime offers the lookup alone, and the plan has no app step.
            expect(Object.keys(await registry.runtimeOf('app'))).toEqual(['getById']);
            expect(reloadSlots().map((slot) => slot.slot)).not.toContain('app');
        } finally {
            lookup.mockRestore();
        }
    });

    it('holds the built-in types: Bundle, found by its name alone and written through hooks, resolvable and cached, emitted by a capture step of its own, reloaded in its own slot', async () => {
        const MISSING = `Bundle.${HEX.replace('6', '7')}`;
        expect(registry.get('bundle')).toBe(bundleConfigType);
        expect(registry.byPrefix(`Bundle.${HEX}`)).toBe(bundleConfigType);
        expect(registry.byPrefixIgnoringCase(`bundle.${HEX}`)).toBe(bundleConfigType);
        expect(registry.operationFor('ensureBundle')).toEqual({ descriptor: bundleConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeBundle')).toEqual({ descriptor: bundleConfigType, verb: 'remove' });
        expect(bundleConfigType).toMatchObject({
            type: 'bundle', prefix: 'Bundle', linkable: true, cache: true, capture: 'special', resolverNoun: 'bundle',
            lifecycle: { slot: 'bundle' },
            persistence: {
                kind: 'migration', identity: ['name'], writeIdentifiers: ['_hid', 'type'],
                keys: [{ key: 'description' }, { key: 'icon' }, { key: 'color' }, { key: 'requires', param: false }], remove: 'unlink', changeKind: 'keys',
            },
        });
        expect(await bundleConfigType.schema()).toBe(BundleSchema);
        expect(registry.nameParamOf('bundle')).toBe('name');
        expect(registry.isNamedGlobally('bundle')).toBe(false);
        // Neither placed among the document types nor skipped: the capture's first step emits it.
        expect(registry.captureEntries().map(({ type }) => type)).not.toContain('bundle');
        expect(registry.notCapturedTypes().has('bundle')).toBe(false);
        // Resolvable and cached. Its owner answers.
        expect(registry.byPrefix(`Bundle.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`Bundle.${HEX}`)?.cache).toBe(true);
        const bundle = { _hid: `Bundle.${HEX}` } as unknown as ReturnType<BundleService['getBundleById']>;
        const lookup = jest.spyOn(BundleService.getInstance(), 'getBundleById').mockImplementation((hid) => (hid === `Bundle.${HEX}` ? bundle : undefined));
        const reload = jest.spyOn(BundleService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            expect(await registry.resolve(`Bundle.${HEX}`)).toBe(bundle);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`Bundle.${HEX}`, MISSING]);
            // Its slot reloads through the service, not the step handed for it.
            const handedBundles = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'bundles' ? handedBundles : async () => undefined,
            })));
            await plan.find((step) => step.name === 'bundles')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedBundles).not.toHaveBeenCalled();
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
        }
    });

    it('holds the built-in types: Feature, written by the generic operations into a folder of its own, resolvable by server code only and never cached, the first document type of a capture, reloaded in its own slot', async () => {
        const MISSING = `Feature.${HEX.replace('6', '7')}`;
        expect(registry.get('feature')).toBe(featureConfigType);
        expect(registry.byPrefix(`Feature.${HEX}`)).toBe(featureConfigType);
        expect(registry.operationFor('ensureFeature')).toEqual({ descriptor: featureConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeFeature')).toEqual({ descriptor: featureConfigType, verb: 'remove' });
        expect(featureConfigType).toMatchObject({
            type: 'feature', prefix: 'Feature', linkable: 'server', cache: false, capture: { order: 5 }, resolverNoun: 'feature',
            lifecycle: { slot: 'feature' },
            persistence: {
                // Written back by its bundle too: a feature name is unique only within its bundle.
                kind: 'migration', identity: ['name'], writeIdentifiers: ['bundle', 'name', 'type'],
                keys: [{ key: 'description' }, { key: 'enabledByDefault' }, { key: 'requires' }], remove: 'unlink', changeKind: 'clearAware',
            },
        });
        // No hooks: the generic operations write it.
        expect(featureConfigType.persistence.kind === 'migration' && featureConfigType.persistence.hooks).toBeUndefined();
        expect(await featureConfigType.schema?.()).toBe(FeatureSchema);
        expect(registry.nameParamOf('feature')).toBe('name');
        expect(registry.isNamedGlobally('feature')).toBe(false);
        // A new feature lies in a folder of its own, where the documents that belong to it are filed too.
        expect(createdFilePath(featureConfigType, { name: 'supplierData', bundle: 'parcels' })).toBe('parcels/features/supplierData/supplierData.feature.yml');
        // What belongs to a feature names it, so a capture emits the feature before every other document type.
        expect(registry.captureEntries()[0]).toEqual({ type: 'feature', action: 'ensureFeature', order: 5 });
        expect(registry.notCapturedTypes().has('feature')).toBe(false);
        // Resolvable by server code only and never cached. Its owner answers.
        const feature = { _hid: `Feature.${HEX}` } as unknown as ReturnType<FeatureService['getFeatureById']>;
        const lookup = jest.spyOn(FeatureService.getInstance(), 'getFeatureById').mockImplementation((hid) => (hid === `Feature.${HEX}` ? feature : undefined));
        const reload = jest.spyOn(FeatureService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            expect(await registry.resolve(`Feature.${HEX}`)).toBe(feature);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`Feature.${HEX}`, MISSING]);
            // Its slot reloads through the service, right after the bundles and before the entities.
            const slots = reloadSlots().map((slot) => slot.slot);
            expect(slots.slice(slots.indexOf('bundle'), slots.indexOf('bundle') + 3)).toEqual(['bundle', 'feature', 'entity']);
            const handedFeatures = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'features' ? handedFeatures : async () => undefined,
            })));
            await plan.find((step) => step.name === 'features')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedFeatures).not.toHaveBeenCalled();
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
        }
    });

    it('holds the built-in types: Entity, found by its name within its bundle and written through hooks, resolvable and cached, emitted by capture steps of its own, reloaded in its own slot', async () => {
        const MISSING = `Entity.${HEX.replace('6', '7')}`;
        expect(registry.get('entity')).toBe(entityConfigType);
        expect(registry.byPrefix(`Entity.${HEX}`)).toBe(entityConfigType);
        expect(registry.byPrefixIgnoringCase(`entity.${HEX}`)).toBe(entityConfigType);
        expect(registry.operationFor('ensureEntity')).toEqual({ descriptor: entityConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeEntity')).toEqual({ descriptor: entityConfigType, verb: 'remove' });
        // The instructions stay the adapter's methods, by name.
        expect(registry.operationFor('createEntity')).toBeUndefined();
        expect(registry.operationFor('renameEntity')).toBeUndefined();
        expect(entityConfigType).toMatchObject({
            type: 'entity', prefix: 'Entity', linkable: true, cache: true, capture: 'special', resolverNoun: 'entity',
            lifecycle: { slot: 'entity' },
            persistence: { kind: 'migration', identity: ['name'], writeIdentifiers: ['bundle', 'name', 'type'], remove: 'unlink', changeKind: 'keys' },
        });
        // The key rules state what its writer persists: the writer's list without the label, and never `fields`.
        const { persistence } = entityConfigType;
        expect(persistence.kind === 'migration' ? persistence.keys.map(({ key }) => key) : []).toEqual(ENTITY_KEYS.filter((key) => key !== 'label'));
        expect(await entityConfigType.schema()).toBe(EntitySchema);
        expect(registry.nameParamOf('entity')).toBe('name');
        expect(registry.isNamedGlobally('entity')).toBe(false);
        // Neither placed among the document types nor skipped: the capture's own steps emit it.
        expect(registry.captureEntries().map(({ type }) => type)).not.toContain('entity');
        expect(registry.notCapturedTypes().has('entity')).toBe(false);
        // Resolvable and cached. Its owner answers.
        expect(registry.byPrefix(`Entity.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`Entity.${HEX}`)?.cache).toBe(true);
        const entity = { _hid: `Entity.${HEX}` } as unknown as ReturnType<EntityService['getEntityById']>;
        const lookup = jest.spyOn(EntityService.getInstance(), 'getEntityById').mockImplementation((hid) => (hid === `Entity.${HEX}` ? entity : undefined));
        const reload = jest.spyOn(EntityService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            expect(await registry.resolve(`Entity.${HEX}`)).toBe(entity);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([`Entity.${HEX}`, MISSING]);
            // Its slot reloads through the service, not the step handed for it.
            const handedEntities = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'entities' ? handedEntities : async () => undefined,
            })));
            await plan.find((step) => step.name === 'entities')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedEntities).not.toHaveBeenCalled();
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
        }
    });

    it('holds the built-in types: Field, a prefix family without a schema of its own, written through hooks, resolvable and cached by its members, emitted by capture steps of its own, reloaded in its own slot', async () => {
        const HID = `Field__string.${HEX}`;
        const MISSING = `Field__string.${HEX.replace('6', '7')}`;
        expect(registry.get('field')).toBe(fieldConfigType);
        // Found by a member as written; the bare prefix names no document, in any letter case.
        expect(registry.byPrefix(HID)).toBe(fieldConfigType);
        expect(registry.byPrefix(`Field__number.${HEX}`)).toBe(fieldConfigType);
        expect(registry.byPrefixIgnoringCase(HID)).toBe(fieldConfigType);
        expect(registry.byPrefix(`Field.${HEX}`)).toBeUndefined();
        expect(registry.byPrefixIgnoringCase(`field.${HEX}`)).toBeUndefined();
        expect(registry.byPrefixIgnoringCase(`field__string.${HEX}`)).toBeUndefined();
        expect(registry.operationFor('ensureField')).toEqual({ descriptor: fieldConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeField')).toEqual({ descriptor: fieldConfigType, verb: 'remove' });
        // The instructions stay the adapter's methods, by name.
        for (const action of ['ensureFieldInEntity', 'addField', 'renameField', 'changeFieldType', 'setDefault']) {
            expect(registry.operationFor(action)).toBeUndefined();
        }
        expect(fieldConfigType).toMatchObject({
            type: 'field', prefix: 'Field', prefixFamily: true, linkable: true, cache: true, capture: 'special', resolverNoun: 'field',
            lifecycle: { slot: 'field' },
            persistence: { kind: 'migration', identity: ['name'], writeIdentifiers: ['_hid', 'type'], keys: [], remove: 'unlink', changeKind: 'keys' },
        });
        // No schema of its own, so nothing to have been asked for too early, and SchemaService keeps answering nothing.
        expect(fieldConfigType.schema).toBeUndefined();
        expect(registry.schemaClassOf('field')).toBeUndefined();
        expect(SchemaService.getInstance().getSchemaGeneric('field')).toBeUndefined();
        expect(registry.nameParamOf('field')).toBe('name');
        expect(registry.isNamedGlobally('field')).toBe(false);
        // Neither placed among the document types nor skipped: the capture's own steps emit it.
        expect(registry.captureEntries().map(({ type }) => type)).not.toContain('field');
        expect(registry.notCapturedTypes().has('field')).toBe(false);
        // Resolvable and cached. Its owner answers.
        expect(registry.byPrefix(HID)?.linkable).toBe(true);
        expect(registry.byPrefix(HID)?.cache).toBe(true);
        expect(registry.byPrefix(`Field.${HEX}`)?.linkable).toBeUndefined();
        const field = { _hid: HID } as unknown as ReturnType<FieldService['getFieldById']>;
        const lookup = jest.spyOn(FieldService.getInstance(), 'getFieldById').mockImplementation((hid) => (hid === HID ? field : undefined));
        const reload = jest.spyOn(FieldService.getInstance(), 'reload').mockResolvedValue(undefined);
        try {
            expect(await registry.resolve(HID)).toBe(field);
            expect(await registry.resolve(MISSING)).toBeUndefined();
            expect(lookup.mock.calls.map(([hid]) => hid)).toEqual([HID, MISSING]);
            // Its slot reloads through the service, not the step handed for it.
            const handedFields = jest.fn(async () => undefined);
            const plan = registry.reloadPlan(reloadSlots().map((slot) => ({
                name: slot.reloadName, reload: slot.reloadName === 'fields' ? handedFields : async () => undefined,
            })));
            await plan.find((step) => step.name === 'fields')?.reload();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(handedFields).not.toHaveBeenCalled();
        } finally {
            lookup.mockRestore();
            reload.mockRestore();
        }
    });

    it('holds a descriptor for every row of CONFIG_TYPES', () => {
        expect(registry.list().map(({ type }) => type).sort()).toEqual(CONFIG_TYPES.map(({ type }) => type).sort());
    });

    it('an unregistered type is unknown: no lookup, action, capture entry, schema, linkable flag or name param answers for it', () => {
        // Beside the built-in types: a type of no CONFIG_TYPES row.
        expect(registry.get('gizmo')).toBeUndefined();
        expect(registry.byPrefix(`Gizmo.${HEX}`)).toBeUndefined();
        expect(registry.byPrefixIgnoringCase(`gizmo.${HEX}`)).toBeUndefined();
        expect(registry.operationFor('ensureGizmo')).toBeUndefined();
        expect(registry.operationFor('removeGizmo')).toBeUndefined();
        expect(claimedActions(['gizmo'])).toEqual([]);
        expect(registry.captureEntries().filter(({ type }) => type === 'gizmo')).toEqual([]);
        expect(registry.notCapturedTypes().has('gizmo')).toBe(false);
        expect(registry.schemaClassOf('gizmo')).toBeUndefined();
        expect(registry.byPrefix(`Gizmo.${HEX}`)?.linkable).toBeUndefined();
        expect(registry.nameParamOf('gizmo')).toBeUndefined();
        expect(registry.isNamedGlobally('gizmo')).toBe(false);

        // Emptied, the built-in types are unknown the same way.
        registry.resetForTests([]);
        expect(registry.list()).toEqual([]);
        expect(registry.byPrefix(`Timeline.${HEX}`)).toBeUndefined();
        expect(registry.operationFor('ensureTimeline')).toBeUndefined();
        expect(claimedActions(CONFIG_TYPES.map(({ type }) => type))).toEqual([]);
        expect(registry.captureEntries()).toEqual([]);
        expect(registry.notCapturedTypes().size).toBe(0);
        expect(registry.schemaClassOf('timeline')).toBeUndefined();
        expect(registry.byPrefix(`Timeline.${HEX}`)?.linkable).toBeUndefined();
        expect(registry.nameParamOf('timeline')).toBeUndefined();
        expect(registry.operationFor('ensureCounter')).toBeUndefined();
        expect(registry.isNamedGlobally('counter')).toBe(false);
    });

    it('refuses a second descriptor for a type or a prefix', () => {
        registry.resetForTests([timelineConfigType]);
        expect(() => registry.register(timelineConfigType)).toThrow('config type "timeline" is registered twice');
        const samePrefix = { ...viewConfigType, type: 'feed', prefix: 'Timeline' } as IConfigTypeDescriptor;
        expect(() => registry.register(samePrefix)).toThrow('hid prefix "Timeline" is registered twice');
        const sameInAnotherCase = { ...viewConfigType, type: 'feed', prefix: 'TIMELINE' } as IConfigTypeDescriptor;
        expect(() => registry.register(sameInAnotherCase)).toThrow('hid prefix "TIMELINE" is registered twice');
        // A prefix family's bare prefix finds nothing, but it stays taken.
        registry.resetForTests([fieldFamily]);
        const familyPrefix = { ...viewConfigType, type: 'feed', prefix: 'FIELD' } as IConfigTypeDescriptor;
        expect(() => registry.register(familyPrefix)).toThrow('hid prefix "FIELD" is registered twice');
    });

    it('finds a plain prefix in any letter case for the Resolver, a family member only as written, a family\'s bare prefix in no letter case', () => {
        registry.resetForTests([timelineConfigType, layoutEmbeddedConfigType, fieldFamily]);
        expect(registry.byPrefixIgnoringCase(`Timeline.${HEX}`)).toBe(timelineConfigType);
        expect(registry.byPrefixIgnoringCase(`timeline.${HEX}`)).toBe(timelineConfigType);
        expect(registry.byPrefixIgnoringCase('LAYOUTEMBEDDED')).toBe(layoutEmbeddedConfigType);
        expect(registry.byPrefixIgnoringCase(`Field__string.${HEX}`)).toBe(fieldFamily);
        expect(registry.byPrefixIgnoringCase(`Field.${HEX}`)).toBeUndefined();
        expect(registry.byPrefixIgnoringCase(`field.${HEX}`)).toBeUndefined();
        expect(registry.byPrefixIgnoringCase(`FIELD.${HEX}`)).toBeUndefined();
        expect(registry.byPrefixIgnoringCase('field')).toBeUndefined();
        expect(registry.byPrefixIgnoringCase(`field__string.${HEX}`)).toBeUndefined();
        expect(registry.byPrefixIgnoringCase(`FIELD__string.${HEX}`)).toBeUndefined();
        expect(registry.byPrefix(`timeline.${HEX}`)).toBeUndefined();
        expect(registry.byPrefixIgnoringCase(`View.${HEX}`)).toBeUndefined();
        registry.resetForTests([]);
        expect(registry.byPrefixIgnoringCase(`timeline.${HEX}`)).toBeUndefined();
    });

    it('finds a type by name, by hid and by prefix — a prefix family by any member, and never by its bare prefix', () => {
        registry.resetForTests([timelineConfigType, layoutEmbeddedConfigType, fieldFamily]);
        expect(registry.get('timeline')).toBe(timelineConfigType);
        expect(registry.list()).toEqual([timelineConfigType, layoutEmbeddedConfigType, fieldFamily]);
        expect(registry.byPrefix(`Timeline.${HEX}`)).toBe(timelineConfigType);
        expect(registry.byPrefix('LayoutEmbedded')).toBe(layoutEmbeddedConfigType);
        expect(registry.byPrefix(`Field__string.${HEX}`)).toBe(fieldFamily);
        expect(registry.get('field')).toBe(fieldFamily);
        expect(registry.byPrefix('Field__')).toBe(fieldFamily);
        expect(registry.byPrefix(`Field.${HEX}`)).toBeUndefined();
        expect(registry.byPrefix('Field')).toBeUndefined();
        expect(registry.byPrefix(`field__string.${HEX}`)).toBeUndefined();
        expect(registry.byPrefix(`Timeline__x.${HEX}`)).toBeUndefined();
        expect(registry.byPrefix(`Layout.${HEX}`)).toBeUndefined();
        expect(registry.byPrefix('__x')).toBeUndefined();
    });

    it('reads a hid prefix and its family as its former local helpers did, a family by its members only', () => {
        registry.resetForTests([timelineConfigType, layoutEmbeddedConfigType, fieldFamily]);
        const plain = registry.list().filter((descriptor) => !descriptor.prefixFamily);
        const byPrefix = new Map(registry.list().map((descriptor) => [descriptor.prefix, descriptor]));
        const plainByPrefix = new Map(plain.map((descriptor) => [descriptor.prefix, descriptor]));
        const byLowerPrefix = new Map(plain.map((descriptor) => [descriptor.prefix.toLowerCase(), descriptor]));
        // The old byPrefix / byPrefixIgnoringCase, restated here. They match a plain prefix exactly.
        // The prefix ends at indexOf('.'), the family name at indexOf('__').
        const prefixBefore = (hidOrPrefix: string): string => {
            const dot = hidOrPrefix.indexOf('.');
            return dot < 0 ? hidOrPrefix : hidOrPrefix.slice(0, dot);
        };
        const before = (hidOrPrefix: string): IConfigTypeDescriptor | undefined => {
            const prefix = prefixBefore(hidOrPrefix);
            const exact = plainByPrefix.get(prefix);
            if (exact) {
                return exact;
            }
            const separator = prefix.indexOf('__');
            if (separator <= 0) {
                return undefined;
            }
            const family = byPrefix.get(prefix.slice(0, separator));
            return family?.prefixFamily ? family : undefined;
        };
        const values = [
            'Timeline', `Timeline.${HEX}`, 'timeline', `TIMELINE.${HEX}`, 'LayoutEmbedded', 'LayoutEmbedded__x', 'Timeline__x',
            'Field', `Field.${HEX}`, 'Field__string', `Field__string.${HEX}`, 'Field__', 'Field___x', 'field__x', `Field__a.b__c`,
            '_Field__x', '__x', '___', '__', '', '.', `.${HEX}`, `.Field__x`, 'Item.', 'a__b.c', 'View', `View.${HEX}`,
        ];
        const now = values.map((value) => [value, registry.byPrefix(value)?.type, registry.byPrefixIgnoringCase(value)?.type]);
        const then = values.map((value) => [value, before(value)?.type, (before(value) ?? byLowerPrefix.get(prefixBefore(value).toLowerCase()))?.type]);
        expect(now).toEqual(then);
        expect(now.filter(([, exact]) => exact !== undefined).length).toBe(8);
    });

    it('names every config type through lodash as its former local helpers did', () => {
        // The old first-letter helpers of ConfigTypeRegistry, defineConfigType, validateAppConfigurations,
        // SchemaService, the Resolver and configEvents, restated here.
        const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
        const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);
        const localeLowerFirst = (text: string): string => text.charAt(0).toLocaleLowerCase() + text.slice(1);
        const names = [...new Set([
            ...CONFIG_TYPES.flatMap((row) => [row.type, row.prefix]),
            ...BUILT_IN_CONFIG_TYPES.flatMap((descriptor) => [descriptor.type, descriptor.prefix]),
            '',
        ])];
        for (const name of names) {
            expect([name, _.upperFirst(name), _.lowerFirst(name), _.lowerFirst(name)]).toEqual([name, capitalize(name), lowerFirst(name), localeLowerFirst(name)]);
        }
        registry.resetForTests();
        for (const descriptor of registry.list()) {
            if (descriptor.persistence.kind === 'migration') {
                expect(registry.operationFor(`ensure${capitalize(descriptor.type)}`)).toEqual({ descriptor, verb: 'ensure' });
                expect(registry.operationFor(`remove${capitalize(descriptor.type)}`)).toEqual({ descriptor, verb: 'remove' });
            }
        }
    });

    it('claims ensure / remove of its migration types only', () => {
        registry.resetForTests([timelineConfigType, layoutEmbeddedConfigType, appDao]);
        expect(registry.operationFor('ensureTimeline')).toEqual({ descriptor: timelineConfigType, verb: 'ensure' });
        expect(registry.operationFor('removeLayoutEmbedded')).toEqual({ descriptor: layoutEmbeddedConfigType, verb: 'remove' });
        expect(registry.operationFor('ensureView')).toBeUndefined();
        expect(registry.operationFor('ensureApp')).toBeUndefined();
        expect(registry.operationFor('createTimeline')).toBeUndefined();
        expect(registry.operationFor('ensuretimeline')).toBeUndefined();
        expect(claimedActions(registry.list().map(({ type }) => type)).sort()).toEqual(['ensureLayoutEmbedded', 'ensureTimeline', 'removeLayoutEmbedded', 'removeTimeline']);
        expect(registry.nameParamOf('timeline')).toBe('name');
        expect(registry.nameParamOf('app')).toBeUndefined();
    });

    it('builds the designer params of a registered type, and refuses an unregistered one', () => {
        registry.resetForTests([timelineConfigType]);
        const values = { _hid: `Timeline.${HEX}`, bundle: 'Bundle.6ae0c02263af6111bc32e306', name: 'feed', label: 'Feed', target: 'Entity.6ae0c024052152df0f269552' } as unknown as IValues;
        expect(registry.toParams('timeline', values, 'safety')).toEqual(configParams(timelineConfigType, values, 'safety'));
        expect(() => registry.toParams('view', values, 'safety')).toThrow('config type "view" is not registered');
        // An update hands the values before on: a count they held and the values lost travels as null.
        const previous = { ...values, pageSize: 20 } as IValues;
        expect(registry.toParams('timeline', values, 'safety', previous)).toStrictEqual(configParams(timelineConfigType, values, 'safety', previous));
        expect(registry.toParams('timeline', values, 'safety', previous).pageSize).toBeNull();
    });

    it('builds a list of hid references item by item, as the form and display builders map their actions', () => {
        registry.resetForTests([timelineWithListedActions()]);
        const menu = new HerpId('Menu.6ae0c0360d9019a408145560');
        const base = { _hid: `Timeline.${HEX}`, bundle: 'Bundle.6ae0c02263af6111bc32e306', name: 'feed', label: 'Feed' };
        // FormService / DisplayService: `actions: values.actions?.map(a => a?.toString())`.
        const legacyActions = (actions: Array<HerpId | string | null> | null | undefined): Array<string | undefined> | undefined => actions?.map((a) => a?.toString());
        const variants: Array<Array<HerpId | string | null> | null | undefined> = [undefined, null, [], [menu, null], ['Menu.6ae0c03f4a1d32354cd3aca7', String(menu)]];
        for (const actions of variants) {
            const values = { ...base, actions } as unknown as IValues;
            const params = registry.toParams('timeline', values, 'safety');
            const asGiven = configParams(timelineConfigType, values, 'safety');
            expect(params.actions).toStrictEqual(legacyActions(actions));
            // Every other key, and the key order, as the built-in timeline sends them.
            expect(Object.keys(params)).toEqual(Object.keys(asGiven));
            expect(_.omit(params, 'actions')).toStrictEqual(_.omit(asGiven, 'actions'));
        }
        // The built-in timeline sends its actions as given.
        const actions = [menu, null];
        expect(configParams(timelineConfigType, { ...base, actions } as unknown as IValues, 'safety').actions).toBe(actions);
    });

    it('names the clears of a designer\'s input as null, only for the keys an update deletes when cleared', () => {
        registry.resetForTests([timelineConfigType, viewConfigType]);
        const input = { pageSize: null, collapseThreshold: '', collapseVisibleBefore: 0, description: null, target: null } as unknown as IValues;
        // The description and the counts are cleared; a cleared target stays a value, as its writer writes it.
        expect(registry.clearedValues('timeline', input)).toStrictEqual({ description: null, pageSize: null, collapseThreshold: null });
        expect(registry.clearedValues('timeline', { name: 'feed', pageSize: 20 } as unknown as IValues)).toStrictEqual({});
        // A key not sent is no clear, also where undefined has the cleared shape ('falsy').
        expect(registry.clearedValues('view', { defaultFilter: undefined, defaultSort: 0, predefinedFilters: [] } as unknown as IValues))
            .toStrictEqual({ defaultSort: null, predefinedFilters: null });
        expect(() => registry.clearedValues('layoutEmbedded', input)).toThrow('config type "layoutEmbedded" is not registered');
    });

    it('loads schema classes once, and answers them only after loadRuntime', async () => {
        const schema = jest.fn(async () => TimelineSchema);
        registry.resetForTests([defineConfigType({ ...timelineConfigType, schema })]);
        expect(() => registry.schemaClassOf('timeline')).toThrow('before loadRuntime()');
        await registry.loadRuntime();
        await registry.loadRuntime();
        expect(registry.schemaClassOf('timeline')).toBe(TimelineSchema);
        expect(registry.schemaClassOf('view')).toBeUndefined();
        expect(schema).toHaveBeenCalledTimes(1);
    });

    it('resolves a hid of a resolvable type through its runtime, loaded once', async () => {
        const document = { _hid: `Timeline.${HEX}` } as unknown as BaseCollection;
        const getById = jest.fn((hid: string) => (hid === `Timeline.${HEX}` ? document : undefined));
        registry.resetForTests([serverTimeline(getById)]);
        expect(registry.byPrefix(`Timeline.${HEX}`)?.linkable).toBe('server');
        expect(registry.byPrefix(`Timeline.${HEX}`)?.cache).toBe(false);
        expect(await registry.resolve(`Timeline.${HEX}`)).toBe(document);
        expect(await registry.resolve('Timeline.6ae0c03e3299723f0d0835d3')).toBeUndefined();
        expect(await registry.runtimeOf('timeline')).toBe(await registry.runtimeOf('timeline'));
        expect(getById).toHaveBeenCalledTimes(2);
    });

    it('never resolves a type that is not linkable, nor an unregistered prefix', async () => {
        const runtime = jest.fn(timelineConfigType.runtime);
        registry.resetForTests([unlinkedTimeline(runtime)]);
        expect(registry.byPrefix('Timeline')?.linkable).toBe(false);
        expect(registry.byPrefix('Timeline')?.cache).toBe(true);
        expect(await registry.resolve(`Timeline.${HEX}`)).toBeUndefined();
        expect(await registry.resolve(`View.${HEX}`)).toBeUndefined();
        expect(runtime).not.toHaveBeenCalled();
    });

    it('answers a prefix family by its members only: linkable, cache and the lookup', async () => {
        const getById = jest.fn((hid: string): BaseCollection | undefined => (hid === `Field__string.${HEX}` ? ({ _hid: hid } as unknown as BaseCollection) : undefined));
        registry.resetForTests([defineConfigType({ ...fieldFamily, runtime: async () => ({ getById }) })]);
        expect(registry.byPrefix(`Field__string.${HEX}`)?.linkable).toBe(true);
        expect(registry.byPrefix(`Field__string.${HEX}`)?.cache).toBe(true);
        expect(await registry.resolve(`Field__string.${HEX}`)).toEqual({ _hid: `Field__string.${HEX}` });
        expect(registry.byPrefix(`Field.${HEX}`)?.linkable).toBeUndefined();
        expect(registry.byPrefix(`Field.${HEX}`)?.cache).toBeUndefined();
        expect(await registry.resolve(`Field.${HEX}`)).toBeUndefined();
        expect(getById.mock.calls).toEqual([[`Field__string.${HEX}`]]);
    });

    it('loads a prefix family\'s schema if it has one, and leaves SchemaService without an answer if not', async () => {
        registry.resetForTests([defineConfigType({ ...timelineConfigType }), schemaLessFamily]);
        // Nothing to load, so nothing to have been asked for too early.
        expect(registry.schemaClassOf('field')).toBeUndefined();
        await registry.loadRuntime();
        expect(registry.schemaClassOf('field')).toBeUndefined();
        expect(registry.schemaClassOf('timeline')).toBe(TimelineSchema);
        expect(SchemaService.getInstance().getSchema('field' as never)).toBeUndefined();
        expect(SchemaService.getInstance().getSchemaGeneric('field')).toBeUndefined();

        registry.resetForTests([fieldFamily]);
        expect(() => registry.schemaClassOf('field')).toThrow('the schema of "field" was asked for before loadRuntime()');
        await registry.loadRuntime();
        expect(registry.schemaClassOf('field')).toBe(TimelineSchema);
    });

    it('lists the captured types in capture order and the ones a capture never ships', () => {
        registry.resetForTests([timelineConfigType, layoutEmbeddedConfigType, viewConfigType, appDao, fieldFamily]);
        expect(registry.captureEntries()).toEqual([
            { type: 'layoutEmbedded', action: 'ensureLayoutEmbedded', order: 30 },
            { type: 'view', action: 'ensureView', order: 40 },
            { type: 'timeline', action: 'ensureTimeline', order: 120 },
        ]);
        expect([...registry.notCapturedTypes()]).toEqual(['app']);
    });

    it('hands the owner of a dao type its store, filed in the row\'s folder', () => {
        registry.resetForTests([appDao, timelineConfigType]);
        const store = registry.store('app');
        expect(store).toBeInstanceOf(DaoConfigStore);
        expect(store).toMatchObject({ directory: 'system/apps', read: 'raw' });
        expect(registry.store('app')).toBe(store);
        expect(() => registry.store('timeline')).toThrow('config type "timeline" is not persisted through the DAO');
        expect(() => registry.store('view')).toThrow('config type "view" is not registered');
    });

    it('resetForTests drops probes, their loaded schemas and every runtime', async () => {
        const probe = defineConfigType({ ...timelineConfigType });
        registry.resetForTests([probe]);
        await registry.loadRuntime();
        const runtime = await registry.runtimeOf('timeline');
        registry.resetForTests([]);
        expect(registry.list()).toEqual([]);
        registry.resetForTests([probe]);
        expect(() => registry.schemaClassOf('timeline')).toThrow('before loadRuntime()');
        expect(await registry.runtimeOf('timeline')).not.toBe(runtime);
    });

    it('resetForTests hands a built-in type back the schema class it had loaded, also after a probe took its place', async () => {
        registry.resetForTests([defineConfigType({ ...timelineConfigType })]);
        registry.resetForTests();
        expect(() => registry.schemaClassOf('timeline')).toThrow('before loadRuntime()');
        await registry.loadRuntime();
        expect(registry.schemaClassOf('timeline')).toBe(TimelineSchema);

        class ProbeSchema extends TimelineSchema {}
        registry.resetForTests([defineConfigType({ ...timelineConfigType, schema: async () => ProbeSchema })]);
        await registry.loadRuntime();
        expect(registry.schemaClassOf('timeline')).toBe(ProbeSchema);
        registry.resetForTests([]);
        registry.resetForTests();
        expect(registry.get('timeline')).toBe(timelineConfigType);
        expect(registry.schemaClassOf('timeline')).toBe(TimelineSchema);
    });
});
