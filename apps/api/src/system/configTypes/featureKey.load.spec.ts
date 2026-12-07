import { jest } from '@jest/globals';
import type { IMigrationOperation } from 'herp-types';
import TestSetup from '../../../test/TestSetup.js';
import { FIXTURE_BUNDLE, FIXTURE_BUNDLE_HID, FIXTURE_FEATURE_HID, fixtureHid } from '../../../test/configTree/configTree.js';
import { minimalDocumentOf, ofFeature } from '../../../test/configTypes/featureKeyField.js';
import CounterService from '../counters/CounterService.js';
import type { IValues } from '../fields/BaseCollection.js';
import type { IFields } from '../fields/fields/index.js';
import FieldService from '../fields/FieldService.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import TranslationService from '../translations/TranslationService.js';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { carriesFeatureKey } from './defineConfigType.js';

/**
 * @file The key `feature` at a load. A document of a bundle names the feature it belongs to in
 * `feature`. A reload of its type has to hold the document with that key and must not write its
 * yml back. A schema that does not know the key drops it: the held document has none, and the load
 * writes the document back without it, which takes the key out of the yml. So every type that
 * carries the key is held here, through the reload of its runtime (`runtimeOf(type).reload()`).
 *
 * Every row loads two documents of its type, one of the feature and one of the core
 * (`minimalDocumentOf`). The document of the core gets no key and no default, and is not written
 * back. A load that has to write a document back for another reason (it has no `_hid` yet) writes
 * the key with it, right after `bundle`.
 *
 * Three shapes a hand may type pin what the load does with them, on a menu: an empty `feature:` is
 * written back without the key, upper-case hex is written back in lower case, and a hid of another
 * type is written back as a Feature hid. A value that is no hid keeps the whole document out of
 * its registry, as a broken `bundle` does, with a line in the system log (setConfiguration).
 *
 * A field has no schema class of its own. A plain load keeps the key, because a field holds its yml
 * as it is. Two paths build the field again through its schema and lose a key the schema does not
 * know: a second definition of the same name and bundle, and an update of the field. The key is
 * checked when the field is made: an empty `feature:` names no feature and the field still loads,
 * and a value that is no hid of a feature keeps the field out of its registry, with a line in the
 * system log. Neither writes the yml back.
 *
 * A counter is never built at a load: CounterService reads its yml as it is on every call. A
 * translation does not carry the key (one document per bundle and language). A key set by hand
 * there stays in the yml, because that load never writes back.
 *
 * ConfigurationDAO.set is the mock of TestSetup, so a write back shows as a call and writes no file.
 */

const B = FIXTURE_BUNDLE_HID;
const FEATURE = FIXTURE_FEATURE_HID;

const REGISTRY = ConfigTypeRegistry.getInstance();

/**
 * The types a service builds through a schema class at a load, each with the type whose runtime
 * reloads it: an embedded layout is loaded by the service of the layouts.
 */
const LOADED_BY: Readonly<Record<string, string>> = {
    entity: 'entity', menu: 'menu', persona: 'persona', layout: 'layout', layoutEmbedded: 'layout', form: 'form', view: 'view', display: 'display',
    dashboard: 'dashboard', assetType: 'assetType', fieldWidgetType: 'fieldWidgetType', fieldWidget: 'fieldWidget', timeline: 'timeline', workflow: 'workflow',
};

/** The types that carry the key and are not built through a schema class at a load. Each has rows of its own below. */
const OWN_ROWS = ['counter', 'field'];


describe('the key feature at a load', () => {
    const test = new TestSetup();
    let restoreLog: () => void = () => undefined;
    /** The types a row reloaded. They are reloaded again after it, without its documents. */
    let reloaded: Array<string> = [];

    beforeAll(async () => {
        test.addConfiguration({ _hid: B, type: 'bundle', name: FIXTURE_BUNDLE, label: 'Safety net' });
        await test.beforeAll();
        const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        restoreLog = () => spy.mockRestore();
    });

    afterAll(async () => {
        restoreLog();
        await test.afterAll();
    });

    afterEach(async () => {
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementation(async (type: string) => test.configurations.filter((item) => item.type === type));
        for (const type of reloaded) {
            await (await REGISTRY.runtimeOf(type)).reload?.();
        }
        reloaded = [];
        await test.afterEach();
    });

    /** The document of the core of a row. */
    function coreDocument(type: string): IValues {
        return minimalDocumentOf(type, { name: 'ofCore', hex: 'anySibling' });
    }

    /** The document of the feature of a row. `feature` is what its yml holds for the key. */
    function featureDocument(type: string, feature: unknown = FEATURE): IValues {
        return ofFeature(minimalDocumentOf(type, { name: 'ofFeature', hex: 'anyDoc' }), feature);
    }

    /** The configuration holds these documents besides what the test setup holds. Then the type is reloaded. */
    async function load(type: string, documents: Array<IValues>): Promise<void> {
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementation(
            async (asked: string) => [...test.configurations, ...documents].filter((item) => item.type === asked),
        );
        test.mocks.ConfigurationDAO.set.mockClear();
        reloaded.push(type);
        const runtime = await REGISTRY.runtimeOf(type);
        if (!runtime.reload) {
            throw new Error(`the runtime of ${type} has no reload`);
        }
        await runtime.reload();
    }

    /** The key of the document as the service of its type holds it: its value, or 'no key', or 'not held'. */
    async function heldKey(type: string, hid: unknown): Promise<unknown> {
        const held = await (await REGISTRY.runtimeOf(type)).getById(String(hid));
        if (!held) {
            return 'not held';
        }
        const values = held.cloneValues();
        return 'feature' in values ? values.feature : 'no key';
    }

    /** Every document the load wrote back. */
    function written(): Array<IValues> {
        return (test.mocks.ConfigurationDAO.set.mock.calls as Array<[IValues]>).map(([document]) => document);
    }

    /** What the load wrote back of a document: per write, the key `feature` the written document holds, or 'no key'. */
    function writtenBack(hid: unknown): Array<unknown> {
        return written().filter((document) => String(document._hid) === String(hid)).map((document) => ('feature' in document ? document.feature : 'no key'));
    }


    it('holds a row of every type that carries the key', () => {
        const carrying = REGISTRY.list().filter(carriesFeatureKey).map((descriptor) => descriptor.type).sort();
        expect([...Object.keys(LOADED_BY), ...OWN_ROWS].sort()).toEqual(carrying);
    });

    describe.each(Object.entries(LOADED_BY))('%s', (type, loadedBy) => {

        it('a document of a feature is held with its key, and the load does not write it back', async () => {
            const document = featureDocument(type);
            await load(loadedBy, [document, coreDocument(type)]);
            expect({ held: await heldKey(type, document._hid), writtenBack: writtenBack(document._hid) }).toEqual({ held: FEATURE, writtenBack: [] });
        });

        it('a document of the core gets no key, and the load does not write it back', async () => {
            const document = coreDocument(type);
            await load(loadedBy, [featureDocument(type), document]);
            expect({ held: await heldKey(type, document._hid), writtenBack: writtenBack(document._hid) }).toEqual({ held: 'no key', writtenBack: [] });
        });

        it('a load that writes the document back for another reason writes the key with it, right after bundle', async () => {
            // Without a hid: the build makes one, so the load has to write the document back.
            const { _hid, ...withoutHid } = featureDocument(type);
            expect(_hid).toBeDefined();
            await load(loadedBy, [withoutHid]);

            const writes = written().filter((document) => document.type === type && document.name === withoutHid.name);
            expect(writes.map((document) => Object.keys(document).slice(0, 4))).toEqual([['_hid', 'type', 'bundle', 'feature']]);
            expect(writes.map((document) => document.feature)).toEqual([FEATURE]);
            expect(await heldKey(type, writes[0]._hid)).toBe(FEATURE);
        });
    });

    describe('menu: what a hand may type', () => {
        const hex = FEATURE.split('.')[1];

        async function loaded(feature: unknown): Promise<{ held: unknown; writtenBack: Array<unknown> }> {
            const document = featureDocument('menu', feature);
            await load('menu', [document]);
            return { held: await heldKey('menu', document._hid), writtenBack: writtenBack(document._hid) };
        }

        it('an empty key is a document of the core: the load writes it back without the key', async () => {
            expect(await loaded(null)).toEqual({ held: 'no key', writtenBack: ['no key'] });
        });

        it('upper-case hex is the same feature: the load writes the key back in lower case', async () => {
            expect(await loaded(`Feature.${hex.toUpperCase()}`)).toEqual({ held: FEATURE, writtenBack: [FEATURE] });
        });

        it('a hid of another type is taken as the hid of a feature: the load writes it back as one', async () => {
            expect(await loaded(`Entity.${hex}`)).toEqual({ held: FEATURE, writtenBack: [FEATURE] });
        });

        it('a value that is no hid keeps the document out of its registry: the system log names it, and nothing is written', async () => {
            const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log');
            try {
                expect(await loaded('tracking')).toEqual({ held: 'not held', writtenBack: [] });
                const lines = log.mock.calls.map(([entry]) => entry.message).filter((message) => message.startsWith('The menu "ofFeature"'));
                expect(lines).toHaveLength(1);
                expect(lines[0].startsWith(`The menu "ofFeature" of the bundle ${B} is not loaded: `)).toBe(true);
                expect(lines[0]).toContain('[feature]');
            } finally {
                log.mockRestore();
            }
        });
    });

    describe('field', () => {
        const NOTE = fixtureHid('Field__string', 'anyDoc');

        /** A field of the feature. */
        function note(label: string = 'Note'): IValues {
            return { ...ofFeature(minimalDocumentOf('field', { name: 'note' })), label };
        }

        it('a plain load holds the key of a field of a feature and writes nothing back', async () => {
            await load('field', [note()]);
            expect({ held: await heldKey('field', NOTE), writtenBack: writtenBack(NOTE) }).toEqual({ held: FEATURE, writtenBack: [] });
        });

        it('a field of the core gets no key, and the load does not write it back', async () => {
            await load('field', [minimalDocumentOf('field', { name: 'note' })]);
            expect({ held: await heldKey('field', NOTE), writtenBack: writtenBack(NOTE) }).toEqual({ held: 'no key', writtenBack: [] });
        });

        // The yml of a field is checked when the field is made, also on a plain load.
        it.each<[string, null | string]>([['null', null], ['an empty text', '']])(
            'a field whose yml holds an empty key (%s) loads as a field of the core, and the load does not write it back', async (_title, empty) => {
                await load('field', [ofFeature(minimalDocumentOf('field', { name: 'note' }), empty)]);

                const held = FieldService.getInstance().getFieldById(NOTE);
                expect(held?.name).toBe('note');
                // A field holds its yml as it is, so the empty key may still be there. It names no feature.
                expect(held.cloneValues().feature ?? '').toBe('');
                expect(writtenBack(NOTE)).toEqual([]);
            });

        it.each<[string, string]>([
            ['a name', 'tracking'],
            ['a hid that is too short', 'Feature.6b0c'],
            ['the hid of an entity', fixtureHid('Entity', 'feature')],
        ])('a field whose yml holds %s for the key is not loaded: the system log names it, and nothing is written', async (_title, value) => {
            const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log');
            try {
                await load('field', [ofFeature(minimalDocumentOf('field', { name: 'note' }), value)]);

                expect({ held: await heldKey('field', NOTE), writtenBack: writtenBack(NOTE) }).toEqual({ held: 'not held', writtenBack: [] });
                const lines = log.mock.calls.map(([entry]) => entry.message).filter((message) => message.startsWith('The field "note" is not loaded'));
                expect(lines).toHaveLength(1);
                expect(lines[0]).toContain('Feature');
            } finally {
                log.mockRestore();
            }
        });

        it('a second definition of the same name and bundle keeps the key', async () => {
            await load('field', [note(), note('Note, defined again')]);
            const held = FieldService.getInstance().getFieldById(NOTE).cloneValues();
            expect({ label: held.label, feature: held.feature, writtenBack: writtenBack(NOTE) }).toEqual({ label: 'Note, defined again', feature: FEATURE, writtenBack: [] });
        });

        it('an update of a loaded field keeps the key in the held field, and its save hands none on to the writer', async () => {
            await load('field', [note()]);
            test.mocks.MigrationService.createAndApplyMigration.mockClear();
            // What the client sends here: the field without the key.
            const { feature, ...sent } = note('Note, saved');
            expect(feature).toBe(FEATURE);

            await FieldService.getInstance().updateField(NOTE, sent as IFields);

            const held = FieldService.getInstance().getFieldById(NOTE).cloneValues();
            expect({ label: held.label, feature: held.feature }).toEqual({ label: 'Note, saved', feature: FEATURE });
            // The save hands no key on to the writer (FieldService), so the writer leaves the yml alone.
            const saves = test.mocks.MigrationService.createAndApplyMigration.mock.calls as Array<[string, string, string, Array<IMigrationOperation>]>;
            const operations = saves.flatMap(([, , , saved]) => saved).filter((operation) => operation.action === 'ensureField');
            expect(operations.map((operation) => 'feature' in operation.params)).toEqual([false]);
        });
    });

    describe('counter', () => {
        it('is read as its yml holds it on every call: the key is there, and nothing is written back', async () => {
            const counter = ofFeature(minimalDocumentOf('counter', { name: 'parcelNumbers' }));
            test.mocks.ConfigurationService.getConfigurationsByType.mockImplementation(async (asked: string) => [counter].filter((item) => item.type === asked));
            test.mocks.ConfigurationDAO.set.mockClear();

            const definition = await CounterService.getInstance().getDefinition('parcelNumbers');

            expect(definition).toEqual(counter);
            expect(definition).toHaveProperty('feature', FEATURE);
            expect(test.mocks.ConfigurationDAO.set).not.toHaveBeenCalled();
        });
    });

    describe('translation, which does not carry the key', () => {
        it('loads a document with a key set by hand, and never writes it back', async () => {
            const translation = { _hid: fixtureHid('Translation', 'anyDoc'), type: 'translation', bundle: B, feature: FEATURE, language: 'de', strings: { Parcel: 'Paket' } };
            await load('translation', [translation]);

            expect(TranslationService.getInstance().translate('de', 'Parcel')).toBe('Paket');
            expect(test.mocks.ConfigurationDAO.set).not.toHaveBeenCalled();
        });
    });
});
