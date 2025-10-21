import { ValidationMode } from "../../schemas/ISchema.js";
import FieldString, { IFieldString } from "./FieldString.js";

describe("FieldString Tests", () => {

    const fieldConfiguration: IFieldString = {
        type: "field", 
name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        label: "Test Field",
        fieldType: "string",
        description: "My custom description of this field",
        optional: false,
    };

    it("should validate data", async () => {
        const field = new FieldString(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, "hello world");
        
        expect(valid).toBe("hello world");
    });

    it("should validate optional data", async () => {
        const field = new FieldString({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});
        
        expect(valid).toBeUndefined();
    });


    it("required field should be optional on update", async () => {
        const field = new FieldString(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, "hello world");

        expect(valid).toBe("hello world");
    });

    
    it("forbidden field on update should return old valuen", async () => {
        const field = new FieldString(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, "Hi world", "hello world");

        expect(valid).toBe("hello world");
    });


    it("should set default value", async () => {
        const field = new FieldString({
            ...fieldConfiguration,
            optional: true,
            defaultValue: "hello world",
        });
        const valid = field.validate({validationMode: ValidationMode.create});
        
        expect(valid).toBe("hello world");
    });

    
    it("should throw error on invalid data", async () => {
        const field = new FieldString(fieldConfiguration);

        const data = true;

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrowError();
    });


    it("should throw error on empty data", async () => {
        const field = new FieldString(fieldConfiguration);

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrowError();
    });


    it("should protect the fields value on update", async () => {
        const field = new FieldString(fieldConfiguration);

        const value1 = field.validate({validationMode: ValidationMode.create}, "changed", "touched");
        expect(value1).toEqual("changed");

        const protectedField = field.protect();

        const value2 = protectedField.validate({validationMode: ValidationMode.update}, "changed", "unchanged");
        expect(value2).toEqual("unchanged");
    });

    it("should take initial value of a protected field", async () => {
        const field = new FieldString(fieldConfiguration);
        field.protect();
        const value2 = field.validate({validationMode: ValidationMode.create}, "touched");
        expect(value2).toEqual("touched");
    });


    it("should validate forbidden field as undefined", async () => {
        const field = new FieldString({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, true);
        
        expect(valid).toBeUndefined();
    });


});
