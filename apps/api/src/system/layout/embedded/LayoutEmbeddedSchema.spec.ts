import TestSetup from "../../../../test/TestSetup.js";
import { expectFeatureKeyField, minimalDocumentOf } from "../../../../test/configTypes/featureKeyField.js";
import LayoutEmbedded, { type ILayoutEmbedded } from "./LayoutEmbedded.js";
import LayoutEmbeddedSchema from "./LayoutEmbeddedSchema.js";

/**
 * @file Tests of the embedded layout schema: valid and invalid embedded layouts, and the key
 * `feature`, which the schema knows as the protected system field right after `bundle`.
 */

describe("LayoutEmbeddedSchema Tests", () => {

    const test = new TestSetup();

    let schema: LayoutEmbeddedSchema;

    beforeAll(async () => {
        await test.beforeAll();

        schema  = new LayoutEmbeddedSchema();
    });
    
    it("should build valid data", async () => {
        const values: ILayoutEmbedded = {
            _hid: "LayoutEmbedded.5e464570b8bb5fe826741c97",
            label: "Test",
            name: "test",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            type: "layoutEmbedded",
            embeddedType: {
                custom: {
                    url: "http://localhost"
                }
            }
        };

        const data = schema.build(values);
        expect(data).toBeInstanceOf(LayoutEmbedded);
        expect(data.cloneValues()).toMatchObject({
            ...values,
            _hid: "LayoutEmbedded.5e464570b8bb5fe826741c97",
        });
    });


    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: ILayoutEmbedded = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

    it("holds the key feature as the protected system field right after bundle", () => {
        expectFeatureKeyField(new LayoutEmbeddedSchema(), minimalDocumentOf("layoutEmbedded"));
    });

});
