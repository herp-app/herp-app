import type { IConfigTypeInfo, IMigrationOperation } from 'herp-types';
import { FIXTURE_BUNDLE, FIXTURE_BUNDLE_HID, FIXTURE_FEATURE, FIXTURE_FEATURE_HID, fixtureHid } from '../../../test/configTree/configTree.js';
import { rowProbe } from '../../../test/configTypes/probeDescriptors.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import { configTypeInfo, defineConfigType, type ConfigLifecycle, type IConfigTypeDescriptor } from '../configTypes/defineConfigType.js';
import { BUILT_IN_CONFIG_TYPES } from '../configTypes/builtInConfigTypes.js';
import { bundleToEnsureOperations } from './bundleToEnsureOperations.js';
import { configEvents } from './configEvents.js';
import { counterConfigType } from '../counters/counter.configType.js';

/**
 * @file bundleToEnsureOperations takes what it emits and what it skips from ConfigTypeRegistry alone: a type is
 * emitted at its descriptor's capture order — the built-in Counter between workflow and
 * translation, announced like any document, and failing loud without its descriptor; a type moved
 * to another position; a type its descriptor says a capture never ships, or has no mapping for, of
 * either persistence (the built-in AppInstance); the app registration, skipped while its
 * descriptor says so and failing loud like any type once it maps it nowhere; and bundle, entity and
 * field, emitted by the capture's own steps only while their descriptors say 'special'.
 * One document type has a step of its own: the features go right after the bundle, ahead of the
 * entity and field steps, because a writer finds the folder of a feature by its yml. The step asks
 * the descriptor like the document loop does, but the position of the type does not move it.
 * In production the registry holds every built-in type (BUILT_IN_CONFIG_TYPES): every probe takes
 * the place of its built-in inside its test, and `resetForTests` restores them.
 */

const B = FIXTURE_BUNDLE_HID;
type Config = Record<string, unknown>;

const BUNDLE: Config = { _hid: B, type: 'bundle', name: FIXTURE_BUNDLE, label: 'Safety net' };
const VIEW: Config = { _hid: fixtureHid('View', 'viewDoc'), type: 'view', bundle: B, name: 'parcels', label: 'Parcels' };
const MENU: Config = { _hid: fixtureHid('Menu', 'menuDoc'), type: 'menu', bundle: B, name: 'parcels', label: 'Parcels', action: { link: VIEW._hid } };
const WORKFLOW: Config = { _hid: fixtureHid('Workflow', 'workflow'), type: 'workflow', bundle: B, name: 'notify', label: 'Notify' };
const TRANSLATION: Config = { _hid: fixtureHid('Translation', 'translationDe'), type: 'translation', bundle: B, language: 'de', strings: { Parcel: 'Paket' } };
const COUNTER: Config = { _hid: fixtureHid('Counter', 'counter'), type: 'counter', bundle: B, name: 'parcelNumber', label: 'Parcel number', period: 'year' };
// A feature of the bundle and a second one, then a field and an entity that belong to the first.
const FEATURE: Config = { _hid: FIXTURE_FEATURE_HID, type: 'feature', bundle: B, name: FIXTURE_FEATURE, label: 'Tracking' };
const FEATURE_SIBLING: Config = { _hid: fixtureHid('Feature', 'featureSibling'), type: 'feature', bundle: B, name: 'supplierData', label: 'Supplier data' };
const NOTE: Config = { _hid: fixtureHid('Field__string', 'noteField'), type: 'field', bundle: B, feature: FIXTURE_FEATURE_HID, name: 'note', fieldType: 'string', label: 'Note' };
const PARCEL: Config = { _hid: fixtureHid('Entity', 'entity'), type: 'entity', bundle: B, feature: FIXTURE_FEATURE_HID, name: 'parcel', label: 'Parcel', fields: { note: NOTE._hid } };
const APP: Config = { _hid: fixtureHid('App', 'app'), type: 'app', bundle: B, name: 'safety.app', label: 'Safety app' };
const APP_INSTANCE: Config = { _hid: fixtureHid('AppInstance', 'appInstance'), type: 'appInstance', bundle: B, name: 'safety.app', host: 'localhost' };
/** A type with no CONFIG_TYPES row. It is the unknown type of the config specs. A capture knows it only through its probe. */
const GIZMO: Config = { _hid: 'Gizmo.6ae0c0581091ca8648c09940', type: 'gizmo', bundle: B, name: 'probe', label: 'Probe' };
const GIZMO_INFO: IConfigTypeInfo = {
    type: 'gizmo', prefix: 'Gizmo', folder: { root: 'system/gizmos' }, migration: false, linkable: false, capture: 'never', liveRefresh: [],
};

/** The bundle with a view, a menu, a workflow and a translation, and `extra` after them. */
const documents = (...extra: Array<Config>): Array<Config> => [BUNDLE, VIEW, MENU, WORKFLOW, TRANSLATION, ...extra];
const capture = (configs: Array<Config>): Array<IMigrationOperation> => bundleToEnsureOperations(configs, FIXTURE_BUNDLE, B);
const actionsOf = (configs: Array<Config>): Array<string> => capture(configs).map((operation) => operation.action);

/** The built-in types with each probe in place of the built-in of its type, or after them for a type of no row. */
function builtInsWith(...probes: Array<IConfigTypeDescriptor>): Array<IConfigTypeDescriptor> {
    const replaced = BUILT_IN_CONFIG_TYPES.map((descriptor) => probes.find((probe) => probe.type === descriptor.type) ?? descriptor);
    return [...replaced, ...probes.filter((probe) => !replaced.includes(probe))];
}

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


describe('bundleToEnsureOperations takes what it emits and skips from ConfigTypeRegistry', () => {
    const registry = ConfigTypeRegistry.getInstance();

    afterEach(() => {
        registry.resetForTests();
    });


    it('the built-in counter is captured at its order, between workflow and translation, and announced like any document', () => {
        // Without its descriptor a counter fails loud.
        const unmapped = `bundleToEnsureOperations: config type "counter" (${String(COUNTER._hid)}) has no emit mapping`;
        const withoutCounter = BUILT_IN_CONFIG_TYPES.filter((descriptor) => descriptor !== counterConfigType);
        registry.resetForTests(withoutCounter);
        expect(() => capture(documents(COUNTER))).toThrow(unmapped);

        registry.resetForTests();
        expect(registry.get('counter')).toBe(counterConfigType);
        const filed = { bundle: FIXTURE_BUNDLE, bundleHid: B };
        const without = [
            { action: 'ensureBundle', params: { _hid: B, name: FIXTURE_BUNDLE, label: 'Safety net', ...filed } },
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
            _hid: COUNTER._hid, name: 'parcelNumber', label: 'Parcel number', period: 'year', bundle: FIXTURE_BUNDLE, bundleHid: B,
        });
        expect(operations.filter((operation) => operation !== counter)).toEqual(without);
        expect(configEvents(counter as IMigrationOperation)).toEqual([
            { source: ['counter', FIXTURE_BUNDLE, 'parcelNumber', COUNTER._hid], action: 'update', hid: COUNTER._hid },
        ]);

        // Asked on every capture: without the descriptor the counter fails loud again.
        registry.resetForTests(withoutCounter);
        expect(() => capture(documents(COUNTER))).toThrow(unmapped);
    });


    it('a type is emitted at its descriptor\'s position, and once', () => {
        registry.resetForTests(builtInsWith(rowProbe('view', 'name', { capture: { order: 135 } })));
        expect(actionsOf(documents())).toEqual(['ensureBundle', 'ensureMenu', 'ensureWorkflow', 'ensureView', 'ensureTranslation']);
    });


    it('a type its descriptor says a capture never ships is skipped', () => {
        registry.resetForTests(builtInsWith(rowProbe('view', 'name', { capture: 'never' }), rowProbe('counter', 'name', { migration: true, capture: 'never' })));
        expect(actionsOf(documents(COUNTER))).toEqual(['ensureBundle', 'ensureMenu', 'ensureWorkflow', 'ensureTranslation']);
    });


    it('a type its descriptor maps nowhere fails loud', () => {
        registry.resetForTests(builtInsWith(rowProbe('view', 'name', { capture: 'unmapped' })));
        expect(() => capture(documents())).toThrow(`bundleToEnsureOperations: config type "view" (${String(VIEW._hid)}) has no emit mapping`);
    });

    // The capture's own steps emit bundle, entity and field: each counts as emitted only while its
    // descriptor says 'special', and a descriptor saying so of a type no step emits gains no step.
    it('a type the capture\'s own steps emit needs its special descriptor, and no other type becomes one', () => {
        registry.resetForTests(BUILT_IN_CONFIG_TYPES.filter((descriptor) => descriptor.type !== 'bundle'));
        expect(() => capture(documents())).toThrow(`bundleToEnsureOperations: config type "bundle" (${String(B)}) has no emit mapping`);

        registry.resetForTests(builtInsWith(rowProbe('view', 'name', { capture: 'special' })));
        expect(() => capture(documents())).toThrow(`bundleToEnsureOperations: config type "view" (${String(VIEW._hid)}) has no emit mapping`);
    });


    // An installation's app registration is never shipped: its built-in descriptor says so, and
    // nothing else does — a descriptor that maps it nowhere makes it fail loud like any type.
    it('the app registration is skipped through its descriptor alone', () => {
        expect(registry.get('app')?.capture).toBe('never');
        expect(capture(documents(APP))).toEqual(capture(documents()));

        registry.resetForTests(builtInsWith(daoProbe({ ...configTypeInfo('app'), capture: 'unmapped' }, { slot: 'app' })));
        expect(() => capture(documents(APP))).toThrow(`bundleToEnsureOperations: config type "app" (${String(APP._hid)}) has no emit mapping`);
    });


    // A dao type's documents are filed beside their owner and never shipped. The built-in AppInstance
    // is skipped through its descriptor. A capture skips a 'never' type of any persistence, and only
    // those. A dao type without a mapping still fails loud.
    it('a registered dao type a capture never ships is skipped, one without a mapping fails loud', () => {
        expect(capture(documents(APP_INSTANCE))).toEqual(capture(documents()));
        registry.resetForTests(builtInsWith(daoProbe(GIZMO_INFO)));
        expect(capture(documents(APP_INSTANCE, GIZMO))).toEqual(capture(documents()));

        registry.resetForTests(builtInsWith(daoProbe({ ...GIZMO_INFO, capture: 'unmapped' })));
        expect(() => capture(documents(GIZMO))).toThrow(`bundleToEnsureOperations: config type "gizmo" (${String(GIZMO._hid)}) has no emit mapping`);
    });


    // ── the features go first ─────────────────────────────────────────

    // A writer files a new entity, field or document of a feature below the folder of that feature.
    // It finds the folder by the yml of the feature in the tree. So the yml of a feature has to be
    // written before anything that can name it, wherever it lies among the delivered documents.
    describe('the features of the bundle', () => {
        /** The documents in the order a capture emits them, with the features after the bundle. */
        const FEATURES_FIRST = [
            'ensureBundle', 'ensureFeature', 'ensureEntity', 'ensureField', 'ensureFieldInEntity',
            'ensureView', 'ensureMenu', 'ensureWorkflow', 'ensureTranslation',
        ];
        const unmapped = `bundleToEnsureOperations: config type "feature" (${String(FEATURE._hid)}) has no emit mapping`;

        it('go right after the bundle, ahead of the entity and field steps', () => {
            expect(actionsOf(documents(PARCEL, NOTE, FEATURE))).toEqual(FEATURES_FIRST);
            // Where the feature lies among the documents changes nothing.
            expect(capture([FEATURE, ...documents(PARCEL, NOTE)])).toEqual(capture(documents(PARCEL, NOTE, FEATURE)));
        });


        it('are all emitted in that step, each once, in the delivered order and with the params of any document', () => {
            const operations = capture(documents(FEATURE_SIBLING, PARCEL, NOTE, FEATURE));
            expect(operations.map((operation) => [operation.action, operation.params.name ?? operation.params.language ?? operation.params.key])).toEqual([
                ['ensureBundle', FIXTURE_BUNDLE], ['ensureFeature', 'supplierData'], ['ensureFeature', FIXTURE_FEATURE],
                ['ensureEntity', 'parcel'], ['ensureField', 'note'], ['ensureFieldInEntity', 'note'],
                ['ensureView', 'parcels'], ['ensureMenu', 'parcels'], ['ensureWorkflow', 'notify'], ['ensureTranslation', 'de'],
            ]);
            expect(operations[2].params).toStrictEqual({ _hid: FEATURE._hid, name: FIXTURE_FEATURE, label: 'Tracking', bundle: FIXTURE_BUNDLE, bundleHid: B });
        });


        it('leave every other operation as it is without them', () => {
            const operations = capture(documents(PARCEL, NOTE, FEATURE));
            expect(operations.filter((operation) => operation.action !== 'ensureFeature')).toEqual(capture(documents(PARCEL, NOTE)));
        });


        // An owner writes the yml of a feature first too. A dock emits no bundle and no entity, and
        // its features still come first, marked like any document of a dock.
        it('go first for an owner and for a dock too', () => {
            const delivered = (delivery: 'owner' | 'dock'): Array<Array<unknown>> => bundleToEnsureOperations(documents(PARCEL, NOTE, FEATURE), FIXTURE_BUNDLE, B, { delivery })
                .map((operation) => [operation.action, operation.params.delivery]);

            expect(delivered('owner').slice(0, 5)).toEqual([
                ['ensureBundle', undefined], ['ensureFeature', 'owner'], ['ensureEntity', 'owner'], ['ensureField', 'owner'], ['ensureFieldInEntity', undefined],
            ]);
            expect(delivered('dock').slice(0, 3)).toEqual([['ensureFeature', 'dock'], ['ensureField', 'dock'], ['ensureFieldInEntity', undefined]]);
        });


        it('are skipped when the descriptor says a capture never ships a feature', () => {
            registry.resetForTests(builtInsWith(rowProbe('feature', 'name', { capture: 'never' })));
            expect(actionsOf(documents(PARCEL, NOTE, FEATURE))).toEqual(FEATURES_FIRST.filter((action) => action !== 'ensureFeature'));
        });


        it('fail loud when the descriptor maps a feature nowhere, and without the descriptor', () => {
            registry.resetForTests(builtInsWith(rowProbe('feature', 'name', { capture: 'unmapped' })));
            expect(() => capture(documents(PARCEL, NOTE, FEATURE))).toThrow(unmapped);

            registry.resetForTests(BUILT_IN_CONFIG_TYPES.filter((descriptor) => descriptor.type !== 'feature'));
            expect(() => capture(documents(PARCEL, NOTE, FEATURE))).toThrow(unmapped);
        });


        // The step is not the position: a feature restated at the end of the document types still
        // goes ahead of the entity and field steps, and the document loop does not emit it again.
        it('stay right after the bundle whatever position the descriptor states', () => {
            registry.resetForTests(builtInsWith(rowProbe('feature', 'name', { capture: { order: 139 } })));
            expect(actionsOf(documents(PARCEL, NOTE, FEATURE))).toEqual(FEATURES_FIRST);
        });
    });
});
