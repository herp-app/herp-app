import { jest } from '@jest/globals';
import { hidType, toHid, typeFamilyOf } from 'herp-types';
import TestSetup from '../../../test/TestSetup.js';
import { FIXTURE_BUNDLE, FIXTURE_BUNDLE_HID, fixtureHid } from '../../../test/configTree/configTree.js';
import { timelineConfigType } from '../timelines/timeline.configType.js';
import { resolutionProbe, rowProbe } from '../../../test/configTypes/probeDescriptors.js';
import type BaseCollection from '../fields/BaseCollection.js';
import type { IValues } from '../fields/BaseCollection.js';
import type Field from '../fields/Field.js';
import FieldService from '../fields/FieldService.js';
import { appOwnedHid } from '../apps/model/appOwnedHid.js';
import { ValidationMode } from '../schemas/ISchema.js';
import SchemaService from '../schemas/SchemaService.js';
import Resolver from '../resolver/Resolver.js';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { BUILT_IN_CONFIG_TYPES } from './builtInConfigTypes.js';
import { defineConfigType, type IConfigTypeDescriptor, type IConfigTypeRuntime } from './defineConfigType.js';

/**
 * @file Conformance of the registered config types, checked for every descriptor
 * ConfigTypeRegistry.list() holds — the built-in ones, and probes to prove the checks bite: a
 * resolvable type (`linkable` true or "server") resolves a fixture hid through its runtime (mocked)
 * to an instance of its registered schema class, misses with its resolver noun, and is handed out by
 * `resolve` only when linkable true; a type that is not linkable never asks its runtime. A newly
 * registered resolvable type fails here until RESOLVABLE_FIXTURES holds a document of it — the
 * built-in Timeline ("server"), AppInstance ("server"), AppSettings ("server";
 * both with a hid derived from their app's), Feature ("server"), View, Menu, LayoutEmbedded, Dashboard, Persona,
 * FieldWidget, Display, Form, Layout, AssetType, FieldWidgetType, Workflow, App, Bundle, Entity and Field (all linkable true, handed out by `resolve`) resolve their fixtures;
 * the built-in Counter, Translation and List (linkable false) need none. A prefix family conforms
 * through its members, the built-in Field and a probe alike: its fixture hid carries a member's prefix,
 * the schema is the member's, the Resolver and the runtime read the same owner, and the bare prefix
 * stays unknown.
 */

/** A stored document per resolvable type, built through its schema: what a fixture hid resolves to. */
const RESOLVABLE_FIXTURES: Record<string, IValues> = {
    timeline: {
        _hid: fixtureHid('Timeline', 'timeline'), type: 'timeline', bundle: FIXTURE_BUNDLE_HID, name: 'parcelFeed', label: 'Parcel feed',
        target: fixtureHid('Entity', 'entity'), sources: { versions: true },
    },
    appInstance: {
        _hid: appOwnedHid('AppInstance', fixtureHid('App', 'app')), type: 'appInstance', bundle: FIXTURE_BUNDLE_HID, name: 'safety.app',
        app: fixtureHid('App', 'app'), host: 'safety-app', port: 6100, managed: true, alias: 'safety-app',
    },
    appSettings: {
        _hid: appOwnedHid('AppSettings', fixtureHid('App', 'app')), type: 'appSettings', bundle: FIXTURE_BUNDLE_HID, name: 'safety.app',
        app: fixtureHid('App', 'app'), values: { url: 'http://safety:3000', endpoints: [{ path: '/a' }] },
    },
    view: {
        _hid: fixtureHid('View', 'viewDoc'), type: 'view', bundle: FIXTURE_BUNDLE_HID, name: 'parcels', label: 'Parcels',
        entity: fixtureHid('Entity', 'entity'), defaultLimit: 25,
    },
    menu: {
        _hid: fixtureHid('Menu', 'menuDoc'), type: 'menu', bundle: FIXTURE_BUNDLE_HID, name: 'parcels', label: 'Parcels',
        icon: 'local_shipping', weight: 2, action: { link: fixtureHid('View', 'viewDoc') },
    },
    layoutEmbedded: {
        _hid: fixtureHid('LayoutEmbedded', 'layoutEmbedded'), type: 'layoutEmbedded', bundle: FIXTURE_BUNDLE_HID, name: 'actions', label: 'Actions',
        embeddedType: { app: { app: fixtureHid('App', 'app'), endpoint: 'ui/actions' } },
    },
    dashboard: {
        _hid: fixtureHid('Dashboard', 'dashboard'), type: 'dashboard', bundle: FIXTURE_BUNDLE_HID, name: 'overview', label: 'Overview',
        description: 'The parcels of the day',
        layouts: [{ layout: fixtureHid('Layout', 'layoutDoc'), slots: [{ slotId: 'main', element: { view: { viewReference: fixtureHid('View', 'viewDoc') } } }] }],
    },
    persona: {
        _hid: fixtureHid('Persona', 'persona'), type: 'persona', bundle: FIXTURE_BUNDLE_HID, name: 'shipper', label: 'Shipper',
        icon: 'person', color: '#3366ff', primaryMenu: fixtureHid('Menu', 'menuDoc'), weight: 2,
    },
    // The built-in textarea widget type: FieldWidgetSchema checks the type, the field's type and the configuration against it.
    fieldWidget: {
        _hid: fixtureHid('FieldWidget', 'fieldWidget'), type: 'fieldWidget', bundle: FIXTURE_BUNDLE_HID, name: 'notes', label: 'Notes',
        description: 'Notes of a parcel', widgetType: 'FieldWidgetType.61b9e2a62bc24cb4aa9440e7', forField: fixtureHid('Field__string', 'field'),
        configuration: { minRows: 3 },
    },
    display: {
        _hid: fixtureHid('Display', 'displayDoc'), type: 'display', bundle: FIXTURE_BUNDLE_HID, name: 'parcel', label: 'Parcel',
        headerTitle: '{{values.name}}', entity: fixtureHid('Entity', 'entity'), actions: [fixtureHid('Menu', 'menuDoc')],
    },
    form: {
        _hid: fixtureHid('Form', 'formDoc'), type: 'form', bundle: FIXTURE_BUNDLE_HID, name: 'parcel', label: 'Parcel',
        headerTitle: '{{values.name}}', entity: fixtureHid('Entity', 'entity'), actions: [fixtureHid('Menu', 'menuDoc')],
        actionLayout: ['save', fixtureHid('Menu', 'menuDoc')],
    },
    // LayoutSchema grows its fields from the root it builds and takes no validation mode, so a valid region tree.
    layout: {
        _hid: fixtureHid('Layout', 'layoutDoc'), type: 'layout', bundle: FIXTURE_BUNDLE_HID, name: 'parcel', label: 'Parcel',
        root: { id: 'root', layout: 'stack', elements: [{ heading: { id: 'title', props: { text: 'Parcel', level: 1 } } }, { slot: { id: 'main' } }] },
    },
    // AssetTypeSchema's build takes no validation mode either, so a document a create accepts.
    assetType: {
        _hid: fixtureHid('AssetType', 'assetType'), type: 'assetType', bundle: FIXTURE_BUNDLE_HID, name: 'notes', label: 'Notes',
        description: 'Delivery notes', allowed: { extensions: ['pdf'] }, viewer: { internal: { kind: 'pdf' } },
    },
    // FieldWidgetTypeSchema's build takes no validation mode either, so a document a create accepts.
    fieldWidgetType: {
        _hid: fixtureHid('FieldWidgetType', 'fieldWidgetType'), type: 'fieldWidgetType', bundle: FIXTURE_BUNDLE_HID, name: 'priceInput', label: 'Price',
        description: 'The price of a parcel', widgetType: 'input', forFieldsOf: 'Field__document', multiple: false,
    },
    workflow: {
        _hid: fixtureHid('Workflow', 'workflow'), type: 'workflow', bundle: FIXTURE_BUNDLE_HID, name: 'notify', label: 'Notify',
        description: 'Notify on shipment', icon: 'bolt', concurrency: { policy: 'drop' }, timeout: 60, runAs: fixtureHid('Content__system__users', 'user'),
        nodes: [{ id: 'start', nodeType: 'NodeTypeMeta.60bd8989fbb09614608860b6' }, { id: 'end', nodeType: 'NodeTypeMeta.60bebe3cbe2e9d6da93ce844' }],
        edges: [{ from: 'start', to: 'end' }],
    },
    // The record as AppService holds it: merged with this installation's instance fields.
    app: {
        _hid: fixtureHid('App', 'app'), type: 'app', bundle: FIXTURE_BUNDLE_HID, name: 'safety.app', label: 'Safety app',
        version: '1.0.0', host: 'safety-app', port: 6100, managed: true, alias: 'safety-app',
    },
    // A bundle has no bundle above it: its document carries no `bundle` key.
    bundle: {
        _hid: FIXTURE_BUNDLE_HID, type: 'bundle', name: FIXTURE_BUNDLE, label: 'Safety net', description: 'The parcels', icon: 'shield',
    },
    entity: {
        _hid: fixtureHid('Entity', 'entity'), type: 'entity', bundle: FIXTURE_BUNDLE_HID, name: 'parcel', label: 'Parcel',
        description: 'A parcel', disableVersion: true, fields: {},
    },
    // A prefix family: the hid carries a member's prefix.
    field: {
        _hid: fixtureHid('Field__string', 'field'), type: 'field', bundle: FIXTURE_BUNDLE_HID, name: 'note', fieldType: 'string', label: 'Note', optional: true,
    },
    feature: {
        _hid: fixtureHid('Feature', 'feature'), type: 'feature', bundle: FIXTURE_BUNDLE_HID, name: 'supplierData', label: 'Supplier data',
        enabledByDefault: true, requires: [{ bundle: fixtureHid('Bundle', 'secondBundle'), label: 'Parcels' }],
    },
};

/** The hex of a hid no fixture document has: a miss of every type. */
const MISSING_HEX = '6ae0c03e3299723f0d0835d3';


/** `resolve` hands a document out only for a linkable true type, and refuses any other like an unknown prefix. */
async function expectResolveGate(descriptor: IConfigTypeDescriptor, hid: string, document: BaseCollection): Promise<void> {
    Resolver.clearCache();
    if (descriptor.linkable === true) {
        expect(await Resolver.resolve('BaseCollection', hid)).toBe(document);
    } else {
        await expect(Resolver.resolve('BaseCollection', hid)).rejects.toThrow(`Resolver: unknown type prefix "${hidType(hid)}" for hid "${hid}"`);
    }
}

/**
 * The resolution checks of a prefix family. A document's schema is its member's: the type itself has
 * none to answer unless it states one. The Resolver reads a member from the owner directly, not
 * through the runtime, so the owner is what is mocked and the runtime has to reach the same lookup.
 */
async function expectFamilyConforms(descriptor: IConfigTypeDescriptor, runtime: IConfigTypeRuntime, fixture: IValues): Promise<void> {
    const hid = String(fixture._hid);
    const member = hidType(hid);
    const missing = toHid(member, MISSING_HEX);
    expect([descriptor.type, typeFamilyOf(member)]).toEqual([descriptor.type, descriptor.prefix]);

    if (!descriptor.schema) {
        expect([descriptor.type, ConfigTypeRegistry.getInstance().schemaClassOf(descriptor.type)]).toEqual([descriptor.type, undefined]);
        expect([descriptor.type, SchemaService.getInstance().getSchemaGeneric(descriptor.type)]).toEqual([descriptor.type, undefined]);
    }
    const schema = await Resolver.getSchema(member);
    const document = schema.build(fixture, undefined, { validationMode: ValidationMode.read });

    const getFieldById = jest.spyOn(FieldService.getInstance(), 'getFieldById').mockImplementation((asked) => (asked === hid ? document as Field : undefined));
    try {
        expect(await runtime.getById(hid)).toBe(document);
        expect(await runtime.getById(missing)).toBeUndefined();

        const resolved = await Resolver.resolveServer('BaseCollection', hid);
        expect(resolved).toBe(document);
        expect(resolved.schema).toBe(schema);
        expect(resolved.schema.name).toBe(member);
        await expect(Resolver.resolveServer('BaseCollection', missing)).rejects.toThrow(`Resolver: ${descriptor.resolverNoun} ${missing} could not be resolved`);
        await expectResolveGate(descriptor, hid, document);

        for (const bare of [descriptor.prefix, descriptor.prefix.toLowerCase(), descriptor.prefix.toUpperCase()]) {
            const bareHid = toHid(bare, MISSING_HEX);
            await expect(Resolver.resolve('BaseCollection', bareHid)).rejects.toThrow(`Resolver: unknown type prefix "${bare}" for hid "${bareHid}"`);
            await expect(Resolver.resolveServer('BaseCollection', bareHid)).rejects.toThrow(`Resolver: unknown type prefix "${bare}" for hid "${bareHid}"`);
        }
    } finally {
        getFieldById.mockRestore();
        Resolver.clearCache();
    }
}


/** Every conformance check of one registered descriptor; restores what it mocks. */
async function expectConforms(descriptor: IConfigTypeDescriptor): Promise<void> {
    const registry = ConfigTypeRegistry.getInstance();
    const runtime = await registry.runtimeOf(descriptor.type);
    const missing = toHid(descriptor.prefix, MISSING_HEX);

    if (descriptor.linkable === false) {
        const getById = jest.spyOn(runtime, 'getById');
        try {
            await Resolver.resolveServer('BaseCollection', missing).catch(() => undefined);
            expect([descriptor.type, getById.mock.calls]).toEqual([descriptor.type, []]);
        } finally {
            getById.mockRestore();
        }
        return;
    }

    const fixture = RESOLVABLE_FIXTURES[descriptor.type];
    if (!fixture) {
        throw new Error(`"${descriptor.type}" is resolvable but RESOLVABLE_FIXTURES holds no document of it`);
    }
    if (descriptor.prefixFamily) {
        await expectFamilyConforms(descriptor, runtime, fixture);
        return;
    }
    const hid = String(fixture._hid);
    expect([descriptor.type, hidType(hid)]).toEqual([descriptor.type, descriptor.prefix]);

    const schemaClass = registry.schemaClassOf(descriptor.type);
    const schema = SchemaService.getInstance().getSchemaGeneric(descriptor.type);
    if (!schemaClass || !schema) {
        throw new Error(`"${descriptor.type}" has no schema after loadRuntime`);
    }
    expect(schema).toBeInstanceOf(schemaClass);
    const document = schema.build(fixture, undefined, { validationMode: ValidationMode.read });

    const getById = jest.spyOn(runtime, 'getById').mockImplementation((asked) => (asked === hid ? document : undefined));
    try {
        const resolved = await Resolver.resolveServer('BaseCollection', hid);
        expect(resolved).toBe(document);
        expect(resolved.schema).toBeInstanceOf(schemaClass);
        expect(resolved.schema.name).toBe(descriptor.prefix);
        await expect(Resolver.resolveServer('BaseCollection', missing)).rejects.toThrow(`Resolver: ${descriptor.resolverNoun} ${missing} could not be resolved`);

        await expectResolveGate(descriptor, hid, document);
    } finally {
        getById.mockRestore();
        Resolver.clearCache();
    }
}


/** The field row as a prefix family without a schema of its own, its lookup the owner's. */
const familyProbe = defineConfigType({
    ...rowProbe('field'), prefixFamily: true, schema: undefined,
    runtime: async () => ({ getById: (hid: string) => FieldService.getInstance().getFieldById(hid) }),
});


describe('config type conformance — resolution of every registered type', () => {

    const test = new TestSetup();
    const registry = ConfigTypeRegistry.getInstance();

    beforeAll(async () => {
        await test.beforeAll();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    afterEach(() => {
        registry.resetForTests();
        Resolver.clearCache();
    });


    it('every built-in type conforms', async () => {
        expect(registry.list()).toEqual(BUILT_IN_CONFIG_TYPES);
        // Timeline, AppInstance, AppSettings and Feature are "server" and uncached. View, Menu, LayoutEmbedded,
        // Dashboard, Persona, FieldWidget, Display, Form, Layout, AssetType, FieldWidgetType, Workflow,
        // App, Bundle, Entity and Field are linkable and cached. Each is checked against its fixture document.
        expect(registry.list().filter((descriptor) => descriptor.linkable !== false).map((descriptor) => [descriptor.type, descriptor.linkable, descriptor.cache]))
            .toEqual([
                ['timeline', 'server', false], ['appInstance', 'server', false], ['appSettings', 'server', false], ['view', true, true], ['menu', true, true],
                ['layoutEmbedded', true, true], ['dashboard', true, true], ['persona', true, true], ['fieldWidget', true, true],
                ['display', true, true], ['form', true, true], ['layout', true, true], ['assetType', true, true], ['fieldWidgetType', true, true], ['workflow', true, true],
                ['app', true, true], ['bundle', true, true], ['entity', true, true], ['field', true, true],
                ['feature', 'server', false],
            ]);
        expect(registry.list().filter((descriptor) => descriptor.linkable === false).map((descriptor) => descriptor.type)).toEqual(['counter', 'translation', 'list']);
        for (const descriptor of registry.list()) {
            await expectConforms(descriptor);
        }
    });

    it.each([
        { linkable: true as const, cache: true },
        { linkable: true as const, cache: false },
        { linkable: 'server' as const, cache: true },
        { linkable: 'server' as const, cache: false },
        { linkable: false as const, cache: true },
    ])('a probe conforms: Timeline as linkable $linkable, cache $cache', async ({ linkable, cache }) => {
        registry.resetForTests([resolutionProbe(timelineConfigType, { linkable, cache })]);
        await registry.loadRuntime();

        for (const descriptor of registry.list()) {
            await expectConforms(descriptor);
        }
        expect(registry.list()).toHaveLength(1);
    });

    it('a prefix family without a schema of its own conforms through its members', async () => {
        registry.resetForTests([familyProbe]);
        await registry.loadRuntime();

        await expectConforms(familyProbe);
    });

    it('a prefix family whose runtime does not reach the owner fails the check', async () => {
        const elsewhere = defineConfigType({ ...familyProbe, runtime: async () => ({ getById: () => undefined }) });
        registry.resetForTests([elsewhere]);
        await registry.loadRuntime();

        await expect(expectConforms(elsewhere)).rejects.toThrow('expect(received).toBe(expected)');
    });

    it('a resolvable type without a fixture document fails the check', async () => {
        registry.resetForTests([resolutionProbe(timelineConfigType, { linkable: true })]);
        await registry.loadRuntime();
        const saved = RESOLVABLE_FIXTURES.timeline;
        delete RESOLVABLE_FIXTURES.timeline;

        try {
            await expect(expectConforms(registry.list()[0])).rejects.toThrow('"timeline" is resolvable but RESOLVABLE_FIXTURES holds no document of it');
        } finally {
            RESOLVABLE_FIXTURES.timeline = saved;
        }
    });
});
