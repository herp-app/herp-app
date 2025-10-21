import { ValidationMode } from '../../schemas/ISchema.js';
import FieldUnknown, { IFieldUnknown } from './FieldUnknown.js';

describe('FieldUnknown Tests', () => {
    const fieldConfiguration: IFieldUnknown = {
        type: 'field',
        name: 'test',
        bundle: 'system',
        label: 'Test Field',
        fieldType: 'unknown',
        description: 'My custom description of this field',
        optional: false,
    };

    it('should validate string data', async () => {
        const field = new FieldUnknown(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, 'anything');

        expect(valid).toBe('anything');
    });

    it('should validate number data', async () => {
        const field = new FieldUnknown(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, 123);

        expect(valid).toBe(123);
    });

    it('should validate boolean data', async () => {
        const field = new FieldUnknown(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, true);

        expect(valid).toBe(true);
    });

    it('should validate object data', async () => {
        const field = new FieldUnknown(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, { age: 30 });

        expect(valid).toStrictEqual({ age: 30 });
    });

    it('should validate array data', async () => {
        const field = new FieldUnknown(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, ['apple', 'pear', 'banana', 'stone']);

        expect(valid).toStrictEqual(['apple', 'pear', 'banana', 'stone']);
    });

    it('should validate optional data', async () => {
        const field = new FieldUnknown({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toBeUndefined();
    });

    it('required field should be optional on update', async () => {
        const field = new FieldUnknown(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, 'hello world');

        expect(valid).toBe('hello world');
    });

    it('forbidden field on update should return old valuen', async () => {
        const field = new FieldUnknown(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, 'Hi world', 'hello world');

        expect(valid).toBe('hello world');
    });

    it('should set default value', async () => {
        const field = new FieldUnknown({
            ...fieldConfiguration,
            optional: true,
            defaultValue: 'hello world',
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toBe('hello world');
    });

    it('should throw error on empty data', async () => {
        const field = new FieldUnknown(fieldConfiguration);

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrowError();
    });

    it('should protect the fields value on update', async () => {
        const field = new FieldUnknown(fieldConfiguration);

        const value1 = field.validate({validationMode: ValidationMode.create}, 'changed', 'touched');
        expect(value1).toEqual('changed');

        const protectedField = field.protect();

        const value2 = protectedField.validate({validationMode: ValidationMode.update}, 'changed', 'unchanged');
        expect(value2).toEqual('unchanged');
    });

    it('should take initial value of a protected field', async () => {
        const field = new FieldUnknown(fieldConfiguration);
        field.protect();
        const value2 = field.validate({validationMode: ValidationMode.create}, 'touched');
        expect(value2).toEqual('touched');
    });

    it('should validate forbidden field as undefined', async () => {
        const field = new FieldUnknown({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, true);

        expect(valid).toBeUndefined();
    });
});
