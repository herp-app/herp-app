import TestSetup from '../../../test/TestSetup.js';
import { timelineDescriptor, viewDescriptor } from '../../../test/configTypes/legacyDescriptors.js';
import { resolutionProbe } from '../../../test/configTypes/probeDescriptors.js';
import { counterConfigType } from '../counters/counter.configType.js';
import CounterSchema from '../counters/CounterSchema.js';
import { BUILT_IN_CONFIG_TYPES } from '../configTypes/builtInConfigTypes.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import { defineConfigType } from '../configTypes/defineConfigType.js';
import ContextSchema from '../contexts/ContextSchema.js';
import EventLogSchema from '../eventLogs/EventLogSchema.js';
import PermissionSchema from '../permissions/PermissionSchema.js';
import TimelineSchema from '../timelines/TimelineSchema.js';
import ViewSchema from '../views/ViewSchema.js';
import Resolver from '../resolver/Resolver.js';
import Schema from './Schema.js';
import SchemaService from './SchemaService.js';

/**
 * @file SchemaService with config types registered in ConfigTypeRegistry (BC plan step 2, B2b),
 * proven with probe descriptors registered inside a test and removed with `resetForTests`: a
 * registered type gets the schema class its descriptor names — in either spelling of the type, one
 * instance per class, also for Counter and through `Resolver.getSchema` — only after `loadRuntime`.
 * The registry is the only way to a config type's schema: a type it does not hold has none, and the
 * empty registry leaves only the system types that are no config type (context, permission,
 * eventLog). A reset hands the built-in Timeline back its loaded class (B3a), as it does the
 * built-in View, so the loadRuntime check runs on a copy of View's descriptor. The built-in Counter
 * (Q3, BQ3) has a schema of its own.
 */

/** A schema class only a probe names: an answer of it comes from the probe's descriptor. */
class ProbeTimelineSchema extends TimelineSchema {}

/** Another schema for Counter, so an answer of it comes from the probe too. */
class CounterProbeSchema extends Schema {
    constructor() {
        super('Counter');
    }
}

describe('SchemaService with registered config types (B2b)', () => {

    const test = new TestSetup();
    const registry = ConfigTypeRegistry.getInstance();
    const service = SchemaService.getInstance();

    beforeAll(async () => {
        await test.beforeAll();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    afterEach(() => {
        registry.resetForTests();
    });


    it('the empty registry: no config type has a schema, the system types keep theirs', async () => {
        registry.resetForTests([]);

        for (const { type } of BUILT_IN_CONFIG_TYPES) {
            expect([type, service.getSchema(type as never)]).toEqual([type, undefined]);
        }
        expect(service.getSchemaGeneric('Timeline')).toBeUndefined();
        expect(service.getSchemaGeneric('counter')).toBeUndefined();
        await expect(Resolver.getSchema('Counter')).rejects.toThrow('Resolver: unknown type "Counter"');

        const permission = service.getSchema('permission');
        expect(permission?.constructor).toBe(PermissionSchema);
        expect(service.getSchema('permission') === permission).toBe(true);
        expect(service.getSchemaGeneric('Permission') === permission).toBe(true);
        expect(service.getSchema('context')?.constructor).toBe(ContextSchema);
        expect(service.getSchema('eventLog')?.constructor).toBe(EventLogSchema);
    });

    it('a registered type gets its descriptor\'s schema class, one instance in either spelling; a type left out gets none', async () => {
        registry.resetForTests([resolutionProbe(timelineDescriptor, { linkable: false, schema: ProbeTimelineSchema })]);
        await registry.loadRuntime();

        const timeline = service.getSchema('timeline');

        expect(timeline?.constructor).toBe(ProbeTimelineSchema);
        expect(service.getSchemaGeneric('Timeline') === timeline).toBe(true);
        expect(service.getSchemaGeneric('timeline') === timeline).toBe(true);
        expect((await Resolver.getSchema('Timeline')) === timeline).toBe(true);
        expect(service.getSchema('view')).toBeUndefined();
    });

    it('answers Counter with the class its probe names', async () => {
        registry.resetForTests([resolutionProbe(counterConfigType, { linkable: false, schema: CounterProbeSchema })]);
        await registry.loadRuntime();

        expect(service.getSchemaGeneric('counter')?.constructor).toBe(CounterProbeSchema);
        expect((await Resolver.getSchema('Counter')).name).toBe('Counter');
    });

    // BQ3: an app may deliver a counter, so it is built through its schema like every delivered document.
    it('the built-in counter answers CounterSchema, which builds a counter yml and refuses an unknown period or kind and a start below 1', async () => {
        registry.resetForTests();
        await registry.loadRuntime();
        expect(registry.get('counter')).toBe(counterConfigType);
        const schema = service.getSchemaGeneric('counter');
        expect(schema?.constructor).toBe(CounterSchema);
        expect((await Resolver.getSchema('Counter')) === schema).toBe(true);

        // As the counter ymls of his hold them.
        const counter = { type: 'counter', _hid: 'Counter.6adf0e13287ac7011007483c', bundle: 'Bundle.6179165c20b32aa362bfba11', name: 'orderNumber', label: 'Order number' };
        expect(schema?.build({ ...counter, period: 'week' }).values).toMatchObject({ ...counter, period: 'week' });
        expect(schema?.build({ ...counter, kind: 'weight', start: 1000 }).values).toMatchObject({ kind: 'weight', start: 1000 });
        expect(() => schema?.build({ ...counter, period: 'fortnight' })).toThrow('"value" must be one of [day, week, month, year, null] for field [period]');
        expect(() => schema?.build({ ...counter, kind: 'ordinal' })).toThrow('"value" must be one of [serial, weight, null] for field [kind]');
        expect(() => schema?.build({ ...counter, start: 0 })).toThrow('"value" must be greater than or equal to 1 for field [start]');
    });

    it('a type registered with another class later gets an instance of that class', async () => {
        registry.resetForTests([resolutionProbe(timelineDescriptor, { linkable: false, schema: ProbeTimelineSchema })]);
        await registry.loadRuntime();
        const probe = service.getSchema('timeline');
        registry.resetForTests([timelineDescriptor]);
        await registry.loadRuntime();

        const timeline = service.getSchema('timeline');

        expect(probe?.constructor).toBe(ProbeTimelineSchema);
        expect(timeline?.constructor).toBe(TimelineSchema);
        expect(timeline === probe).toBe(false);
    });

    it('a registered type is answered only after loadRuntime', async () => {
        // A copy of the built-in View: a reset hands the built-in itself the class TestSetup loaded.
        registry.resetForTests([defineConfigType({ ...viewDescriptor })]);

        expect(() => service.getSchema('view')).toThrow('ConfigTypeRegistry: the schema of "view" was asked for before loadRuntime()');
        await registry.loadRuntime();
        expect(service.getSchema('view')?.constructor).toBe(ViewSchema);
    });

    it('back to the built-in class once the probe is gone, without a second loadRuntime — and to no schema once emptied', async () => {
        registry.resetForTests([resolutionProbe(timelineDescriptor, { linkable: false, schema: ProbeTimelineSchema })]);
        await registry.loadRuntime();
        expect(service.getSchema('timeline')?.constructor).toBe(ProbeTimelineSchema);

        registry.resetForTests();

        expect(registry.schemaClassOf('timeline')).toBe(TimelineSchema);
        expect(service.getSchema('timeline')?.constructor).toBe(TimelineSchema);

        registry.resetForTests([]);

        expect(service.getSchema('timeline')).toBeUndefined();
    });
});
