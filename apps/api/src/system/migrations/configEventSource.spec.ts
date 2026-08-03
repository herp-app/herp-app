import type { IMigrationOperation } from 'herp-types';
import { configEventSource } from './configEventSource.js';

/**
 * The one source pattern the whole system announces configuration changes under. It is matched by
 * prefix on the client, so the segments are a hierarchy and their order is the contract: a listener
 * on `["menu"]` must see every menu, one on `["menu","his"]` only that bundle's.
 */
describe('configEventSource', () => {

    const operation = (action: string, params: Record<string, unknown>): IMigrationOperation =>
        ({ action, params } as IMigrationOperation);


    it('names the type, the bundle and the object', () => {
        expect(configEventSource(operation('ensureMenu', { name: 'shipping', bundle: 'his' })))
            .toEqual(['menu', 'his', 'shipping']);
    });


    // A delete carries no hid — it is identified by name and bundle — and used to be dropped
    // silently, so a removed menu stayed in every open sidebar.
    it('announces a removal the same way as a change', () => {
        expect(configEventSource(operation('removeMenu', { name: 'shipping', bundle: 'his' })))
            .toEqual(['menu', 'his', 'shipping']);
    });


    it('covers every config type by its verb', () => {
        const cases: Array<[string, string]> = [
            ['ensureView', 'view'],
            ['ensureForm', 'form'],
            ['ensureDisplay', 'display'],
            ['ensureDashboard', 'dashboard'],
            ['ensureLayout', 'layout'],
            ['ensurePersona', 'persona'],
            ['ensureFieldWidget', 'fieldWidget'],
            ['ensureAssetType', 'assetType'],
            ['ensureTimeline', 'timeline'],
            ['ensureWorkflow', 'workflow'],
            ['ensureEntity', 'entity'],
            ['ensureField', 'field'],
        ];

        for (const [action, type] of cases) {
            expect(configEventSource(operation(action, { name: 'x', bundle: 'his' })))
                .toEqual([type, 'his', 'x']);
        }
    });


    // A bundle has no bundle above it, so its own name takes the second position and
    // `["bundle","shipping"]` reads as "this bundle".
    it('puts a bundle under its own name', () => {
        expect(configEventSource(operation('ensureBundle', { name: 'shipping' })))
            .toEqual(['bundle', 'shipping']);
    });


    // What changed for anyone watching is the entity, not the field: a form or view renders the
    // entity, and nothing subscribes to a single field.
    it('reports a field operation as a change to its entity', () => {
        expect(configEventSource(operation('addField', { name: 'tracking', entity: 'parcel', bundle: 'his' })))
            .toEqual(['entity', 'his', 'parcel']);
        expect(configEventSource(operation('removeField', { name: 'tracking', entity: 'parcel', bundle: 'his' })))
            .toEqual(['entity', 'his', 'parcel']);
        expect(configEventSource(operation('changeFieldType', { name: 'tracking', entity: 'parcel', bundle: 'his' })))
            .toEqual(['entity', 'his', 'parcel']);
        expect(configEventSource(operation('ensureFieldInEntity', { entity: 'parcel', bundle: 'his' })))
            .toEqual(['entity', 'his', 'parcel']);
    });


    // A translation is one file per bundle and language; there is no name to give.
    it('identifies a translation by its language', () => {
        expect(configEventSource(operation('ensureTranslation', { bundle: 'his', language: 'de' })))
            .toEqual(['translation', 'his', 'de']);
    });


    // A data migration changes no configuration object; announcing one under an invented name would
    // make listeners refetch configs that did not change.
    it('says nothing about an operation that names no config object', () => {
        expect(configEventSource(operation('script', { path: 'x.js' }))).toBeUndefined();
        expect(configEventSource(operation('databaseScript', { collection: 'x' }))).toBeUndefined();
    });


    // The bundle is what a listener narrows on; without it the event is still worth sending, just
    // less specific.
    it('degrades to the type alone when the operation names no bundle', () => {
        expect(configEventSource(operation('ensureMenu', { name: 'shipping' }))).toEqual(['menu']);
    });


    it('survives an operation without parameters', () => {
        expect(configEventSource({ action: 'ensureMenu' } as IMigrationOperation)).toBeUndefined();
    });
});
