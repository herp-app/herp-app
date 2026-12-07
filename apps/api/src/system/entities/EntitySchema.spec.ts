import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import { expectFeatureKeyField, minimalDocumentOf } from "../../../test/configTypes/featureKeyField.js";
import Entity from "./Entity.js";
import type { IEntity } from "./Entity.js";
import EntitySchema from "./EntitySchema.js";

/**
 * @file Tests of the entity schema: valid and invalid entities, and the key `feature`, which the
 * schema knows as the protected system field right after `bundle`.
 */

describe("EntitySchema Tests", () => {

    const test = new TestSetup();
    let schema: EntitySchema;

    beforeAll(async () => {
        await test.beforeAll();
        schema = new EntitySchema();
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



    it("should build valid data", async () => {
        const values: IEntity = {
            ...ConfigurationGenerator.entities.entity(),
            name: "test",
            label: "Test bundle",
            type: "entity",
        };

        const data = schema.build(values);
        expect(data).toBeInstanceOf(Entity);
        expect(data.values.name).toEqual(values.name);
        expect(data.values.bundle.toString()).toEqual(values.bundle);
        expect(data.values.label).toEqual(values.label);
        expect(data.values.type).toEqual("entity");
    });


    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: IEntity = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

    it("holds the key feature as the protected system field right after bundle", () => {
        expectFeatureKeyField(new EntitySchema(), minimalDocumentOf("entity"));
    });

});
