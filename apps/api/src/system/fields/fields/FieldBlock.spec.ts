import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import TestSetup from '../../../../test/TestSetup.js';
import type { IValues } from '../BaseCollection.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import FieldBlock from './FieldBlock.js';
import type { IFieldBlock } from './FieldBlock.js';
import ValidationError from '../../schemas/ValidationError.js';

/**
 * @file Specs for FieldBlock: branch selection, defaults, protection and
 * forbidding, referenced branch fields, and the refusal of values that do not
 * name one of the block's own options — by rule, never quoting the value.
 */

/** Runs a validation expected to be refused and returns its ValidationError; any other error propagates. */
const catchValidationError = (validate: () => unknown): ValidationError => {
    try {
        validate();
    } catch (error) {
        if (error instanceof ValidationError) {
            return error;
        }
        throw error;
    }
    throw new Error('The value was not refused.');
};

/**
 * @file Tests of FieldBlock: one variant per value, defaults, optional and update semantics,
 * protected and forbidden fields, a variant picked without values, and blocks holding documents
 * with references.
 */

describe('FieldBlock Tests', () => {
    const fieldConfiguration: IFieldBlock = {
        label: 'Test Field',
        type: "field", 
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        fieldType: 'block',
        description: 'My custom description of this field',
        optional: false,
        fields: {
            headline: {
                type: "field", 
                name: "test",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                fieldType: 'string',
                label: 'The Headline',
            },
            text: {
                type: "field", 
                name: "test",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                fieldType: 'string',
                label: 'The Body Text',
            },
            author: {
                type: "field", 
                name: "test",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                fieldType: 'string',
                label: 'The Author',
            },
        },
    };

    it('should validate data', async () => {
        const field = new FieldBlock(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, { headline: 'Click bait title' });
        expect(valid).toStrictEqual({ headline: 'Click bait title' });
    });

    it('should validate data and enhance _hid', async () => {
        const field = new FieldBlock(fieldConfiguration, {generateHid: true});
        const valid = field.validate({validationMode: ValidationMode.create}, { headline: 'Click bait title' });
        expect(valid).toHaveProperty("_hid");
    });

    it('should validate optional data', async () => {
        const field = new FieldBlock({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toBeUndefined();
    });

    it('required field should be optional on update', async () => {
        const field = new FieldBlock(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, { text: 'boring long text...' });

        expect(valid).toStrictEqual({ text: 'boring long text...' });
    });

    it('should set default value', async () => {
        const defaultValue = {
            _hid: "",
            field1: "ok",
        };

        const field = new FieldBlock({
            ...fieldConfiguration,
            optional: true,
            defaultValue: defaultValue,
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toStrictEqual(defaultValue);
    });

    it('keeps a variant picked without values', async () => {
        const field = new FieldBlock({
            ...fieldConfiguration,
            optional: true,
            fields: {
                ...fieldConfiguration.fields,
                card: ConfigurationGenerator.fields.fieldDocument({
                    settings: { ...ConfigurationGenerator.fields.fieldDocument({ hidden: { ...ConfigurationGenerator.fields.fieldBoolean(), optional: true } }), optional: true },
                }),
            },
        } as IFieldBlock);
        const valid = field.validate({validationMode: ValidationMode.update}, { card: { settings: {} } } as unknown as IValues);

        expect(valid).toStrictEqual({ card: {} });
    });

    it('should throw error on invalid data', async () => {
        const field = new FieldBlock(fieldConfiguration);

        const data = 'hello world';

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });

    it('should throw error on empty data', async () => {
        const field = new FieldBlock(fieldConfiguration);

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrow();
    });

    it('should throw error if user data of a block is invalid', async () => {
        const field = new FieldBlock(fieldConfiguration);

        expect(() => {
            field.validate({validationMode: ValidationMode.create}, { headline: 2 });
        }).toThrow();
    });

    it('should throw error when more then one block is selected', async () => {
        const field = new FieldBlock(fieldConfiguration);

        expect(() => {
            field.validate({validationMode: ValidationMode.create}, { headline: 'hello', text: 'i should only be able to select one D:' });
        }).toThrow();
    });

    // A refusal reaches logs and readers other than the sender: it names the rule, never the value.
    it.each([
        ['no object', 'top-secret', '"value" must be an object naming one branch'],
        ['two branches', { headline: 'hello', text: 'top-secret' }, '"value" must name one branch only'],
    ])('should refuse %s by its rule without quoting the value', async (_case, value, rule) => {
        const field = new FieldBlock(fieldConfiguration);
        const refusal = catchValidationError(() => field.validate({validationMode: ValidationMode.create}, value));

        expect(refusal.errorText).toBe(rule);
        expect(refusal.message).not.toContain('top-secret');
    });

    it('should refuse a block that is not an option', async () => {
        const field = new FieldBlock(fieldConfiguration);
        const refusal = catchValidationError(() => field.validate({validationMode: ValidationMode.create}, { teaser: 'x' }));

        expect(refusal.errorText).toBe('The block teaser is not an option.');
    });

    // A branch is looked up among the block's own options only: a value naming
    // an inherited key must be refused like any unknown branch instead of
    // reaching the prototype's member and crashing with a TypeError.
    it.each(['toString', 'constructor', '__proto__'])('should refuse the inherited key %s like a block that is not an option', async (blockKey) => {
        const field = new FieldBlock(fieldConfiguration);
        // A computed key is an own property, even for __proto__ (as JSON.parse makes it).
        const value: Record<string, unknown> = { [blockKey]: 'x' };
        expect(Object.keys(value)).toStrictEqual([blockKey]);

        const refusal = catchValidationError(() => field.validate({validationMode: ValidationMode.create}, value));

        expect(refusal.errorText).toBe(`The block ${blockKey} is not an option.`);
    });

    it('should protect the fields value on update', async () => {
        const field = new FieldBlock(fieldConfiguration);

        const value1 = field.validate({validationMode: ValidationMode.create}, { headline: 'My cool Headline' }, { text: 'herp will be the best!' });
        expect(value1).toStrictEqual({ headline: 'My cool Headline' });

        const newField = field.protect();

        const value2 = newField.validate({validationMode: ValidationMode.update}, { text: 'The future will be now' }, { author: 'Uncle Bob' });
        expect(value2).toStrictEqual({ author: 'Uncle Bob' });
    });

    it('should take initial value of a protected field', async () => {
        const field = new FieldBlock(fieldConfiguration);
        field.protect();
        const value2 = field.validate({validationMode: ValidationMode.create}, { author: 'Turing' });
        expect(value2).toStrictEqual({ author: 'Turing' });
    });


    it("should validate forbidden field as undefined", async () => {
        const field = new FieldBlock({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, { text: 'The future will be now' });
        
        expect(valid).toBeUndefined();
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldBlock(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, { text: 'The future will be now' }, { text: 'Uncle Bob' });

        expect(valid).toStrictEqual({ text: 'Uncle Bob' });
    });


    describe("test fieldDocument with references", () => {
        const test = new TestSetup();

        let field1;
        let field2;

        beforeAll(async () => {
            field1 = ConfigurationGenerator.fields.fieldString();
            test.addConfiguration(field1);
            field2 = ConfigurationGenerator.fields.fieldNumber();
            test.addConfiguration(field2);

            await test.beforeAll();
        });
        beforeEach(async () => {
            await test.beforeEach();
        });
        afterEach(async () => {
            await test.afterEach();
        });
        afterAll(async () => {
            await test.afterAll();
        });

        it("validate content with field documentation with references in configuration", async () => {
            const configuration: IFieldBlock = ConfigurationGenerator.fields.fieldBlock({
                name: field1._hid,
                age: field2._hid,
            });
            const field = new FieldBlock(configuration);

            const valid1 = field.validate({validationMode: ValidationMode.create}, {name: "Martin"}) as IValues;
            expect(valid1).toEqual({name: "Martin"});

            const valid2 = field.validate({validationMode: ValidationMode.create}, {age: 22}) as IValues;
            expect(valid2).toEqual({age: 22});
        });
    });

});
