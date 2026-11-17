import Field, { type IField } from "./Field.js";
import SchemaStarter from "../schemas/SchemaStarter.js";
import { StorageTypes } from "../../adapters/MongoAdapter.js";

/**
 * @file Unit tests of the abstract Field base: its shared attributes, refusal of an invalid
 * configuration, forbidding a field and the hid shape of the default widgets.
 */

// creates a test class to test the abstract class
class FieldTest extends Field {
    validate(): unknown { return undefined; }
    public readonly storageType = StorageTypes.String;
}

describe("Field Tests", () => {

    const fieldConfiguration: IField = {
        label: "Test Field",
        type: "field", 
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
        fieldType: "string",
        description: "My custom description of this field",
    };

    const fieldConfigurationSchema = Field.schemaRaw;

    const schema =  new SchemaStarter("Field", fieldConfigurationSchema);

    it("should setup attributes", async () => {
        const field = new FieldTest(fieldConfiguration, schema);

        expect(field.label).toEqual(fieldConfiguration.label);
        expect(field.description).toEqual(fieldConfiguration.description);
        expect(field.optional).toBeFalsy();
        expect(field.defaultValue).toBeUndefined();
    });


    it("should not load invalid configuration", async () => {
        expect(() => {
            // @ts-expect-error
            new FieldTest({jon: "doe"}, schema);
        }).toThrow();
    });

    it("should forbid the field", async () => {
        const field = new FieldTest(fieldConfiguration, schema);
        field.forbid();
        expect(field.forbidden).toBeTruthy();
    });

    // The pattern had an unescaped dot, so any character between type and id passed.
    it("takes only a FieldWidget hid as default widget", () => {
        const widget = "FieldWidget.67ce1a01b3f4e7a1c0d5e020";
        const field = new FieldTest({ ...fieldConfiguration, defaultInputWidget: widget, defaultDisplayWidget: widget }, schema);
        expect(field.defaultInputWidget).toBe(widget);
        expect(field.defaultDisplayWidget).toBe(widget);

        for (const invalid of [
            "FieldWidget_67ce1a01b3f4e7a1c0d5e020",
            "FieldWidgetX67ce1a01b3f4e7a1c0d5e020",
            "FieldWidgetType.67ce1a01b3f4e7a1c0d5e020",
            "FieldWidget.67CE1A01B3F4E7A1C0D5E020",
            "xFieldWidget.67ce1a01b3f4e7a1c0d5e020",
        ]) {
            expect(() => new FieldTest({ ...fieldConfiguration, defaultInputWidget: invalid }, schema)).toThrow();
            expect(() => new FieldTest({ ...fieldConfiguration, defaultDisplayWidget: invalid }, schema)).toThrow();
        }
    });


});
