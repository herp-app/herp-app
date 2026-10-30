import TestSetup from '../../../test/TestSetup.js';
import { timelineDescriptor, viewDescriptor } from '../../../test/configTypes/legacyDescriptors.js';
import { counterProbe, resolutionProbe } from '../../../test/configTypes/probeDescriptors.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import TimelineSchema from '../timelines/TimelineSchema.js';
import ViewSchema from '../views/ViewSchema.js';
import Resolver from '../resolver/Resolver.js';
import Schema from './Schema.js';
import SchemaService from './SchemaService.js';

/**
 * @file SchemaService with config types registered in ConfigTypeRegistry (BC plan step 2, B2b),
 * proven with probe descriptors registered inside a test and removed with `resetForTests`: a
 * registered type gets the schema class its descriptor names — before the switch, in either
 * spelling of the type, one instance per class, also for a type no switch knows (Counter) and
 * through `Resolver.getSchema` — only after `loadRuntime`; the empty registry keeps the switch, and
 * a reset hands the built-in Timeline back its loaded class (B3a).
 */

/** A schema class no switch case builds: the registry is the only way to it. */
class ProbeTimelineSchema extends TimelineSchema {}

/** A schema for Counter, which has none today. */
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


    it('the empty registry: every type comes from the switch, Counter has no schema', async () => {
        registry.resetForTests([]);
        const timeline = service.getSchema('timeline');

        expect(timeline?.constructor).toBe(TimelineSchema);
        expect(service.getSchema('timeline') === timeline).toBe(true);
        expect(service.getSchemaGeneric('counter')).toBeUndefined();
        await expect(Resolver.getSchema('Counter')).rejects.toThrow('Resolver: unknown type "Counter"');
    });

    it('a registered type gets its descriptor\'s schema class before the switch, one instance in either spelling', async () => {
        registry.resetForTests([resolutionProbe(timelineDescriptor, { linkable: false, schema: ProbeTimelineSchema })]);
        await registry.loadRuntime();

        const timeline = service.getSchema('timeline');

        expect(timeline?.constructor).toBe(ProbeTimelineSchema);
        expect(service.getSchemaGeneric('Timeline') === timeline).toBe(true);
        expect(service.getSchemaGeneric('timeline') === timeline).toBe(true);
        expect((await Resolver.getSchema('Timeline')) === timeline).toBe(true);
        expect(service.getSchema('view')?.constructor).toBe(ViewSchema);
    });

    it('answers a type no switch knows', async () => {
        registry.resetForTests([resolutionProbe(counterProbe, { linkable: false, schema: CounterProbeSchema })]);
        await registry.loadRuntime();

        expect(service.getSchemaGeneric('counter')?.constructor).toBe(CounterProbeSchema);
        expect((await Resolver.getSchema('Counter')).name).toBe('Counter');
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
        registry.resetForTests([viewDescriptor]);

        expect(() => service.getSchema('view')).toThrow('ConfigTypeRegistry: the schema of "view" was asked for before loadRuntime()');
        await registry.loadRuntime();
        expect(service.getSchema('view')?.constructor).toBe(ViewSchema);
    });

    it('back to the built-in class once the probe is gone, without a second loadRuntime — and to the switch once emptied', async () => {
        registry.resetForTests([resolutionProbe(timelineDescriptor, { linkable: false, schema: ProbeTimelineSchema })]);
        await registry.loadRuntime();
        expect(service.getSchema('timeline')?.constructor).toBe(ProbeTimelineSchema);

        registry.resetForTests();

        expect(registry.schemaClassOf('timeline')).toBe(TimelineSchema);
        expect(service.getSchema('timeline')?.constructor).toBe(TimelineSchema);

        registry.resetForTests([]);

        expect(service.getSchema('timeline')?.constructor).toBe(TimelineSchema);
    });
});
