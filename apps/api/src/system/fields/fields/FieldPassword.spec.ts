import { ValidationMode } from "../../schemas/ISchema.js";
import FieldPassword, { type IFieldPassword } from "./FieldPassword.js";
import * as Bcrypt from "bcryptjs";

describe("FieldPassword Tests", () => {

    const fieldConfiguration: IFieldPassword = {
        type: "field", 
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        fieldType: "password",
        label: "Test Field",
        description: "My custom description of this field",
        optional: false,
    };

    it("should validate and hash data", async () => {
        const field = new FieldPassword(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, "hello world");
        
        const compareResult = Bcrypt.compareSync("hello world", valid as string);
        expect(compareResult).toBe(true);
    });

    it("should validate optional data", async () => {
        const field = new FieldPassword({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});
        
        expect(valid).toBeUndefined();
    });

    it("required field should be optional on update", async () => {
        const field = new FieldPassword(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, "h@$3dP@$$w0rd");

        expect(valid).toBe("h@$3dP@$$w0rd");
    });


    it("should set default value", async () => {
        const field = new FieldPassword({
            ...fieldConfiguration,
            optional: true,
            defaultValue: "h@$3dP@$$w0rd",
        });
        const valid = field.validate({validationMode: ValidationMode.create});
        
        expect(valid).toBe("h@$3dP@$$w0rd");
    });

    
    it("should throw error on invalid data", async () => {
        const field = new FieldPassword(fieldConfiguration);

        const data = 42;

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });


    it("should throw error on empty data", async () => {
        const field = new FieldPassword(fieldConfiguration);

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrow();
    });


    it("should protect the fields value on update", async () => {
        const field = new FieldPassword(fieldConfiguration);

        const value1 = field.validate({validationMode: ValidationMode.create}, "changed", "touched");
        const compareResult1 = Bcrypt.compareSync("changed", value1 as string);
        expect(compareResult1).toBe(true);

        const protectedField = field.protect();

        const value2 = protectedField.validate({validationMode: ValidationMode.update}, "changed", "h@$3dP@$$w0rd");
        expect(value2).toBe('h@$3dP@$$w0rd');
    });

    it("should take initial value of a protected field", async () => {
        const field = new FieldPassword(fieldConfiguration);
        field.protect();
        const value = field.validate({validationMode: ValidationMode.create}, "touched");
        const compareResult = Bcrypt.compareSync("touched", value as string);
        expect(compareResult).toBe(true);
    });

    it("should not rehash a hashed value", async () => {
        const field = new FieldPassword(fieldConfiguration);
        // Hashed value will be loaded as value from database.
        const value = field.validate({validationMode: ValidationMode.create}, "$2a$08$L/txnnEivwhR5/oLrBG4m.7HKyzLSqcfTBKay2HXR5rfdtJcItkn6");
        const compareResult = Bcrypt.compareSync("admin", value as string);
        expect(compareResult).toBe(true);
    });

    it("should validate forbidden field as undefined", async () => {
        const field = new FieldPassword({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, "h@$3dP@$$w0rd");
        
        expect(valid).toBeUndefined();
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldPassword(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, "unsavePassword", "h@$3dP@$$w0rd");

        expect(valid).toBe("h@$3dP@$$w0rd");
    });


});
