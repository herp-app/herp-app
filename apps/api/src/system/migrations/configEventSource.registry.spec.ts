import _ from 'lodash';
import { CONFIG_TYPES } from 'herp-types';
import type { IMigrationOperation } from 'herp-types';
import { fixtureHid } from '../../../test/configSafetyNet/configTree.js';
import { everyRowProbe, rowProbe } from '../../../test/configTypes/probeDescriptors.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import { configEvents } from './configEventSource.js';

/**
 * @file configEvents asks ConfigTypeRegistry first (B2c): a document of a registered type is named by
 * its descriptor's identity param, every other one as before (NAME_PARAM_BY_TYPE, else `name`). With
 * every migration type registered as its CONFIG_TYPES row states it, every operation announces what
 * it announced before; probes named otherwise show that the registry is asked, ahead of the legacy
 * table, and that a field inside an entity, a bundle and a rename keep their own naming; the built-in
 * counter (Q3, BQ3), which no legacy table knows, by its name; the built-in translation by its
 * language, as the legacy table names it with the registry emptied; the built-in bundle by its own
 * branch, whichever way it is registered; the built-in entity by its name, also through the instructions
 * that stay by name, and as the entity a field inside it changes; the built-in field as a field and the
 * entity that lists it, also through the instructions that stay by name. Probes are registered inside a
 * test and removed again with `resetForTests`.
 */

const operation = (action: string, params: Record<string, unknown>): IMigrationOperation => ({ action, params } as IMigrationOperation);
const sourcesOf = (op: IMigrationOperation): Array<Array<string>> => configEvents(op).map((event) => event.source);

const COUNTER_HID = fixtureHid('Counter', 'counter');

/** Every action a migration knows: ensure/remove of each migration type and the other instructions. */
const ACTIONS: Array<string> = [
    ...CONFIG_TYPES.flatMap((row) => (row.migration ? [`ensure${_.upperFirst(row.type)}`, `remove${_.upperFirst(row.type)}`] : [])),
    'createEntity', 'renameEntity', 'ensureFieldInEntity', 'addField', 'renameField', 'changeFieldType', 'setDefault',
    'script', 'databaseScript',
];

/** Params naming the object every way an operation can, and the same with parts left out. */
const PARAMS: Array<Record<string, unknown>> = [
    {
        name: 'parcels', language: 'de', bundle: 'his', _hid: fixtureHid('Menu', 'menuDoc'),
        entity: 'parcel', entityHid: fixtureHid('Entity', 'entity'), from: 'old', to: 'new',
    },
    { name: 'parcels', bundle: 'his' },
    { language: 'de', bundle: 'his' },
    { name: 'parcels' },
];


describe('configEvents asks ConfigTypeRegistry first (B2c)', () => {
    const registry = ConfigTypeRegistry.getInstance();

    afterEach(() => {
        registry.resetForTests();
    });


    it('every migration type registered as its row states it: every operation announces the same events', () => {
        const operations = ACTIONS.flatMap((action) => PARAMS.map((params) => operation(action, params)));
        registry.resetForTests([]);
        const unregistered = operations.map((op) => configEvents(op));
        expect(unregistered.filter((events) => events.length > 0).length).toBeGreaterThan(operations.length / 2);

        registry.resetForTests(everyRowProbe());
        expect(operations.map((op) => configEvents(op))).toEqual(unregistered);

        // The built-in types say the same.
        registry.resetForTests();
        expect(operations.map((op) => configEvents(op))).toEqual(unregistered);
    });


    it('a registered type is named by its descriptor, ahead of the legacy table', () => {
        const ensure = operation('ensureTranslation', { bundle: 'his', language: 'de', name: 'strings' });
        // The built-in translation by its language, and the legacy table the same with the registry emptied.
        expect(sourcesOf(ensure)).toEqual([['translation', 'his', 'de']]);
        registry.resetForTests([]);
        expect(sourcesOf(ensure)).toEqual([['translation', 'his', 'de']]);

        registry.resetForTests([rowProbe('translation', 'name')]);
        expect(sourcesOf(ensure)).toEqual([['translation', 'his', 'strings']]);
    });


    it('a registered type the legacy table does not know is named by its identity', () => {
        registry.resetForTests([]);
        const ensure = operation('ensureCounter', { bundle: 'his', name: 'parcelNumber', language: 'de', _hid: COUNTER_HID });
        const remove = operation('removeCounter', { bundle: 'his', name: 'parcelNumber', language: 'de' });
        expect([...sourcesOf(ensure), ...sourcesOf(remove)]).toEqual([
            ['counter', 'his', 'parcelNumber', COUNTER_HID], ['counter', 'his', 'parcelNumber'],
        ]);

        registry.resetForTests([rowProbe('counter', 'language', { migration: true })]);
        expect([...sourcesOf(ensure), ...sourcesOf(remove)]).toEqual([
            ['counter', 'his', 'de', COUNTER_HID], ['counter', 'his', 'de'],
        ]);

        // The built-in counter, named by its name.
        registry.resetForTests();
        expect(configEvents(remove)).toEqual([{ source: ['counter', 'his', 'parcelNumber'], action: 'delete', hid: undefined }]);
    });


    it('a field inside an entity, a bundle and a rename keep their own naming, whatever the descriptor says', () => {
        const params = PARAMS[0];
        const operations = ['ensureField', 'ensureFieldInEntity', 'addField', 'removeField', 'renameField', 'setDefault', 'ensureBundle', 'renameEntity']
            .map((action) => operation(action, params));
        registry.resetForTests([]);
        const unregistered = operations.map((op) => configEvents(op));

        registry.resetForTests((['field', 'entity', 'bundle'] as const).map((type) => rowProbe(type, 'language')));
        expect(operations.map((op) => configEvents(op))).toEqual(unregistered);

        // The built-in bundle says the same.
        registry.resetForTests();
        expect(registry.operationFor('ensureBundle')?.descriptor.type).toBe('bundle');
        expect(operations.map((op) => configEvents(op))).toEqual(unregistered);
    });

    it('the built-in entity is announced as with the registry emptied, through its own actions and the instructions by name', () => {
        const hid = fixtureHid('Entity', 'entity');
        const params = { name: 'parcels', bundle: 'his', _hid: hid, entity: 'parcel', from: 'old', to: 'new' };
        const operations = ['ensureEntity', 'removeEntity', 'createEntity', 'renameEntity', 'addField', 'ensureFieldInEntity']
            .map((action) => operation(action, params));
        registry.resetForTests([]);
        const unregistered = operations.map((op) => configEvents(op));

        registry.resetForTests();
        expect(registry.operationFor('ensureEntity')?.descriptor.type).toBe('entity');
        expect(operations.map((op) => configEvents(op))).toEqual(unregistered);
        expect(unregistered[0]).toEqual([{ source: ['entity', 'his', 'parcels', hid], action: 'update', hid }]);
    });

    it('the built-in field is announced as with the registry emptied, on its own and inside an entity, through its own actions and the instructions by name', () => {
        const hid = fixtureHid('Field__string', 'field');
        const standalone = { name: 'note', bundle: 'his', _hid: hid };
        const docked = { ...standalone, entity: 'parcel', entityHid: fixtureHid('Entity', 'entity'), from: 'old', to: 'new' };
        const operations = [
            operation('ensureField', standalone), operation('ensureField', docked), operation('removeField', docked), operation('ensureFieldInEntity', docked),
            operation('addField', docked), operation('renameField', docked), operation('changeFieldType', docked), operation('setDefault', docked),
        ];
        registry.resetForTests([]);
        const unregistered = operations.map((op) => configEvents(op));

        registry.resetForTests();
        expect(registry.operationFor('ensureField')?.descriptor.type).toBe('field');
        expect(operations.map((op) => configEvents(op))).toEqual(unregistered);
        expect(unregistered[0]).toEqual([{ source: ['field', 'his', 'note', hid], action: 'update', hid }]);
    });
});
