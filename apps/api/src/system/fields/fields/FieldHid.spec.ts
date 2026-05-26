import { jest } from '@jest/globals';
import { ValidationMode } from "../../schemas/ISchema.js";
import FieldHid, { type IFieldHid } from "./FieldHid.js";

describe("FieldHid Tests", () => {
    Date.now = jest.fn(() => Date.parse('2020-02-14T08:00:00.000'));

    const fieldConfiguration: IFieldHid = {
        type: "field", 
name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        fieldType: "hid",
        label: "ID Field",
        idType: "BaseCollection",
        description: "My custom description of this field",
    };

    it("should validate data", async () => {
        const field = new FieldHid(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create});
        
        expect(valid as string).toMatch(new RegExp(`BaseCollection.5e464570`));
    });


    it("required field should be optional on update", async () => {
        const field = new FieldHid(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, "BaseCollection.5e464570b8bb5fe826741c97");

        expect(valid).toBe("BaseCollection.5e464570b8bb5fe826741c97");
    });

    
    it("should throw error on invalid data", async () => {
        const field = new FieldHid(fieldConfiguration);

        const data = "BaseCollection.5e464570b8bb5fe82674ol";

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });


    it("should protect the fields value on update", async () => {
        const field = new FieldHid(fieldConfiguration);

        const value1 = field.validate({validationMode: ValidationMode.update}, "BaseCollection.5e46457051e6aab371ec6667", "BaseCollection.5e464570b8bb5fe826741c97");
        expect(value1).toEqual("BaseCollection.5e464570b8bb5fe826741c97");
    });

    it("should take initial value of a protected field", async () => {
        const field = new FieldHid(fieldConfiguration);
        field.protect();
        const value2 = field.validate({validationMode: ValidationMode.create}, "BaseCollection.5e464570b8bb5fe826741c97");
        expect(value2).toEqual("BaseCollection.5e464570b8bb5fe826741c97");
    });


    it("should validate forbidden field as undefined", async () => {
        const field = new FieldHid({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, "BaseCollection.5e464570b8bb5fe826741c97");
        
        expect(valid).toBeUndefined();
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldHid(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, "BaseCollection.5e46457051e6aab371ec6667", "BaseCollection.5e464570b8bb5fe826741c97");

        expect(valid).toBe("BaseCollection.5e464570b8bb5fe826741c97");
    });


});
