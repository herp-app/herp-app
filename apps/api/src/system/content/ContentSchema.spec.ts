import { jest } from '@jest/globals';
import TestSetup from "../../../test/TestSetup.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { ISchema } from "../schemas/ISchema.js";
import Content from "./Content.js";
import ContentSchema from "./ContentSchema.js";

/**
 * @file Unit tests of ContentSchema: building content values with the system fields (authored by
 * a system user).
 */

jest.useFakeTimers();

describe("ContentSchema Tests", () => {

    const test = new TestSetup();
    let contentStructure: ISchema;
    let schema: ContentSchema;

    beforeAll(async () => {
        await test.beforeAll();

        contentStructure = {
            text: {
                type: "field", 
                name: "test",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                fieldType: "string",
                label: "Text",
            }
        };

        schema = new ContentSchema(contentStructure, "system", "bundle");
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
        const values: IValues = {
            text: "test",
            createdBy: "Content__system__users.60225da27a5b7d4bff0bf776",
            updatedBy: "Content__system__users.60225da27a5b7d4bff0bf776",
            createdAt: new Date(),
            updatedAt: new Date(),
            // Unregistered entity ("system/bundle") defaults to tenant-scoped.
            tenant: "Content__system__tenants.5e46457051e6aab371ec6667",
        };

        const data = schema.build(values);
        expect(data).toBeInstanceOf(Content);
        expect(data.values.text).toEqual(values.text);
    });


    it("should not build invalid data", async () => {
        const values: IValues = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

});
