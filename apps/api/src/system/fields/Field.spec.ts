import Field, { type IField } from "./Field.js";
import SchemaStarter from "../schemas/SchemaStarter.js";

// creates a test class to test the abstract class
class FieldTest extends Field {
    validate(val1, val2, val3) {}
    storageType: any;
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


});
