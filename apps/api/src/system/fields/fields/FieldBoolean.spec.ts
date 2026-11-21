import { ValidationMode } from "../../schemas/ISchema.js";
import FieldBoolean from "./FieldBoolean.js";
import type { IFieldBoolean } from "./FieldBoolean.js";

describe("FieldBoolean Tests", () => {

    const fieldConfiguration: IFieldBoolean = {
        type: "field", 
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        fieldType: "boolean",   
        label: "Test Field",
        description: "My custom description of this field",
        optional: false,
    };

    it("should validate data", async () => {
        const field = new FieldBoolean(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, false);
        
        expect(valid).toBeFalsy();
    });

    it("should validate optional data", async () => {
        const field = new FieldBoolean({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});
        
        expect(valid).toBeUndefined();
    });

    it("should clear the field", async () => {
        const field = new FieldBoolean({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.update}, null, false);
        
        expect(valid).toBeUndefined();
    });

    it("should not clear a protected field", async () => {
        const field = new FieldBoolean({
            ...fieldConfiguration,
            optional: true,
        });
        field.protect();

        const valid = field.validate({validationMode: ValidationMode.update}, null, false);
        
        expect(valid).toBeFalsy();
    });


    it("required field should be optional on update", async () => {
        const field = new FieldBoolean(fieldConfiguration);
        const valid1 = field.validate({validationMode: ValidationMode.update}, undefined, true);
        const valid2 = field.validate({validationMode: ValidationMode.update}, undefined, false);

        expect(valid1).toBeTruthy();
        expect(valid2).toBeFalsy();
    });

    it("should set default value", async () => {
        const field1 = new FieldBoolean({
            ...fieldConfiguration,
            optional: true,
            defaultValue: true,
        });
        const valid1 = field1.validate({validationMode: ValidationMode.create});
        expect(valid1).toBeTruthy();

        const field2 = new FieldBoolean({
            ...fieldConfiguration,
            optional: true,
            defaultValue: false,
        });
        const valid2 = field2.validate({validationMode: ValidationMode.create});
        
        expect(valid2).toBeFalsy();
    });


    it("should throw error on invalid data", async () => {
        const field = new FieldBoolean(fieldConfiguration);
        
        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, "hello world");
        }).toThrow();
    });

    it("should throw error on empty data", async () => {
        const field = new FieldBoolean(fieldConfiguration);
        
        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrow();
    });

    it("should protect the fields value on update", async () => {
        const field = new FieldBoolean(fieldConfiguration);

        const value1 = field.validate({validationMode: ValidationMode.create}, false, true);
        expect(value1).toBeFalsy();

        const newField = field.protect();

        const value2 = newField.validate({validationMode: ValidationMode.update}, true, false);
        expect(value2).toBeFalsy();
    });

    it("should take initial value of a protected field", async () => {
        const field = new FieldBoolean(fieldConfiguration);
        field.protect();
        const value2 = field.validate({validationMode: ValidationMode.create}, true);
        expect(value2).toBeTruthy();
    });


    it("should validate forbidden field as undefined", async () => {
        const field = new FieldBoolean({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, true);
        
        expect(valid).toBeUndefined();
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldBoolean(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, false, true);

        expect(valid).toBeTruthy();
    });


});
