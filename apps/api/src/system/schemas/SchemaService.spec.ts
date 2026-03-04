import { jest } from '@jest/globals';
import SchemaService from "./SchemaService.js";
import _ from 'lodash';
import BundleSchema from "../bundles/BundleSchema.js";
import TestSetup from "../../../test/TestSetup.js";

// @ts-ignore 
SchemaService.getInstance = jest.fn().mockImplementation(() => { return new SchemaService(); });

describe("Schema Service Tests", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();

    });

    afterAll(async () => {
        await test.afterAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    it('smoke test', () => {
        expect(SchemaService.getInstance()).toBeInstanceOf(SchemaService);
    });

    it("should request a schema", async () => {
        const schemaService = SchemaService.getInstance();
        const schema = schemaService.getSchema("bundle");
        expect(schema).toBeInstanceOf(BundleSchema);

        const schema2 = schemaService.getSchema("bundle");
        expect(schema2).toStrictEqual(schema);
    });


    it("should get types of schemas", async () => {
        const schemaService = SchemaService.getInstance();
        expect(schemaService.getSchema("bundle")).toBeInstanceOf(BundleSchema);
    });
});