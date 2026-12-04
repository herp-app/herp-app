import { jest } from '@jest/globals';
import TestSetup from '../../../test/TestSetup.js';
import { FIXTURE_BUNDLE_HID, fixtureHid } from '../../../test/configTree/configTree.js';
import { MINIMAL_DOCUMENT_TYPES, expectFeatureKeyField, featureKeyFieldProblems, minimalDocumentOf, ofFeature } from '../../../test/configTypes/featureKeyField.js';
import SystemConfigurationService from '../configurations/SystemConfigurationService.js';
import type { IValues } from '../fields/BaseCollection.js';
import type Field from '../fields/Field.js';
import FieldReference from '../fields/fields/FieldReference.js';
import FieldString from '../fields/fields/FieldString.js';
import FieldService from '../fields/FieldService.js';
import Schema from '../schemas/Schema.js';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { carriesFeatureKey } from './defineConfigType.js';

/**
 * @file The check of the check. `expectFeatureKeyField` (test/configTypes/featureKeyField.ts) is
 * what the schema spec of every type that carries the key `feature` runs. This spec holds it on
 * schemas made here: it passes a schema with the system field right after `bundle`, and it names
 * each thing a schema can get wrong with a line of its own. A missing field is one line and
 * nothing else. A minimal document that cannot show the key is named before any other check.
 * The file also hands out the minimal documents: one for every type that carries the key, each as
 * its real schema keeps it at a load, and `ofFeature`, which puts the key where a writer puts it.
 */

const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
const FEATURE = fixtureHid('Feature', 'feature');
const OTHER_FEATURE = fixtureHid('Feature', 'featureSibling');

/** A document of the core as a load keeps it. */
const DOCUMENT: IValues = { _hid: fixtureHid('Probe', 'anyDoc'), type: 'probe', bundle: FIXTURE_BUNDLE_HID, name: 'probe', label: 'Probe' };

describe('expectFeatureKeyField, the check of a schema for the key feature', () => {
    const test = new TestSetup();
    let restoreLog: () => void = () => undefined;

    beforeAll(async () => {
        await test.beforeAll();
        const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        restoreLog = () => spy.mockRestore();
    });

    afterAll(async () => {
        restoreLog();
        await test.afterAll();
    });

    function systemField(name: string): Field {
        return FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid('field', 'system', name));
    }

    /** A reference field named `feature` that is not the system field. */
    function ownField(extra: Record<string, unknown> = {}, type: string = 'Feature'): Field {
        return new FieldReference({ type: 'field', bundle: SYSTEM_BUNDLE, fieldType: 'reference', name: 'feature', label: 'Feature', optional: true, reference: { type }, ...extra });
    }

    /** A schema like the one of a config type. `feature` is the field of the key, put right after `bundle` or at the end. */
    function probeSchema(feature?: Field, place: 'after bundle' | 'at the end' = 'after bundle'): Schema {
        const schema = new Schema('Probe');
        schema.setField('type', systemField('type'));
        schema.setField('bundle', systemField('bundle'));
        if (feature && place === 'after bundle') {
            schema.setField('feature', feature);
        }
        schema.setField('name', systemField('name'));
        schema.setField('label', systemField('label'));
        if (feature && place === 'at the end') {
            schema.setField('feature', feature);
        }
        return schema;
    }

    it('passes a schema with the system field right after bundle', () => {
        expect(featureKeyFieldProblems(probeSchema(systemField('feature')), DOCUMENT)).toEqual([]);
        expectFeatureKeyField(probeSchema(systemField('feature')), DOCUMENT);
    });

    it('names a missing field with how to attach it, and nothing else', () => {
        expect(featureKeyFieldProblems(probeSchema(), DOCUMENT)).toEqual([
            'the schema "Probe" has no field "feature": a load drops the key from the yml and from the held document. Attach the system field right after "bundle": '
            + 'this.setField("feature", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "feature")))',
        ]);
    });

    it('fails as an expectation with every line', () => {
        expect(() => expectFeatureKeyField(probeSchema(), DOCUMENT)).toThrow(/the schema \\?"Probe\\?" has no field \\?"feature\\?"/);
        expect(() => expectFeatureKeyField(probeSchema(ownField()), DOCUMENT)).toThrow(/an update that sends null does not keep the stored value[\s\S]*an update that sends another Feature hid does not keep the stored value/);
    });

    it('names every update that loses the stored value of a field that is not protected', () => {
        expect(featureKeyFieldProblems(probeSchema(ownField()), DOCUMENT)).toEqual([
            `an update that sends null does not keep the stored value: "feature" is undefined, not "${FEATURE}". The field has to be protected`,
            `an update that sends an empty text does not keep the stored value: "feature" is undefined, not "${FEATURE}". The field has to be protected`,
            `an update that sends another Feature hid does not keep the stored value: "feature" is "${OTHER_FEATURE}", not "${FEATURE}". The field has to be protected`,
        ]);
    });

    it('passes a field of its own that does all the system field does', () => {
        expect(featureKeyFieldProblems(probeSchema(ownField({ protected: true })), DOCUMENT)).toEqual([]);
    });

    it('names a field that is required', () => {
        expect(featureKeyFieldProblems(probeSchema(ownField({ protected: true, optional: false })), DOCUMENT)).toEqual([
            'a build without the key throws: The value "undefined" is not an id or the populated content of the reference for field [feature] in schema Probe. The field has to be optional',
            'a build without defaults refuses a document without the key: This field is required for field [feature] in schema Probe. A load would keep every document of the core out of its registry',
            'an update of a document without the key cannot be checked: no document without the key builds',
        ]);
    });

    it('names a field with a default', () => {
        expect(featureKeyFieldProblems(probeSchema(ownField({ protected: true, defaultValue: OTHER_FEATURE })), DOCUMENT)).toEqual([
            `a build without the key adds one: "feature" is "${OTHER_FEATURE}". The field has to be optional and without a default`,
        ]);
    });

    it('names a field that references another type', () => {
        const bundleHid = `Bundle.${FEATURE.split('.')[1]}`;
        expect(featureKeyFieldProblems(probeSchema(ownField({ protected: true }, 'Bundle')), DOCUMENT)).toEqual([
            'the field "feature" is no reference to a Feature (it is a reference field to "Bundle"): use the system field "feature"',
            `a create build does not keep a Feature hid: "feature" is "${bundleHid}", not "${FEATURE}"`,
            `a build without defaults changes a document that holds the key (it differs in "feature"): every load would write its yml back`,
            // No rule of the key: the line names the write-once rule of a protected field and the known gap.
            `an update of a document without the key does not take a first value: "feature" is "${bundleHid}", not "${FEATURE}". `
            + 'A protected field is written once: it takes a first value and keeps it. A first value from a client is a known gap (it shows in the held document until the next reload, never in the yml), no rule of the key',
        ]);
    });

    it('names a plain text field: it is no reference and takes what is no hid', () => {
        const text = new FieldString({ type: 'field', bundle: SYSTEM_BUNDLE, fieldType: 'string', name: 'feature', label: 'Feature', optional: true, protected: true });
        expect(featureKeyFieldProblems(probeSchema(text), DOCUMENT)).toEqual([
            'the field "feature" is no reference to a Feature (it is a string field): use the system field "feature"',
            'a create build takes "tracking", which is no hid of a feature: it has to throw a ValidationError',
            'a create build takes "Feature.6b0c", which is no hid of a feature: it has to throw a ValidationError',
            'an update of a document without the key takes "tracking", which is no hid of a feature: it has to throw a ValidationError',
        ]);
    });

    it('names a field that does not stand right after bundle', () => {
        expect(featureKeyFieldProblems(probeSchema(systemField('feature'), 'at the end'), DOCUMENT)).toEqual([
            'a build writes "feature" after "label", not right after "bundle": attach the field right after the field "bundle", so a yml holds the key there',
        ]);
    });

    it('names a minimal document that holds the key itself, before any other check', () => {
        expect(featureKeyFieldProblems(probeSchema(), { ...DOCUMENT, feature: FEATURE })).toEqual([
            'the minimal document holds the key "feature" itself: hand over a document of the core, the check adds the key',
        ]);
    });

    it('names a minimal document that does not build, before any other check', () => {
        expect(featureKeyFieldProblems(probeSchema(), { ...DOCUMENT, bundle: 'safety' })).toEqual([
            'the minimal document does not build: The value "safety" is not a valid reference id (expected Bundle.<24 hex characters>) for field [bundle] in schema Probe -- Wrong value: safety',
        ]);
    });

    describe('the minimal documents', () => {
        const registry = ConfigTypeRegistry.getInstance();

        it('holds one of every type that carries the key', () => {
            expect(MINIMAL_DOCUMENT_TYPES).toEqual(registry.list().filter(carriesFeatureKey).map((descriptor) => descriptor.type).sort());
            expect(() => minimalDocumentOf('bundle')).toThrow('minimalDocumentOf: test/configTypes/featureKeyField.ts holds no minimal document of "bundle"');
        });

        it('names a document by the fixture bundle, a name and a fixture hid, and holds no feature', () => {
            expect(minimalDocumentOf('dashboard')).toEqual({ _hid: fixtureHid('Dashboard', 'anyDoc'), type: 'dashboard', bundle: FIXTURE_BUNDLE_HID, name: 'probe', label: 'Probe' });
            expect(Object.entries(minimalDocumentOf('field', { name: 'note', hex: 'anySibling', bundle: SYSTEM_BUNDLE }))).toEqual(Object.entries({
                _hid: fixtureHid('Field__string', 'anySibling'), type: 'field', fieldType: 'string', bundle: SYSTEM_BUNDLE, name: 'note', label: 'Note',
            }));
            expect(MINIMAL_DOCUMENT_TYPES.filter((type) => 'feature' in minimalDocumentOf(type))).toEqual([]);
        });

        // A type with a schema class: every type that carries the key but the field family, which has none.
        const withSchemaClass = MINIMAL_DOCUMENT_TYPES.filter((type) => registry.get(type)?.schema !== undefined);

        it.each(withSchemaClass)('the one of %s is what its schema keeps at a load, so the check reads the key alone', (type) => {
            const schemaClass = registry.schemaClassOf(type);
            if (!schemaClass) {
                throw new Error(`no schema class of ${type}`);
            }
            const problems = featureKeyFieldProblems(new schemaClass(), minimalDocumentOf(type));
            expect(problems.filter((line) => line.startsWith('the minimal document'))).toEqual([]);
        });

        it('ofFeature puts the key right after bundle and leaves the document as it is', () => {
            const document = minimalDocumentOf('timeline');
            const copy = ofFeature(document);
            expect(Object.keys(copy)).toEqual(['_hid', 'type', 'bundle', 'feature', 'name', 'label', 'target']);
            expect(copy).toEqual({ ...document, feature: FEATURE });
            expect('feature' in document).toBe(false);
        });

        it('ofFeature takes any value, moves a key that is there, and refuses a document without a bundle', () => {
            expect(ofFeature(minimalDocumentOf('menu'), null).feature).toBeNull();
            const moved = ofFeature({ ...minimalDocumentOf('workflow'), feature: OTHER_FEATURE });
            expect(Object.entries(moved)).toEqual(Object.entries(ofFeature(minimalDocumentOf('workflow'))));
            expect(() => ofFeature({ type: 'bundle', name: 'safety' })).toThrow('ofFeature: the document has no key "bundle" to put the key "feature" after');
        });
    });

    it('names a minimal document that a load would change, before any other check', () => {
        const { _hid, ...withoutHid } = DOCUMENT;
        expect(_hid).toBeDefined();
        expect(featureKeyFieldProblems(probeSchema(systemField('feature')), { ...withoutHid, colour: 'red' })).toEqual([
            'the minimal document is not what a load keeps: built without defaults it differs in "_hid", "colour". Give it every key the schema makes by itself (an _hid) and no key the schema drops. '
            + 'Else every load writes its yml back, and the checks of the key could not tell why',
        ]);
    });
});
