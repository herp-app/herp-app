import { ValidationMode } from "../../schemas/ISchema.js";
import FieldString, { type IFieldString } from "./FieldString.js";
import ValidationError from "../../schemas/ValidationError.js";

/**
 * @file Tests of FieldString: defaults, optional and required values, protected and forbidden
 * fields, and the color format.
 */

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
        }).toThrow();
    });


    it("should throw error on empty data", async () => {
        const field = new FieldString(fieldConfiguration);

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrow();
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


    describe("color format", () => {

        const colorField = () => new FieldString({
            ...fieldConfiguration,
            optional: true,
            options: { format: "color" },
        });

        it("accepts #rrggbb, the herp-ui colours, the semantic names and empty", () => {
            for (const color of ["#1a2B3c", "primary", "secondary", "teal", "grey", "info", "error", ""]) {
                expect(colorField().validate({validationMode: ValidationMode.create}, color)).toBe(color);
                expect(colorField().validate({validationMode: ValidationMode.update}, color, "red")).toBe(color);
            }
        });

        it("turns an older MUI color name into its herp-ui colour, also when it is loaded", () => {
            for (const [legacy, accent] of [["orange", "amber"], ["blueGrey", "grey"], ["blue", "primary"]]) {
                expect(colorField().validate({validationMode: ValidationMode.create}, legacy)).toBe(accent);
                expect(colorField().validate({validationMode: ValidationMode.update}, legacy, legacy)).toBe(accent);
                expect(colorField().validate({validationMode: ValidationMode.saveLoad}, legacy)).toBe(accent);
            }
        });

        it("refuses anything else on create and update, so no CSS gets into a chip style", () => {
            for (const color of ["#fff", "crimson", "constructor", "rgb(255,0,0)", "#000;}body{display:none", "#000000;background-image:url(x)"]) {
                expect(() => colorField().validate({validationMode: ValidationMode.create}, color)).toThrow(ValidationError);
                expect(() => colorField().validate({validationMode: ValidationMode.update}, color, "red")).toThrow(ValidationError);
            }
        });

        it("keeps a stored value readable when it is loaded", () => {
            expect(colorField().validate({validationMode: ValidationMode.saveLoad}, "crimson")).toBe("crimson");
        });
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
