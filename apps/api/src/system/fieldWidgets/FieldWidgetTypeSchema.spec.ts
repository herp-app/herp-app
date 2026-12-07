import TestSetup from "../../../test/TestSetup.js";
import { expectFeatureKeyField, minimalDocumentOf } from "../../../test/configTypes/featureKeyField.js";
import FieldWidgetTypeSchema from "./FieldWidgetTypeSchema.js";

/**
 * @file Tests of FieldWidgetTypeSchema. A widget type of a bundle names the feature it belongs to
 * in the key `feature`. The schema has to know the key, or a load drops it from the yml. The one
 * check of the key (test/configTypes/featureKeyField.ts) holds the schema to all it owes the key.
 */

describe("FieldWidgetTypeSchema", () => {

    const test = new TestSetup();

    beforeAll(async () => { await test.beforeAll(); });
    afterAll(async () => { await test.afterAll(); });

    it("holds the key feature as the protected system field right after bundle", () => {
        expectFeatureKeyField(new FieldWidgetTypeSchema(), minimalDocumentOf("fieldWidgetType"));
    });
});
