import FieldIndex from "./index.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import FieldSchema, { type IFieldSchema } from "./FieldSchema.js";

describe("FieldSchema Tests", () => {

    FieldIndex; // Needs FieldIndex to preload all fields because FieldSchema is special and needs all other fields.

    const fieldConfiguration: IFieldSchema = {
        type: "field", 
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        fieldType: "schema",
        label: "Test Field",
        description: "My custom description of this field",
        optional: false,
    };


    it("should validate data", async () => {
        const field = new FieldSchema(fieldConfiguration);
        const valid = field.validate(
            {validationMode: ValidationMode.create}, 
            {
                text: {
                    type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string",
                    label: "text",
                }
            }
        );

        expect(valid).toStrictEqual({
            text: {
                _hid: valid["text"]._hid,
                type: "field", 
                name: "test", 
                bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                fieldType: "string",
                label: "text",
            }
        });
    });
    
    it("should validate optional data", async () => {
        const field = new FieldSchema({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});
        
        expect(valid).toBeUndefined();
    });

    it("required field should be optional on update", async () => {
        const field = new FieldSchema(fieldConfiguration);
        const valid = field.validate(
            {validationMode: ValidationMode.update}, 
            undefined, 
            {
                text: {
                    type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string",
                    label: "text",
                }
            }
        );

        expect(valid).toStrictEqual({
            text: {
                type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string",
                label: "text",
            }
        });
    });


    it("should set default value", async () => {
        const field = new FieldSchema({
            ...fieldConfiguration,
            optional: true,
            defaultValue: {
                field: { label: "My second field", type: "string"},
            }
        });
        const valid = field.validate({validationMode: ValidationMode.create});
        
        expect(valid).toEqual({
            field: { label: "My second field", type: "string"},
        });
    });

    
    it("should throw error on invalid data", async () => {
        const field = new FieldSchema(fieldConfiguration);

        const data = {
            text: {
                type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldTpe: "string",
            }
        };

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });

    it("should throw error on empty data", async () => {
        const field = new FieldSchema(fieldConfiguration);

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrow();
    });

    it("should protect the field", async () => {
        const field = new FieldSchema(fieldConfiguration);

        const value1 = field.validate(
            {validationMode: ValidationMode.update}, 
            {
                field1: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My beginning field"}, 
                field2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My second field"},
            }, {
                field1: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My beginning field"},
                field2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My last field"},
            }
        );
        expect(value1).toEqual({
            field1: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My beginning field"},
            field2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My second field"}
        });

        const protectedField = field.protect();

        const value2 = protectedField.validate(
            {validationMode: ValidationMode.update}, 
            {
                field1: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My first field"}, 
                field2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My second field"}
            }, {
                field1: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My beginning field"},
                field2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My second field"}
            }
        );

        expect(value2).toEqual({
            field1: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My beginning field"}, 
            field2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My second field"}
        });
    });


    it("should protect a sub value of the field", async () => {
        const field = new FieldSchema(fieldConfiguration).protect("field1.label");

        const value1 = field.validate(
            {validationMode: ValidationMode.update}, 
            {
                field1: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My first field"}, 
                field2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My second field"},
            }, {
                field1: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My beginning field"},
                field2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My last field"},
            }
        );
        expect(value1).toEqual({
            field1: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My beginning field"},
            field2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My second field"}
        });
    });

    it("should protect a partial value and merge with old", async () => {
        const field = new FieldSchema(fieldConfiguration);

        field.protect("field1.label");

        const value1 = field.validate(
            {validationMode: ValidationMode.update}, 
            {
                field2: { label: "My second field"},
            }, {
                field1: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My beginning field"},
                field2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My last field"},
            }
        );
        expect(value1).toEqual({
            field1: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My beginning field"},
            field2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "My second field"}
        });
    });

    it("should take initial value of a protected field", async () => {
        const field = new FieldSchema(fieldConfiguration);
        field.protect();
        const value2 = field.validate(
            {validationMode: ValidationMode.update}, 
            {
                field: { label: "My second field", type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string"},
            }
        );
        expect(value2).toEqual({
            field: { label: "My second field", type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string"},
        });
    });

    it("should clear the field", async () => {
        const field = new FieldSchema({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.update}, null, {
            field: { label: "My second field", type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string"},
        });
        
        expect(valid).toBeUndefined();
    });

    it("should not clear a protected field", async () => {
        const field = new FieldSchema({
            ...fieldConfiguration,
            optional: true,
        }).protect();

        const valid = field.validate({validationMode: ValidationMode.update}, null, {
            field: { label: "My second field", type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string"},
        });
        
        expect(valid).toEqual({
            field: { label: "My second field", type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string"},
        });
    });


    it("should validate forbidden field as undefined", async () => {
        const field = new FieldSchema({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, true);
        
        expect(valid).toBeUndefined();
    });

    it("forbidden field on update should return old value", async () => {
        const field = new FieldSchema(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, "newSchema", "oldSchema");

        expect(valid).toBe("oldSchema");
    });

    it("stays a strict field-definition map — resource-set shapes (form blobs) are rejected", async () => {
        // Blob-shaped values (e.g. the workflow user-form { fields, form,
        // widgets }) are NOT this field's business: features storing blobs
        // own their validation (WorkflowUserFormSchema) and store them in
        // dumb-object fields, never through the generic schema field.
        const field = new FieldSchema(fieldConfiguration);
        expect(() => {
            field.validate({ validationMode: ValidationMode.create }, {
                fields: [{ _hid: "Field.x", type: "field", fieldType: "number", name: "quantity", label: "Q" }],
                form: { _hid: "Form.x", type: "form", name: "f", label: "F" },
                widgets: [],
            });
        }).toThrow();
    });

});
