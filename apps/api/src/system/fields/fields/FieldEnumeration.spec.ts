import { ValidationMode } from '../../schemas/ISchema.js';
import FieldEnumeration, { type IFieldEnumeration } from './FieldEnumeration.js';

/**
 * @file Spec of the enumeration field: valid keys, defaults, protection and forbidden. On an update
 * an absent value keeps the stored key, also for an optional enumeration, and a null empties it.
 * Items: a configuration may write an item document (label, colour, icon, more fields) or the label
 * alone; the field serves every item as a document and refuses an item without a label. An item
 * colour must be a colour (`isColorValue`); an older MUI colour name becomes its herp-ui colour.
 */

describe('FieldEnumeration Tests', () => {
    const fieldConfiguration: IFieldEnumeration = {
        type: "field", 
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        fieldType: 'enumeration',
        label: 'Test Field',
        description: 'My custom description of this field',
        optional: false,
        items: { h1: 'Human-One', h2: 'Human-Two', h3: 'Human-Three' },
    };

    it('serves shorthand and document items as documents, extra fields kept', async () => {
        const field = new FieldEnumeration({
            ...fieldConfiguration,
            items: { active: { label: 'Active', color: 'success', icon: 'check_circle', order: 1 }, draft: 'Draft' },
        });
        expect(field.getDefinition().items).toEqual({
            active: { label: 'Active', color: 'success', icon: 'check_circle', order: 1 },
            draft: { label: 'Draft' },
        });
        expect(field.validate({validationMode: ValidationMode.create}, 'active')).toBe('active');
        expect(() => field.validate({validationMode: ValidationMode.create}, 'gone')).toThrow();
    });

    it('turns an older MUI colour name of an item into its herp-ui colour', async () => {
        const field = new FieldEnumeration({
            ...fieldConfiguration,
            items: { open: { label: 'Open', color: 'orange' }, done: { label: 'Done', color: 'teal' }, hex: { label: 'Hex', color: '#1a2b3c' } },
        });
        expect(field.getDefinition().items).toEqual({
            open: { label: 'Open', color: 'amber' },
            done: { label: 'Done', color: 'teal' },
            hex: { label: 'Hex', color: '#1a2b3c' },
        });
    });

    it('refuses an item colour that is no colour', async () => {
        for (const color of ['crimson', '#fff', 'constructor', '#000;}body{display:none']) {
            expect(() => new FieldEnumeration({
                ...fieldConfiguration,
                items: { open: { label: 'Open', color } },
            })).toThrow();
        }
    });

    it('refuses an item document without a label', async () => {
        expect(() => new FieldEnumeration({
            ...fieldConfiguration,
            items: { active: { color: 'success' } as unknown as string },
        })).toThrow();
    });

    it('should validate data', async () => {
        const field = new FieldEnumeration(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, 'h1');

        expect(valid).toBe('h1');
    });

    it('should validate optional data', async () => {
        const field = new FieldEnumeration({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toBeUndefined();
    });

    it('required field should be optional on update', async () => {
        const field = new FieldEnumeration(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, 'h3');

        expect(valid).toBe('h3');
    });

    it('should keep the stored value of an optional field when the update leaves it out', async () => {
        const field = new FieldEnumeration({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, 'h3');

        expect(valid).toBe('h3');
    });

    it('keeps the stored value over the default on an update that leaves it out', async () => {
        const field = new FieldEnumeration({
            ...fieldConfiguration,
            optional: true,
            defaultValue: 'h1',
        });
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, 'h3');

        expect(valid).toBe('h3');
    });

    it('should empty an optional field when the update sends null', async () => {
        const field = new FieldEnumeration({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.update}, null, 'h3');

        expect(valid).toBeUndefined();
    });

    it('should set default value', async () => {
        const field = new FieldEnumeration({
            ...fieldConfiguration,
            optional: true,
            defaultValue: 'h2',
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toBe('h2');
    });

    it('should throw error on invalid data', async () => {
        const field = new FieldEnumeration(fieldConfiguration);

        const data = 'hello world';

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });

    it('should throw error on empty data', async () => {
        const field = new FieldEnumeration(fieldConfiguration);

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrow();
    });

    it('should protect the fields value on update', async () => {
        const field = new FieldEnumeration(fieldConfiguration);

        const value1 = field.validate({validationMode: ValidationMode.create}, 'h2', 'h1');
        expect(value1).toEqual('h2');

        const protectedField = field.protect();

        const value2 = protectedField.validate({validationMode: ValidationMode.update}, 'h3', 'h1');
        expect(value2).toEqual('h1');
    });

    it('should take initial value of a protected field', async () => {
        const field = new FieldEnumeration(fieldConfiguration);
        field.protect();
        const value2 = field.validate({validationMode: ValidationMode.create}, 'h2');
        expect(value2).toEqual('h2');
    });

    it("should validate forbidden field as undefined", async () => {
        const field = new FieldEnumeration({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create},  "h2");
        
        expect(valid).toBeUndefined();
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldEnumeration(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, "h3", "h1");

        expect(valid).toBe("h1");
    });

});
