import { ValidationMode } from "../../schemas/ISchema.js";
import FieldDate from "./FieldDate.js";
import type { IFieldDate } from "./FieldDate.js";

describe("FieldDate Tests", () => {

    const fieldConfiguration: IFieldDate = {
        type: "field", 
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        fieldType: "date",
        label: "Test Field",
        description: "My custom description of this field",
        optional: false,
    };

    it("should validate data", async () => {
        const field = new FieldDate(fieldConfiguration);
        const currentTime = new Date(Date.now());
        const valid = field.validate({validationMode: ValidationMode.create}, currentTime);
        
        expect(valid).toStrictEqual(currentTime);
    });

    it("should validate optional data", async () => {
        const field = new FieldDate({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});
        
        expect(valid).toBeUndefined();
    });


    it("should clear the field", async () => {
        const field = new FieldDate({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.update}, null, new Date(Date.now()));
        
        expect(valid).toBeUndefined();
    });

    it("should not clear a protected field", async () => {
        const field = new FieldDate({
            ...fieldConfiguration,
            optional: true,
        });
        const newField = field.protect();
        const currentTime = new Date(Date.now());
        const valid = newField.validate({validationMode: ValidationMode.update}, null, currentTime);
        
        expect(valid).toStrictEqual(currentTime);
    });


    it("required field should be optional on update", async () => {
        const field = new FieldDate(fieldConfiguration);
        const currentTime = new Date(Date.now());
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, currentTime);

        expect(valid).toStrictEqual(currentTime);
    });

    it("should set default value", async () => {
        const currentTime = new Date(Date.now());
        const field = new FieldDate({
            ...fieldConfiguration,
            optional: true,
            defaultValue: currentTime,
        });
        const valid = field.validate({validationMode: ValidationMode.create});
        
        expect(valid).toStrictEqual(currentTime);
    });


    it("should throw error on invalid data", async () => {
        const field = new FieldDate(fieldConfiguration);
        
        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, "hello world");
        }).toThrow();
    });

    it("should throw error on empty data", async () => {
        const field = new FieldDate(fieldConfiguration);
        
        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrow();
    });

    it("should protect the fields value on update", async () => {
        const field = new FieldDate(fieldConfiguration);
        const date0 = new Date('November 4, 2018');
        const date1 = new Date('December 17, 1995');
        const date2 = new Date('1995-12-17');

        const value1 = field.validate({validationMode: ValidationMode.create}, date1, date0);
        expect(value1).toStrictEqual(date1);

        const protectedField = field.protect();

        const value2 = protectedField.validate({validationMode: ValidationMode.update}, date1, date2);
        expect(value2).toStrictEqual(date2);
    });

    it("should take initial value of a protected field", async () => {
        const field = new FieldDate(fieldConfiguration);
        field.protect();
        const date = new Date('November 4, 2018');
        const value = field.validate({validationMode: ValidationMode.create}, date);
        expect(value).toStrictEqual(date);
    });


    it("should validate forbidden field as undefined", async () => {
        const field = new FieldDate({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, new Date('November 4, 2018'));
        
        expect(valid).toBeUndefined();
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldDate(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, new Date('November 4, 2018'), new Date('November 5, 2018'));

        expect(valid).toEqual(new Date('November 5, 2018'));
    });

});
