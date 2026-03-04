import FieldIndex from "./index.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import type { IValues } from "../BaseCollection.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import FieldDocument, { type IFieldDocument } from "./FieldDocument.js";

describe("FieldDocument Tests", () => {

    FieldIndex; // Needs FieldIndex to preload all fields because FieldDocument is special and needs all other fields.

    const fieldConfiguration: IFieldDocument = {
        type: "field", 
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        fieldType: "document",
        label: "Test Field",
        description: "My custom description of this field",
        optional: false,
        fields: {
            text: {
                type: "field", 
                name: "test",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                fieldType: "string",
                label: "subfield",
            },
            done: {
                type: "field", 
                name: "test",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                fieldType: "boolean",
                label: "subfield",
            }
        }
    };

    it("should validate data", async () => {
        const field = new FieldDocument(fieldConfiguration);
        let valid = field.validate({validationMode: ValidationMode.create}, {_hid: "Document.60225da27a5b7d4bff0bf776", text: "new", done: true, }, );
        expect(valid).toStrictEqual({_hid: "Document.60225da27a5b7d4bff0bf776", text: "new", done: true, }, );
    });

    it("should not load invalid field configuration", async () => {
        expect(() => {
            new FieldDocument({
                ...fieldConfiguration,
                fields: {
                    // @ts-expect-error
                    wrong: { type: "string"},
                }
            });
        }).toThrow();
    });
    

    it("should validate optional data", async () => {
        const field = new FieldDocument({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});
        
        expect(valid).toBeUndefined();
    });

    it("required field should be optional on update", async () => {
        const field = new FieldDocument(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, {text: "new", done: true });

        expect(valid).toStrictEqual( {text: "new", done: true });
    });


    it("should set default value", async () => {
        const field = new FieldDocument({
            ...fieldConfiguration,
            fields: {
                text: {
                    type: "field", 
                    name: "test",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                    fieldType: "string",
                    label: "subfield",
                    defaultValue: "hello world"
                },
                done: {
                    type: "field", 
                    name: "test",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                    fieldType: "boolean",
                    label: "subfield",
                    defaultValue: true,
                }
            },
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create}, {}) as IValues;
        expect(valid).toStrictEqual( {_hid: valid._hid, text: "hello world", done: true });
    });

    
    it("should throw error when value is invalid", async () => {
        const field = new FieldDocument(fieldConfiguration);

        const data = "my Text";

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });

    it("should throw error when value is empty", async () => {
        const field = new FieldDocument(fieldConfiguration);

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrow();
    });


    it("should protect the complete field", async () => {
        const field = new FieldDocument(fieldConfiguration);

        const value1 = field.validate(
            {validationMode: ValidationMode.update},
            {text: "new", done: true, }, 
            {text: "old", done: false, }
        ) as IValues;
        expect(value1).toEqual(
            {_hid: value1._hid, text: "new", done: true}
        );

        const protectedField = field.protect();

        const value2 = protectedField.validate(
            {validationMode: ValidationMode.update},
            {text: "newer", done: false}, 
            { text: "new", done: true},
        );
        expect(value2).toEqual({ text: "new", done: true});
    });


    it("should protect partial sub values of the field", async () => {
        const field = new FieldDocument(fieldConfiguration).protect("text");

        const value = field.validate(
            {validationMode: ValidationMode.update},
            {text: "new", done: false},
            {text: "old", done: true}
        ) as IValues;
        delete value._hid;
        expect(value).toEqual(
            {text: "old", done: false}
        );
    });

    it("should take initial value of a protected field", async () => {
        const field = new FieldDocument(fieldConfiguration);
        field.protect();
        const value = field.validate(
            {validationMode: ValidationMode.create},
            {text: "hello", done: false}
        ) as IValues;
        delete value._hid;
        expect(value).toEqual({
            text: "hello", done: false,
        });
    });

    it("required clear the fields value", async () => {
        const field = new FieldDocument(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, null, {text: "new", done: true });

        expect(valid).toBeUndefined();
    });



    it("should validate forbidden field as undefined", async () => {
        const field = new FieldDocument({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, {text: "new", done: true });
        
        expect(valid).toBeUndefined();
    });


    it("should validate forbidden subfield as undefined", async () => {
        const field = new FieldDocument({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid("text");

        const valid = field.validate({validationMode: ValidationMode.create}, {text: "new", done: true }) as IValues;
        delete valid._hid;
        expect(valid).toEqual({done: true});
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldDocument(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, {text: "new", done: false }, {text: "old", done: true });

        expect(valid).toEqual({text: "old", done: true });
    });

    describe("test fieldDocument with references", () => {
        const test = new TestSetup();

        let field1;
        let field2;

        beforeAll(async () => {
            field1 = ConfigurationGenerator.fields.fieldString();
            test.addConfiguration(field1);
            field2 = ConfigurationGenerator.fields.fieldNumber();
            test.addConfiguration(field2);

            await test.beforeAll();
        });
        beforeEach(async () => {
            await test.beforeEach();
        });
        afterEach(async () => {
            await test.afterEach();
        });
        afterAll(async () => {
            await test.afterAll();
        });

        it("validate content with field documentation with references in configuration", async () => {
            const configuration: IFieldDocument = ConfigurationGenerator.fields.fieldDocument({
                name: field1._hid,
                age: field2._hid,
            });
            const field = new FieldDocument(configuration);

            const valid = field.validate({validationMode: ValidationMode.create}, {name: "Martin", age: 22 }) as IValues;

            expect(valid).toEqual({_hid: valid._hid, name: "Martin", age: 22});
        });
    });

});
