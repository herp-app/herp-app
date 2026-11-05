import type { IMigrationOperation } from 'herp-types';
import { configEvents } from './configEvents.js';

/**
 * @file The one pattern the whole system announces configuration changes under. The source is matched by
 * prefix on the client, so the segments are a hierarchy and their order is the contract: a listener
 * on `["menu"]` must see every menu, one on `["menu","his"]` only that bundle's. The hid rides as the
 * last segment, so a listener keyed by path and one keyed by hid are both served.
 */
describe('configEvents', () => {

    const operation = (action: string, params: Record<string, unknown>): IMigrationOperation =>
        ({ action, params } as IMigrationOperation);

    const sources = (events: Array<{ source: Array<string> }>) => events.map((e) => e.source);


    it('names the type, the bundle, the object and its hid', () => {
        expect(configEvents(operation('ensureMenu', { name: 'shipping', bundle: 'his', _hid: 'Menu.abc' })))
            .toEqual([{ source: ['menu', 'his', 'shipping', 'Menu.abc'], action: 'update', hid: 'Menu.abc' }]);
    });


    // A delete carries no hid — it is identified by name and bundle — and used to be dropped
    // silently, so a removed menu stayed in every open sidebar.
    it('announces a removal the same way as a change', () => {
        expect(configEvents(operation('removeMenu', { name: 'shipping', bundle: 'his' })))
            .toEqual([{ source: ['menu', 'his', 'shipping'], action: 'delete', hid: undefined }]);
    });


    it('covers every config type by its verb', () => {
        const cases: Array<[string, string]> = [
            ['ensureView', 'view'], ['ensureForm', 'form'], ['ensureDisplay', 'display'],
            ['ensureDashboard', 'dashboard'], ['ensureLayout', 'layout'], ['ensurePersona', 'persona'],
            ['ensureFieldWidget', 'fieldWidget'], ['ensureAssetType', 'assetType'],
            ['ensureTimeline', 'timeline'], ['ensureWorkflow', 'workflow'], ['ensureEntity', 'entity'],
        ];

        for (const [action, type] of cases) {
            expect(sources(configEvents(operation(action, { name: 'x', bundle: 'his' }))))
                .toEqual([[type, 'his', 'x']]);
        }
    });


    // A bundle has no bundle above it, so its own name takes the second position.
    it('puts a bundle under its own name', () => {
        expect(sources(configEvents(operation('ensureBundle', { name: 'shipping', _hid: 'Bundle.abc' }))))
            .toEqual([['bundle', 'shipping', 'Bundle.abc']]);
    });


    // Adding a field writes a field AND changes the entity that lists it. A listener watching
    // entities would otherwise never hear that one gained a field.
    it('announces both objects a field operation changes', () => {
        expect(configEvents(operation('ensureField', {
            name: 'active', bundle: 'his', _hid: 'Field__boolean.abc',
            entity: 'shippingCarrier', entityHid: 'Entity.xyz',
        }))).toEqual([
            { source: ['field', 'his', 'active', 'Field__boolean.abc'], action: 'update', hid: 'Field__boolean.abc' },
            { source: ['entity', 'his', 'shippingCarrier', 'Entity.xyz'], action: 'update', hid: 'Entity.xyz' },
        ]);
    });


    it('still announces the field when the operation names no entity', () => {
        expect(sources(configEvents(operation('ensureField', { name: 'active', bundle: 'his' }))))
            .toEqual([['field', 'his', 'active']]);
    });


    it('announces the entity for every field-level verb', () => {
        for (const action of ['addField', 'removeField', 'changeFieldType', 'setDefault', 'ensureFieldInEntity']) {
            const events = configEvents(operation(action, { name: 'active', entity: 'parcel', bundle: 'his' }));
            expect(events.some((e) => e.source[0] === 'entity' && e.source[2] === 'parcel')).toBe(true);
        }
    });


    // A rename is a name disappearing and another appearing. The old cache entry is dropped and
    // never rebuilt, because nothing answers to that name any more.
    it('reports a rename as a delete and a create of the name', () => {
        expect(configEvents(operation('renameEntity', { from: 'old', to: 'new', bundle: 'his', _hid: 'Entity.abc' })))
            .toEqual([
                { source: ['entity', 'his', 'old'], action: 'delete' },
                { source: ['entity', 'his', 'new', 'Entity.abc'], action: 'update', hid: 'Entity.abc' },
            ]);
    });


    it('reports a renamed field on both names, and its entity once', () => {
        expect(sources(configEvents(operation('renameField', {
            from: 'old', to: 'new', entity: 'parcel', bundle: 'his',
        })))).toEqual([
            ['field', 'his', 'old'],
            ['field', 'his', 'new'],
            ['entity', 'his', 'parcel'],
        ]);
    });


    // A translation is one file per bundle and language; there is no name to give.
    it('identifies a translation by its language', () => {
        expect(sources(configEvents(operation('ensureTranslation', { bundle: 'his', language: 'de' }))))
            .toEqual([['translation', 'his', 'de']]);
    });


    // A data migration changes no configuration object; announcing one under an invented name would
    // make listeners refetch configs that did not change.
    it('says nothing about an operation that names no config object', () => {
        expect(configEvents(operation('script', { path: 'x.js' }))).toEqual([]);
        expect(configEvents(operation('databaseScript', { collection: 'x' }))).toEqual([]);
        expect(configEvents({ action: 'ensureMenu' } as IMigrationOperation)).toEqual([]);
    });


    // The bundle is what a listener narrows on; without it the event is still worth sending.
    it('degrades to the type alone when the operation names no bundle', () => {
        expect(sources(configEvents(operation('ensureMenu', { name: 'shipping' })))).toEqual([['menu']]);
    });


    it('marks a create as a create and a removal as a delete', () => {
        expect(configEvents(operation('createEntity', { name: 'x', bundle: 'his' }))[0].action).toBe('create');
        expect(configEvents(operation('removeView', { name: 'x', bundle: 'his' }))[0].action).toBe('delete');
        expect(configEvents(operation('ensureView', { name: 'x', bundle: 'his' }))[0].action).toBe('update');
    });
});
