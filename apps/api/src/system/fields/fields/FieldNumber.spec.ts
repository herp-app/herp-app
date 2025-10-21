import { ValidationMode } from "../../schemas/ISchema.js";
import FieldNumber, { IFieldNumber } from "./FieldNumber.js";

describe("FieldNumber Tests", () => {

    const fieldConfiguration: IFieldNumber = {
        type: "field", 
name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        fieldType: "number",
        label: "Test Field",
        description: "My custom description of this field",
        optional: false,
    };

    it("should validate data", async () => {
        const field = new FieldNumber(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, 42);
        
        expect(valid).toBe(42);
    });

    it("should validate optional data", async () => {
        const field = new FieldNumber({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});
        
        expect(valid).toBeUndefined();
    });

    it("required field should be optional on update", async () => {
        const field = new FieldNumber(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, 3);

        expect(valid).toBe(3);
    });


    it("should set default value", async () => {
        const field = new FieldNumber({
            ...fieldConfiguration,
            optional: true,
            defaultValue: 22,
        });
        const valid = field.validate({validationMode: ValidationMode.create});
        
        expect(valid).toBe(22);
    });

    
    it("should throw error on invalid data", async () => {
        const field = new FieldNumber(fieldConfiguration);

        const data = 'hello world';

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrowError();
    });


    it("should throw error on empty data", async () => {
        const field = new FieldNumber(fieldConfiguration);

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrowError();
    });


    it("should protect the fields value on update", async () => {
        const field = new FieldNumber(fieldConfiguration);

        const value1 = field.validate({validationMode: ValidationMode.create}, 2, -1);
        expect(value1).toEqual(2);

        const protectedField = field.protect();

        const value2 = protectedField.validate({validationMode: ValidationMode.update}, 3, -2);
        expect(value2).toEqual(-2);
    });

    it("should take initial value of a protected field", async () => {
        const field = new FieldNumber(fieldConfiguration);
        field.protect();
        const value2 = field.validate({validationMode: ValidationMode.create}, 9000);
        expect(value2).toEqual(9000);
    });

    it("should validate data not meet the options min/max", async () => {
        const field = new FieldNumber({
            ...fieldConfiguration,
            options: {
                _hid: "",
                max: 10,
                min: -2,
            }
        });

        expect(field.validate({validationMode: ValidationMode.create}, 5)).toBe(5);
        expect(field.validate({validationMode: ValidationMode.create}, 10)).toBe(10);
        expect(field.validate({validationMode: ValidationMode.create}, -2)).toBe(-2);
    });

    it("should not validate data not meet the options min/max", async () => {
        const field = new FieldNumber({
            ...fieldConfiguration,
            options: {
                _hid: "",
                max: 10,
                min: -2,
            }
        });

        expect(() => {
            field.validate({validationMode: ValidationMode.create}, 30);
        }).toThrowError();

        expect(() => {
            field.validate({validationMode: ValidationMode.create}, -30);
        }).toThrowError();
    });

    it("should validate forbidden field as undefined", async () => {
        const field = new FieldNumber({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, 5);
        
        expect(valid).toBeUndefined();
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldNumber(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, 4, 5);

        expect(valid).toBe(5);
    });


});
