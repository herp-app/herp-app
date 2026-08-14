import { jest } from '@jest/globals';
import { ValidationMode } from '../../schemas/ISchema.js';
import FieldSerial, { type IFieldSerial } from './FieldSerial.js';
import IndexProvider from '../../utils/indexProvider/index.js';

describe('FieldSerial Tests', () => {
    jest.spyOn(IndexProvider, 'getIndex').mockImplementation((name: string) => ({ name: name, value: 13 }));
    jest.spyOn(IndexProvider, 'registerIndex').mockImplementation((name: string) => IndexProvider.getIndex(name));
    jest.spyOn(IndexProvider, 'indexUp').mockImplementation((name: string) => IndexProvider.getIndex(name));

    jest.useFakeTimers({now: new Date('2020-02-14T14:10:00Z')});

    const fieldConfiguration: IFieldSerial = {
        type: "field", 
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        fieldType: 'serial',
        label: 'Test Field',
        description: 'My custom description of this field',
        optional: false,
        format: '100-{{date(MM)}}-{{index(articleNumber)}}',
    };

    it('should validate data', async () => {
        const field = new FieldSerial(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toBe('100-02-13');
    });

    it('should validate optional data', async () => {
        const field = new FieldSerial({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toBeUndefined();
    });

    it('required field should be optional on update', async () => {
        const field = new FieldSerial(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, '100-02-22');

        expect(valid).toBe('100-02-22');
    });

    it('should set default value', async () => {
        const field = new FieldSerial({
            ...fieldConfiguration,
            optional: true,
            defaultValue: '100-01-1',
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toBe('100-01-1');
    });

    it('should throw error on invalid data', async () => {
        const field = new FieldSerial(fieldConfiguration);

        const data = 23;

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });

    it('should not throw error on empty data', async () => {
        const field = new FieldSerial(fieldConfiguration);

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).not.toThrow();
    });

    it('should protect the fields value on update', async () => {
        const field = new FieldSerial(fieldConfiguration);

        const value1 = field.validate({validationMode: ValidationMode.create}, '100-02-22', '100-02-11');
        expect(value1).toEqual('100-02-22');

        const protectedField = field.protect();

        const value2 = protectedField.validate({validationMode: ValidationMode.update}, '100-02-33', '100-02-12');
        expect(value2).toEqual('100-02-12');
    });

    it('should take initial value of a protected field', async () => {
        const field = new FieldSerial(fieldConfiguration);
        field.protect();
        const value2 = field.validate({validationMode: ValidationMode.create}, '100-02-22');
        expect(value2).toEqual('100-02-22');
    });

    it('generate Index with parent item', () => {
        const field = new FieldSerial({ ...fieldConfiguration, format: '{{parentIndex(3)}}' });
        field.setPath(['document', '2', 'serialField']);
        const value = field.validate({validationMode: ValidationMode.create});

        expect(value).toBe('003');
    });

    it('generate Index with parent item but not valid', () => {
        const field = new FieldSerial({ ...fieldConfiguration, format: '{{parentIndex(3)}}' });
        field.setPath(['serialField']);
        const value = field.validate({validationMode: ValidationMode.create});

        expect(value).toBe('001');
    });


    it("should validate forbidden field as undefined", async () => {
        const field = new FieldSerial({ ...fieldConfiguration, format: '{{parentIndex(3)}}' });
        field.forbid();
        
        const valid = field.validate({validationMode: ValidationMode.create}, '100-02-22');
        
        expect(valid).toBeUndefined();
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldSerial({ ...fieldConfiguration, format: '{{parentIndex(3)}}' });
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, '100-03-22', '100-02-22');

        expect(valid.toString()).toBe('100-02-22');
    });
});
