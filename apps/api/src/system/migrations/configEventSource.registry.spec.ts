import _ from 'lodash';
import { CONFIG_TYPES } from 'herp-types';
import type { IMigrationOperation } from 'herp-types';
import { fixtureHid } from '../../../test/configSafetyNet/configTree.js';
import { everyRowProbe, rowProbe } from '../../../test/configTypes/probeDescriptors.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import { configEvents, type IConfigEvent } from './configEventSource.js';

/**
 * @file configEvents asks ConfigTypeRegistry first (B2c): a document of a registered type is named by
 * its descriptor's identity param, every other one as before (NAME_PARAM_BY_TYPE, else `name`). With
 * every migration type registered as its CONFIG_TYPES row states it, as probes and as the built-in
 * types, every operation announces the events pinned here; probes named otherwise show that the
 * registry is asked, ahead of the legacy table, and that a field inside an entity, a bundle and a
 * rename keep their own naming; the built-in counter (Q3, BQ3), which no legacy table knows, by its
 * name; the built-in translation by its language, as the legacy table names it with the registry
 * emptied; the built-in bundle by its own branch, whichever way it is registered; the built-in entity
 * by its name, also through the instructions that stay by name, and as the entity a field inside it
 * changes; the built-in field as a field and the entity that lists it, also through the instructions
 * that stay by name. Probes are registered inside a test and removed again with `resetForTests`.
 */

const operation = (action: string, params: Record<string, unknown>): IMigrationOperation => ({ action, params } as IMigrationOperation);
const sourcesOf = (op: IMigrationOperation): Array<Array<string>> => configEvents(op).map((event) => event.source);

const COUNTER_HID = fixtureHid('Counter', 'counter');
const HID = fixtureHid('Menu', 'menuDoc');
const ENTITY_HID = fixtureHid('Entity', 'entity');

/** Every action a migration knows: ensure/remove of each migration type and the other instructions. */
const ACTIONS: Array<string> = [
    ...CONFIG_TYPES.flatMap((row) => (row.migration ? [`ensure${_.upperFirst(row.type)}`, `remove${_.upperFirst(row.type)}`] : [])),
    'createEntity', 'renameEntity', 'ensureFieldInEntity', 'addField', 'renameField', 'changeFieldType', 'setDefault',
    'script', 'databaseScript',
];

/** Params naming the object every way an operation can, and the same with parts left out. */
const PARAMS: Array<Record<string, unknown>> = [
    {
        name: 'parcels', language: 'de', bundle: 'his', _hid: HID,
        entity: 'parcel', entityHid: ENTITY_HID, from: 'old', to: 'new',
    },
    { name: 'parcels', bundle: 'his' },
    { language: 'de', bundle: 'his' },
    { name: 'parcels' },
];

/** One announcement of `source`, its hid as the last segment where it has one. */
const event = (action: IConfigEvent['action'], source: Array<string>, hid?: string): IConfigEvent => ({
    source: hid ? [...source, hid] : source, action, hid,
});

/** What a document of `type` announces with each of PARAMS: a translation named by its language, every other one by its name. */
function documentEvents(type: string, action: IConfigEvent['action']): Array<Array<IConfigEvent>> {
    const byLanguage = type === 'translation';
    return [
        [event(action, [type, 'his', byLanguage ? 'de' : 'parcels'], HID)],
        [event(action, byLanguage ? [type, 'his'] : [type, 'his', 'parcels'])],
        [event(action, byLanguage ? [type, 'his', 'de'] : [type, 'his'])],
        [event(action, [type])],
    ];
}

/** What a field inside an entity announces with each of PARAMS: the field, and the entity that lists it. */
function fieldEvents(action: IConfigEvent['action']): Array<Array<IConfigEvent>> {
    return [
        [event(action, ['field', 'his', 'parcels'], HID), event('update', ['entity', 'his', 'parcel'], ENTITY_HID)],
        [event(action, ['field', 'his', 'parcels'])],
        [],
        [event(action, ['field'])],
    ];
}

/** What a bundle announces with each of PARAMS: its own name is the second segment. */
function bundleEvents(action: IConfigEvent['action']): Array<Array<IConfigEvent>> {
    return [
        [event(action, ['bundle', 'parcels'], HID)],
        [event(action, ['bundle', 'parcels'])],
        [event(action, ['bundle'])],
        [event(action, ['bundle', 'parcels'])],
    ];
}

/** Every migration type but the bundle and the field, which announce their own way. */
const DOCUMENT_TYPES = CONFIG_TYPES.flatMap((row) => (row.migration && row.type !== 'bundle' && row.type !== 'field' ? [row.type] : []));

/** What every action of ACTIONS announces with each of PARAMS, pinned. */
const PINNED_EVENTS: Record<string, Array<Array<IConfigEvent>>> = {
    ...Object.fromEntries(DOCUMENT_TYPES.flatMap((type) => [
        [`ensure${_.upperFirst(type)}`, documentEvents(type, 'update')],
        [`remove${_.upperFirst(type)}`, documentEvents(type, 'delete')],
    ])),
    ensureBundle: bundleEvents('update'),
    removeBundle: bundleEvents('delete'),
    ensureField: fieldEvents('update'),
    removeField: fieldEvents('delete'),
    createEntity: documentEvents('entity', 'create'),
    // A rename: a delete on the name that is gone and an update on the new one; nothing without both.
    renameEntity: [[event('delete', ['entity', 'his', 'old']), event('update', ['entity', 'his', 'new'], HID)], [], [], []],
    ensureFieldInEntity: fieldEvents('update'),
    addField: fieldEvents('create'),
    renameField: [[
        event('delete', ['field', 'his', 'old']), event('update', ['field', 'his', 'new'], HID), event('update', ['entity', 'his', 'parcel'], ENTITY_HID),
    ], [], [], []],
    changeFieldType: fieldEvents('update'),
    setDefault: fieldEvents('update'),
    // No type in the verb: the data-tier operations announce nothing.
    script: [[], [], [], []],
    databaseScript: [[], [], [], []],
};


describe('configEvents asks ConfigTypeRegistry first (B2c)', () => {
    const registry = ConfigTypeRegistry.getInstance();

    afterEach(() => {
        registry.resetForTests();
    });


    it('every migration type registered as its row states it: every operation announces its pinned events', () => {
        expect(Object.keys(PINNED_EVENTS).sort()).toEqual([...ACTIONS].sort());
        const announced = (): Array<Array<Array<IConfigEvent>>> => ACTIONS.map((action) => PARAMS.map((params) => configEvents(operation(action, params))));
        const pinned = ACTIONS.map((action) => PINNED_EVENTS[action]);

        registry.resetForTests(everyRowProbe());
        expect(announced()).toEqual(pinned);

        // The built-in types say the same.
        registry.resetForTests();
        expect(announced()).toEqual(pinned);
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
        const actions = ['ensureField', 'ensureFieldInEntity', 'addField', 'removeField', 'renameField', 'setDefault', 'ensureBundle', 'renameEntity'];
        const operations = actions.map((action) => operation(action, PARAMS[0]));
        const pinned = actions.map((action) => PINNED_EVENTS[action][0]);

        registry.resetForTests((['field', 'entity', 'bundle'] as const).map((type) => rowProbe(type, 'language')));
        expect(operations.map((op) => configEvents(op))).toEqual(pinned);

        // The built-in bundle says the same.
        registry.resetForTests();
        expect(registry.operationFor('ensureBundle')?.descriptor.type).toBe('bundle');
        expect(operations.map((op) => configEvents(op))).toEqual(pinned);
    });

    it('the built-in entity is announced by its name, through its own actions and the instructions by name', () => {
        const hid = ENTITY_HID;
        const params = { name: 'parcels', bundle: 'his', _hid: hid, entity: 'parcel', from: 'old', to: 'new' };
        const operations = ['ensureEntity', 'removeEntity', 'createEntity', 'renameEntity', 'addField', 'ensureFieldInEntity']
            .map((action) => operation(action, params));

        expect(registry.operationFor('ensureEntity')?.descriptor.type).toBe('entity');
        expect(operations.map((op) => configEvents(op))).toEqual([
            [event('update', ['entity', 'his', 'parcels'], hid)],
            [event('delete', ['entity', 'his', 'parcels'], hid)],
            [event('create', ['entity', 'his', 'parcels'], hid)],
            [event('delete', ['entity', 'his', 'old']), event('update', ['entity', 'his', 'new'], hid)],
            // A field inside it: the field (named by the operation's name) and the entity, which has no hid here.
            [event('create', ['field', 'his', 'parcels'], hid), event('update', ['entity', 'his', 'parcel'])],
            [event('update', ['field', 'his', 'parcels'], hid), event('update', ['entity', 'his', 'parcel'])],
        ]);
    });

    it('the built-in field is announced on its own and inside an entity, through its own actions and the instructions by name', () => {
        const hid = fixtureHid('Field__string', 'field');
        const standalone = { name: 'note', bundle: 'his', _hid: hid };
        const docked = { ...standalone, entity: 'parcel', entityHid: ENTITY_HID, from: 'old', to: 'new' };
        const operations = [
            operation('ensureField', standalone), operation('ensureField', docked), operation('removeField', docked), operation('ensureFieldInEntity', docked),
            operation('addField', docked), operation('renameField', docked), operation('changeFieldType', docked), operation('setDefault', docked),
        ];
        const entity = event('update', ['entity', 'his', 'parcel'], ENTITY_HID);

        expect(registry.operationFor('ensureField')?.descriptor.type).toBe('field');
        expect(operations.map((op) => configEvents(op))).toEqual([
            [event('update', ['field', 'his', 'note'], hid)],
            [event('update', ['field', 'his', 'note'], hid), entity],
            [event('delete', ['field', 'his', 'note'], hid), entity],
            [event('update', ['field', 'his', 'note'], hid), entity],
            [event('create', ['field', 'his', 'note'], hid), entity],
            [event('delete', ['field', 'his', 'old']), event('update', ['field', 'his', 'new'], hid), entity],
            [event('update', ['field', 'his', 'note'], hid), entity],
            [event('update', ['field', 'his', 'note'], hid), entity],
        ]);
    });
});
