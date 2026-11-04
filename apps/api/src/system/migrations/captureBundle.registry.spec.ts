import type { IConfigTypeInfo, IMigrationOperation } from 'herp-types';
import { SAFETY_BUNDLE, SAFETY_BUNDLE_HID, fixtureHid } from '../../../test/configSafetyNet/configTree.js';
import { rowProbe } from '../../../test/configTypes/probeDescriptors.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import { configTypeInfo, defineConfigType, type ConfigLifecycle, type IConfigTypeDescriptor } from '../configTypes/defineConfigType.js';
import { BUILT_IN_CONFIG_TYPES } from '../configTypes/builtInConfigTypes.js';
import { captureBundle } from './captureBundle.js';
import { configEvents } from './configEventSource.js';
import { counterConfigType } from '../counters/counter.configType.js';
import { appInstanceConfigType } from '../apps/model/appInstance.configType.js';

/**
 * @file captureBundle asks ConfigTypeRegistry first (B2c): a registered type is emitted at its
 * descriptor's capture order in place of its DOC_TYPE_ORDER / DOC_ACTION row — the built-in Counter
 * (Q3, BQ3), which has no legacy row and is captured through the registry alone, between workflow
 * and translation, announced like any document; a type moved to another position; a type its
 * descriptor says a capture never ships, or has no mapping for, of either persistence (the built-in
 * AppInstance, B8a) — and the types a capture skips are the legacy ones joined with the registry's.
 * In production the registry holds every built-in type (BUILT_IN_CONFIG_TYPES): every probe is
 * registered inside its test and removed again with `resetForTests`.
 */

const B = SAFETY_BUNDLE_HID;
type Config = Record<string, unknown>;

const BUNDLE: Config = { _hid: B, type: 'bundle', name: SAFETY_BUNDLE, label: 'Safety net' };
const VIEW: Config = { _hid: fixtureHid('View', 'viewDoc'), type: 'view', bundle: B, name: 'parcels', label: 'Parcels' };
const MENU: Config = { _hid: fixtureHid('Menu', 'menuDoc'), type: 'menu', bundle: B, name: 'parcels', label: 'Parcels', action: { link: VIEW._hid } };
const WORKFLOW: Config = { _hid: fixtureHid('Workflow', 'workflow'), type: 'workflow', bundle: B, name: 'notify', label: 'Notify' };
const TRANSLATION: Config = { _hid: fixtureHid('Translation', 'translationDe'), type: 'translation', bundle: B, language: 'de', strings: { Parcel: 'Paket' } };
const COUNTER: Config = { _hid: fixtureHid('Counter', 'counter'), type: 'counter', bundle: B, name: 'parcelNumber', label: 'Parcel number', period: 'year' };
const APP: Config = { _hid: fixtureHid('App', 'app'), type: 'app', bundle: B, name: 'safety.app', label: 'Safety app' };
const APP_INSTANCE: Config = { _hid: fixtureHid('AppInstance', 'appInstance'), type: 'appInstance', bundle: B, name: 'safety.app', host: 'localhost' };
/**
 * A type of no CONFIG_TYPES row and in no legacy list (the unknown type of the safety net), so a
 * capture skips it through the registry alone, with or without the app-settings feature.
 */
const GIZMO: Config = { _hid: 'Gizmo.6ae0c0581091ca8648c09940', type: 'gizmo', bundle: B, name: 'probe', label: 'Probe' };
const GIZMO_INFO: IConfigTypeInfo = {
    type: 'gizmo', prefix: 'Gizmo', folder: { root: 'system/gizmos' }, migration: false, linkable: false, capture: 'never', liveRefresh: [],
};

/** The bundle with a view, a menu, a workflow and a translation, and `extra` after them. */
const documents = (...extra: Array<Config>): Array<Config> => [BUNDLE, VIEW, MENU, WORKFLOW, TRANSLATION, ...extra];
const capture = (configs: Array<Config>): Array<IMigrationOperation> => captureBundle(configs, SAFETY_BUNDLE, B);
const actionsOf = (configs: Array<Config>): Array<string> => capture(configs).map((operation) => operation.action);

/** A type persisted through the DAO, as its row states it; a capture never loads its schema or runtime. */
function daoProbe(info: IConfigTypeInfo, lifecycle: ConfigLifecycle = { owner: 'app' }): IConfigTypeDescriptor {
    return defineConfigType({
        info, noun: info.type, nounCapitalized: info.prefix,
        schema: async () => {
            throw new Error('a capture never loads a schema');
        },
        runtime: async () => ({ getById: () => undefined }),
        lifecycle,
        persistence: { kind: 'dao', read: 'raw' },
    });
}


describe('captureBundle asks ConfigTypeRegistry first (B2c)', () => {
    const registry = ConfigTypeRegistry.getInstance();

    afterEach(() => {
        registry.resetForTests();
    });


    it('the built-in counter is captured at its order, between workflow and translation, and announced like any document (BQ3)', () => {
        // No legacy row: without its descriptor a counter fails loud, as every capture of one did before Q3 (G6).
        const unmapped = `captureBundle: config type "counter" (${String(COUNTER._hid)}) has no emit mapping`;
        const withoutCounter = BUILT_IN_CONFIG_TYPES.filter((descriptor) => descriptor !== counterConfigType);
        registry.resetForTests(withoutCounter);
        expect(() => capture(documents(COUNTER))).toThrow(unmapped);

        registry.resetForTests();
        expect(registry.get('counter')).toBe(counterConfigType);
        const filed = { bundle: SAFETY_BUNDLE, bundleHid: B };
        const without = [
            { action: 'ensureBundle', params: { _hid: B, name: SAFETY_BUNDLE, label: 'Safety net', ...filed } },
            { action: 'ensureView', params: { _hid: VIEW._hid, name: 'parcels', label: 'Parcels', ...filed } },
            { action: 'ensureMenu', params: { _hid: MENU._hid, name: 'parcels', label: 'Parcels', action: { link: VIEW._hid }, ...filed } },
            { action: 'ensureWorkflow', params: { _hid: WORKFLOW._hid, name: 'notify', label: 'Notify', ...filed } },
            { action: 'ensureTranslation', params: { _hid: TRANSLATION._hid, language: 'de', strings: { Parcel: 'Paket' }, ...filed } },
        ];
        expect(capture(documents())).toEqual(without);
        const operations = capture(documents(COUNTER));

        expect(operations.map((operation) => operation.action)).toEqual([
            'ensureBundle', 'ensureView', 'ensureMenu', 'ensureWorkflow', 'ensureCounter', 'ensureTranslation',
        ]);
        const counter = operations.find((operation) => operation.action === 'ensureCounter');
        expect(counter?.params).toStrictEqual({
            _hid: COUNTER._hid, name: 'parcelNumber', label: 'Parcel number', period: 'year', bundle: SAFETY_BUNDLE, bundleHid: B,
        });
        expect(operations.filter((operation) => operation !== counter)).toEqual(without);
        expect(configEvents(counter as IMigrationOperation)).toEqual([
            { source: ['counter', SAFETY_BUNDLE, 'parcelNumber', COUNTER._hid], action: 'update', hid: COUNTER._hid },
        ]);

        // Asked on every capture: without the descriptor the counter fails loud again.
        registry.resetForTests(withoutCounter);
        expect(() => capture(documents(COUNTER))).toThrow(unmapped);
    });


    it('a registered type takes its descriptor\'s position in place of its legacy row, and is emitted once', () => {
        registry.resetForTests([rowProbe('view', 'name', { capture: { order: 135 } })]);
        expect(actionsOf(documents())).toEqual(['ensureBundle', 'ensureMenu', 'ensureWorkflow', 'ensureView', 'ensureTranslation']);
    });


    it('on an equal position the legacy row comes first', () => {
        registry.resetForTests([rowProbe('counter', 'name', { migration: true, capture: { order: 130 } })]);
        expect(actionsOf(documents(COUNTER))).toEqual(['ensureBundle', 'ensureView', 'ensureMenu', 'ensureWorkflow', 'ensureCounter', 'ensureTranslation']);
    });


    it('a registered type a capture never ships is skipped, its legacy row unread', () => {
        registry.resetForTests([rowProbe('view', 'name', { capture: 'never' }), rowProbe('counter', 'name', { migration: true, capture: 'never' })]);
        expect(actionsOf(documents(COUNTER))).toEqual(['ensureBundle', 'ensureMenu', 'ensureWorkflow', 'ensureTranslation']);
    });


    it('a registered type without an emit mapping fails loud, its legacy row unread', () => {
        registry.resetForTests([rowProbe('view', 'name', { capture: 'unmapped' })]);
        expect(() => capture(documents())).toThrow(`captureBundle: config type "view" (${String(VIEW._hid)}) has no emit mapping`);
    });


    // The legacy skip list names what a capture must never ship, such as an installation's app
    // registration: a descriptor can add a type to it, not take one off it.
    it('the types a capture skips are the legacy ones joined with the registry\'s', () => {
        registry.resetForTests([daoProbe({ ...configTypeInfo('app'), capture: 'unmapped' }, { slot: 'app' })]);
        expect(capture(documents(APP))).toEqual(capture(documents()));
    });


    // A dao type's documents are filed beside their owner and never shipped: the built-in AppInstance
    // (B8a) closes G18 through the registry, with no legacy entry. The skip list takes a 'never'
    // type of any persistence, and only those: a dao type without a mapping still fails loud.
    it('a registered dao type a capture never ships is skipped, one without a mapping fails loud', () => {
        expect(capture(documents(APP_INSTANCE))).toEqual(capture(documents()));
        registry.resetForTests([appInstanceConfigType, daoProbe(GIZMO_INFO)]);
        expect(capture(documents(APP_INSTANCE, GIZMO))).toEqual(capture(documents()));

        registry.resetForTests([daoProbe({ ...GIZMO_INFO, capture: 'unmapped' })]);
        expect(() => capture(documents(GIZMO))).toThrow(`captureBundle: config type "gizmo" (${String(GIZMO._hid)}) has no emit mapping`);
    });
});
