import { jest } from "@jest/globals";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import type { IBundle } from "../bundles/Bundle.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { ISchema, PreparedFieldValues, RecordReader } from "../schemas/ISchema.js";
import ContentSchema from "./ContentSchema.js";
import ContentService from "./ContentService.js";

/**
 * @file Unit tests of ContentService: creating, loading, listing, updating and deleting content of
 * a generated entity (authored by a system user), and how an update's own preparation pass reads:
 * with the caller's reader, as a write to a record that already exists.
 */


describe("Content App Tests", () => {

    const test = new TestSetup();
    let bundle: IBundle;

    beforeAll(async () => {
        bundle = ConfigurationGenerator.bundles.bundle();
        test.addConfiguration(bundle);

        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity({fields: [{...ConfigurationGenerator.fields.fieldString(), name: "text"}], numberOfFields: 0}),
            name: "foo",
            label: "Entity Foo",
            bundle: bundle._hid.toString(),
        });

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

    const systemFieldsValues = {
        createdBy: "Content__system__users.60225da27a5b7d4bff0bf776",
        updatedBy: "Content__system__users.60225da27a5b7d4bff0bf776",
        createdAt: new Date(),
        updatedAt: new Date(),
        // Inline ContentSchemas built for unregistered entities default to
        // tenant-scoped (see ContentSchema), so test content needs a tenant.
        tenant: "Content__system__tenants.5e46457051e6aab371ec6667",
    };

    it("should create a new content entry", async () => {
        const newDocument: IValues = {
            text: "My Text fields value",
            ...systemFieldsValues,
        };
        const document = ContentService.getInstance().getContentSchemaByName(bundle.name, "foo").build(newDocument);


        const output = await ContentService.getInstance().create(document);
        
        expect(test.mocks.MongoAdapter.createDocument).toHaveBeenCalledTimes(1);
        expect(output.values.text).toEqual(newDocument.text);
        expect(output.values).toHaveProperty("_hid");
    });


    it("should not create a new content that does not exist", async () => {
 
        const newDocument: IValues = {
            text: "My Text fields value",
            ...systemFieldsValues,
        };
        
        expect.assertions(1);
        
        try {
            const document = ContentService.getInstance().getContentSchemaByName(bundle.name, "bar").build(newDocument);
            await ContentService.getInstance().create(document);
        } catch (e) {
            expect(e).toBeInstanceOf(Error);
        }
    });


    it("should update content entry", async () => {
        const newDocument: IValues = {
            text: "My Text fields value",
            ...systemFieldsValues,
        };
        const document = ContentService.getInstance().getContentSchemaByName(bundle.name, "foo").build(newDocument);

        const output = await ContentService.getInstance().update("myIdd", document);

        expect(output.values.text).toEqual(newDocument.text);
        expect(output.values).toHaveProperty("_hid");
    });


    it("hands the caller's reader to its own preparation pass as a write to a stored record, and runs none when the caller prepared", async () => {
        const schema = ContentService.getInstance().getContentSchemaByName(bundle.name, "foo");
        const prepare = jest.spyOn(schema, "prepare");
        const readRecord: RecordReader = (_hid, values) => values;
        const document = schema.build({ text: "written for a user", ...systemFieldsValues });

        try {
            await ContentService.getInstance().update("myIdd", document, { readRecord });
            expect(prepare).toHaveBeenCalledTimes(1);
            expect(prepare).toHaveBeenCalledWith(document.values, undefined, { allocateCounters: true, readRecord, existingRecord: true });

            prepare.mockClear();
            const prepared: PreparedFieldValues = new Map();
            await ContentService.getInstance().update("myIdd", document, { prepared, readRecord });
            expect(prepare).not.toHaveBeenCalled();
        } finally {
            prepare.mockRestore();
        }
    });


    it("should not update a not existing entity", async () => {
        const newDocument: IValues = {
            text: "My Text fields value",
            ...systemFieldsValues,
        };
        const schema: ISchema = {
            text: ConfigurationGenerator.fields.fieldString(),
        };

        const document = new ContentSchema(schema, bundle.name, "foo2").build(newDocument);
        
        expect.assertions(1);
        
        try {
            await ContentService.getInstance().update("myIdd", document);
        } catch (e) {
            expect(e).toBeInstanceOf(Error);
        }
    });


    it("should not update a not existing bundle", async () => {
        const newDocument: IValues = {
            text: "My Text fields value",
            ...systemFieldsValues,
        };
        const schema: ISchema = {
            text: ConfigurationGenerator.fields.fieldString(),
        };

        
        expect.assertions(1);
        
        try {
            const document = new ContentSchema(schema, "bar2", "foo2").build(newDocument);
            await ContentService.getInstance().update("myIdd", document);
        } catch (e) {
            expect(e).toBeInstanceOf(Error);
        }
    });


    it("should load a content by id", async () => {
        test.mocks.MongoAdapter.findDocumentById.mockImplementationOnce(async (collection, id, bc) => {
            return {
                text: "My Text fields value",
                ...systemFieldsValues,
            }; 
        });
        
        const output = await ContentService.getInstance().getByNameAndId({bundle: bundle.name, entity: "foo", id: "Content.myId"});
        
        expect(test.mocks.MongoAdapter.findDocumentById).toHaveBeenCalledTimes(1);
        expect(output.values.text).toEqual("My Text fields value");
        expect(output.values).toHaveProperty("_hid");
    });


    it("should delete a content by id", async () => {
        test.mocks.MongoAdapter.deleteDocumentById.mockImplementationOnce(async (collection, id) => {
            return {
                text: "My Text fields value",
                ...systemFieldsValues,
            }; 
        });
        
        const output = await ContentService.getInstance().deleteByNameAndId(bundle.name, "foo", "Content.myId");
        
        expect(test.mocks.MongoAdapter.deleteDocumentById).toHaveBeenCalledTimes(1);
        expect(output.values.text).toEqual("My Text fields value");
        expect(output.values).toHaveProperty("_hid");
    });


    it("should fetch all documents of a collection", async () => {
        test.mocks.MongoAdapter.findDocuments.mockImplementationOnce(async (collection, args, populate) => {
            return [
                {text: "first", ...systemFieldsValues},
                {text: "second", ...systemFieldsValues},
                {text: "third", ...systemFieldsValues},
            ]; 
        });
        test.mocks.MongoAdapter.countDocuments.mockImplementationOnce(async () => 3);
        
        const output = await ContentService.getInstance().get(bundle.name, "foo");
        
        expect(test.mocks.MongoAdapter.findDocuments).toHaveBeenCalledTimes(1);
        expect(output.data).toHaveLength(3);
        expect(output.length).toBe(3);
    });


    it("should load all entities from EntityService", async () => {
        const contentSchemas = ContentService.getInstance().getContentSchemas().filter(items => items.bundle !== "system");
        expect(contentSchemas).toHaveLength(1);
        expect(contentSchemas[0]).toBeInstanceOf(ContentSchema);
        expect(contentSchemas[0].entity).toEqual("foo");
        expect(contentSchemas[0].bundle).toEqual(bundle.name);
    });


    it("should return all content schemas", async () => {
        const contentServiceInstance = ContentService.getInstance();
        expect(contentServiceInstance.getContentSchemas().filter(items => items.bundle !== "system")).toHaveLength(1);
    });
    
    
});