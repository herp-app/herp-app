import TestSetup from "../../../test/TestSetup.js";
import { expectFeatureKeyField, minimalDocumentOf } from "../../../test/configTypes/featureKeyField.js";
import DisplaySchema from "./DisplaySchema.js";

/**
 * @file Specs of the display schema. A display of a bundle names the feature it belongs to in the
 * key `feature`. The schema has to know the key, or a load drops it from the yml. What a schema
 * owes the key is one check for all types: test/configTypes/featureKeyField.ts.
 */

describe("DisplaySchema", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it("holds the key feature as the protected system field right after bundle", () => {
        expectFeatureKeyField(new DisplaySchema(), minimalDocumentOf("display"));
    });
});
