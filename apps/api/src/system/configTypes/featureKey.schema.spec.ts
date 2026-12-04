import { jest } from '@jest/globals';
import TestSetup from '../../../test/TestSetup.js';
import { featureKeyFieldProblems, minimalDocumentOf } from '../../../test/configTypes/featureKeyField.js';
import SystemConfigurationService from '../configurations/SystemConfigurationService.js';
import fieldClasses from '../fields/fields/index.js';
import FieldReference from '../fields/fields/FieldReference.js';
import FieldService from '../fields/FieldService.js';
import type SchemaBase from '../schemas/SchemaBase.js';
import SchemaService from '../schemas/SchemaService.js';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { carriesFeatureKey, marksFeatureUnit, type IConfigTypeDescriptor } from './defineConfigType.js';

/**
 * @file The key `feature` in the schemas. A document of a bundle names the feature it belongs to
 * in `feature`, the way it names its bundle in `bundle`. The core ships one system field for it: an
 * optional, protected reference to a Feature without a default and without an input widget. It is
 * protected because a designer save must never change the key.
 *
 * Which types carry the key is pinned here by name, and which of the others take it as the marker of
 * their unit in a delivered package (the translation: no writer writes it there). Every
 * registered type has one row: a type
 * that carries the key has a schema field `feature`, or the load would drop the key from its yml.
 * A type that does not carry it has no such field. The field family has no schema of its own, so
 * its row asks every field class.
 *
 * A field of that name is not enough. The schema of a type that attaches the system field is also
 * held to everything the field owes the key (`featureKeyFieldProblems`): it stands right after
 * `bundle`, it is an optional and protected reference to a Feature, and it has no default. So a
 * schema that declares a plain text, or a field a save can change, fails here and not only in the
 * schema spec of its own folder. A counter and the field family declare the key in their own way
 * and are held by their own specs (CounterSchema.spec.ts, Field.spec.ts).
 */

const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** The types whose documents carry the key, sorted. */
const TYPES_WITH_THE_KEY = [
    'assetType', 'counter', 'dashboard', 'display', 'entity', 'field', 'fieldWidget', 'fieldWidgetType', 'form', 'layout',
    'layoutEmbedded', 'menu', 'persona', 'timeline', 'view', 'workflow',
];

/**
 * The types that never carry it, sorted: the bundle is the core itself, a feature belongs to no
 * feature, a translation is one document per bundle and language, and the rest is written by no
 * migration.
 */
const TYPES_WITHOUT_THE_KEY = ['app', 'appInstance', 'appSettings', 'bundle', 'feature', 'list', 'translation'];

/**
 * The types that do not carry the key but take it in a delivered package as the marker of the unit
 * a document belongs to (`featureKey: 'marker'`), sorted: a translation is merged into one document
 * per bundle and language, so the key only says which unit delivers it.
 */
const TYPES_MARKING_THEIR_UNIT = ['translation'];

/**
 * The types that carry the key without the system field, sorted: a counter declares it inline as a
 * plain text, and the field family holds it in the Joi keys of every field class.
 */
const TYPES_WITHOUT_THE_SYSTEM_FIELD = ['counter', 'field'];

const DESCRIPTORS = ConfigTypeRegistry.getInstance().list();

/** A schema of a type by its name, with the keys it knows. */
interface ISchemaKeys {
    schema: string;
    keys: Array<string>;
}

/**
 * The schemas a document of the type builds with. A prefix family has none of its own: each member
 * has one, so the field row answers with the Joi keys of every field class.
 */
function schemasOf(descriptor: IConfigTypeDescriptor): Array<ISchemaKeys> {
    if (descriptor.prefixFamily && !descriptor.schema) {
        return fieldClasses.map((fieldClass) => ({ schema: `field type ${fieldClass.fieldType}`, keys: Object.keys(fieldClass.schemaRaw.describe().keys) }));
    }
    const schema = registeredSchemaOf(descriptor.type);
    return [{ schema: schema.name, keys: Object.keys(schema.fields) }];
}

/** The schema the documents of a type build with, as the schema service holds it. */
function registeredSchemaOf(type: string): SchemaBase {
    const schema = SchemaService.getInstance().getSchemaGeneric(type);
    if (!schema) {
        throw new Error(`no schema for ${type}`);
    }
    return schema;
}

describe('the key feature in the schemas', () => {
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

    describe('the system field feature', () => {

        function systemField(): FieldReference {
            const hid = SystemConfigurationService.getInstance().getHid('field', 'system', 'feature');
            return FieldService.getInstance().getFieldById<FieldReference>(hid);
        }

        it('is a field of the system bundle that references a Feature', () => {
            const field = systemField();
            expect(field).toBeInstanceOf(FieldReference);
            expect(field.name).toBe('feature');
            expect(field.bundle).toBe(SYSTEM_BUNDLE);
            expect(field.referenceTo).toBe('Feature');
        });

        it('is optional: a document of the core holds no such key', () => {
            expect(systemField().optional).toBe(true);
        });

        it('is protected: an update never changes a stored value', () => {
            expect(systemField().protected).toBe(true);
        });

        it('has no default and no input widget of its own', () => {
            const field = systemField();
            expect(field.defaultValue).toBeUndefined();
            expect(field.defaultInputWidget).toBeUndefined();
            expect(field.defaultDisplayWidget).toBeUndefined();
        });
    });

    it('is carried by exactly the types named here, and by no other registered type', () => {
        expect(DESCRIPTORS.filter(carriesFeatureKey).map((descriptor) => descriptor.type).sort()).toEqual(TYPES_WITH_THE_KEY);
        expect(DESCRIPTORS.filter((descriptor) => !carriesFeatureKey(descriptor)).map((descriptor) => descriptor.type).sort()).toEqual(TYPES_WITHOUT_THE_KEY);
    });

    it('marks the unit of a delivered document of exactly the types named here, besides the types that carry it', () => {
        const markers = DESCRIPTORS.filter((descriptor) => marksFeatureUnit(descriptor) && !carriesFeatureKey(descriptor));
        expect(markers.map((descriptor) => descriptor.type).sort()).toEqual(TYPES_MARKING_THEIR_UNIT);
        expect(DESCRIPTORS.filter(carriesFeatureKey).filter((descriptor) => !marksFeatureUnit(descriptor)).map((descriptor) => descriptor.type)).toEqual([]);
    });

    it('is no write identifier of any type', () => {
        const written = DESCRIPTORS.filter((descriptor) => descriptor.persistence.kind === 'migration' && descriptor.persistence.writeIdentifiers.includes('feature'));
        expect(written.map((descriptor) => descriptor.type)).toEqual([]);
    });

    it('is the system field in fourteen types, and a counter and the field family declare it in their own way', () => {
        const carrying = DESCRIPTORS.filter(carriesFeatureKey).map((descriptor) => descriptor.type);
        expect(TYPES_WITHOUT_THE_SYSTEM_FIELD.filter((type) => !carrying.includes(type))).toEqual([]);
        expect(carrying.filter((type) => !TYPES_WITHOUT_THE_SYSTEM_FIELD.includes(type))).toHaveLength(14);
    });

    describe.each(DESCRIPTORS.map((descriptor) => [descriptor.type, descriptor] as const))('%s', (_type, descriptor) => {

        if (carriesFeatureKey(descriptor)) {
            it('its schema has the field feature', () => {
                const without = schemasOf(descriptor).filter((schema) => !schema.keys.includes('feature'));
                expect(without.map((schema) => schema.schema)).toEqual([]);
            });

            if (!TYPES_WITHOUT_THE_SYSTEM_FIELD.includes(descriptor.type)) {
                it('its schema holds the key as the system field does: right after bundle, an optional and protected reference to a Feature', () => {
                    expect(featureKeyFieldProblems(registeredSchemaOf(descriptor.type), minimalDocumentOf(descriptor.type))).toEqual([]);
                });
            }
        } else {
            it('carries no such key, and its schema has no field feature', () => {
                const withField = schemasOf(descriptor).filter((schema) => schema.keys.includes('feature'));
                expect(withField.map((schema) => schema.schema)).toEqual([]);
            });
        }
    });
});
