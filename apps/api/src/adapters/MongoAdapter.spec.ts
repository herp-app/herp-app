import { MongoMemoryServer } from 'mongodb-memory-server';
import Schema from '../system/schemas/Schema.js';
import mongoose from 'mongoose';
import BaseCollection from '../system/fields/BaseCollection.js';
import MongoAdapter from './MongoAdapter.js';

let mongoServer: MongoMemoryServer;

describe('Mongo Adapter Tests', () => {
    const collectionName = 'testing__simple';
    const collectionNameComplex = 'testing__complex';

    const simpleSchema = new Schema("BaseCollection").load({
        name: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Name", unique: true},
        age: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "number", label: "Age"},
    });


    const complexSchema = new Schema("BaseCollection").load({
        name: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Name"},
        age: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "number", label: "Age"},
        document: {
            type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: 'document',
            label: 'Document',
            fields: {
                subField: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: 'string', label: 'subField' },
            },
        },
        multiple: { 
            type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: 'multiple', 
            label: 'Multi', 
            items: { 
                type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: 'string', 
                label: 'subMultiple' 
            } 
        },
    });

    const newData: BaseCollection = simpleSchema.build({
        _hid: `Content__${collectionName}.5e46457051e6aab371ec6667`,
        name: 'Hans',
        age: 31,
    });


    const newData2: BaseCollection = simpleSchema.build({
        name: 'Tobias',
        age: 11,
    });

    const newDataComplex = complexSchema.build({
        _hid: `Content__${collectionNameComplex}.604229fd98338f3b4a1d73d2`,
        name: "Foo",
        age: 100,
        document: {
            subField: "My text",
        },
        multiple: ["elem1", "elem2"],

    });

    beforeAll(async () => {
        mongoServer = await MongoMemoryServer.create();
        const connectionString = await mongoServer.getUri();
        const mongoAdapter = MongoAdapter.getInstance();
        await mongoAdapter.init({ main: connectionString });
    });

    afterEach(async () => {
        const collections = await mongoose.connection.db.collections();
        for (const collection of collections) {
            await collection.deleteMany({});
        }
    });

    afterAll(async () => {
        await mongoose.disconnect();
        await mongoServer.stop();
    });

    it('smoke test of MongoAdapter', async () => {
        expect(MongoAdapter.getInstance()).toBeInstanceOf(MongoAdapter);
    });

    it('create new Schema with all storage types', async () => {
        await expect(MongoAdapter.getInstance().createSchema(collectionNameComplex, complexSchema)).resolves.not.toThrow();
    });

    it('create test Schema', async () => {
        await expect(MongoAdapter.getInstance().createSchema(collectionName, simpleSchema)).resolves.not.toThrow();
    });

    it('create new Document', async () => {
        const result = await MongoAdapter.getInstance().createDocument(collectionName, newData);
        expect(result).not.toBe(undefined);
    });

    it('find all Documents of collection', async () => {
        await MongoAdapter.getInstance().createDocument(collectionName, newData);
        await MongoAdapter.getInstance().createDocument(collectionName, newData2);
        const result = await MongoAdapter.getInstance().findDocuments(collectionName, simpleSchema);

        expect(result).toHaveLength(2);
        expect(result[0].name).toBe(newData.values.name);
        expect(result[1].name).toBe(newData2.values.name);
    });

    // `typeof null` is "object", so an empty slot in a list used to reach `.constructor` and take
    // the whole read down — every document in the collection, for every reader, because of one null.
    it('reads a document whose list holds an empty slot', async () => {
        // The complex schema is registered by the earlier case, as the rest of this file relies on.
        await MongoAdapter.getInstance().createDocument(collectionNameComplex, newDataComplex);

        // Planted past the schema, the way a cleared row or a partially written import leaves one.
        await mongoose.connection.db.collection(collectionNameComplex)
            .updateMany({}, { $set: { multiple: ['elem1', null] } });

        const result = await MongoAdapter.getInstance().findDocuments(collectionNameComplex, complexSchema);

        expect(result).toHaveLength(1);
        expect(result[0].multiple).toEqual(['elem1', null]);
    });

    it('find Document by ID', async () => {
        const documentId = await MongoAdapter.getInstance().createDocument(collectionName, newData);

        const result = await MongoAdapter.getInstance().findDocumentById(collectionName, documentId._hid as string);
        expect(newData.values).toMatchObject(result);
    });

    it('update Document by ID', async () => {
        const documentId = await MongoAdapter.getInstance().createDocument(collectionName, newData);
        await MongoAdapter.getInstance().updateDocumentById(collectionName, documentId._hid as string, simpleSchema.build({ name: 'Walter', age: 39 }, newData.values));

        const result = await MongoAdapter.getInstance().findDocumentById(collectionName, documentId._hid as string);
        expect(result).toMatchObject({ name: 'Walter', age: 39 });
    });

    it('count Documents of collection', async () => {
        await MongoAdapter.getInstance().createDocument(collectionName, newData);
        await MongoAdapter.getInstance().createDocument(collectionName, newData2);
        const result = await MongoAdapter.getInstance().countDocuments(collectionName, simpleSchema);
        expect(result).toEqual(2);
    });

    it('delete Document by ID', async () => {
        const mongoAdapter = await MongoAdapter.getInstance();
        const document = await mongoAdapter.createDocument(collectionName, newData);

        const result = await mongoAdapter.findDocumentById(collectionName, document._hid as string);
        expect(newData.values).toMatchObject(result);

        await mongoAdapter.deleteDocumentById(collectionName, document._hid as string);

        const afterDeleteResult = await mongoAdapter.findDocumentById(collectionName, document._hid as string);
        expect(afterDeleteResult.deleted).toBeTruthy();
    });


    it('create and fetch of a complex document', async () => {
        const result = await MongoAdapter.getInstance().createDocument(collectionNameComplex, newDataComplex);
        expect(result).toEqual(newDataComplex.values);
    });

    it('_removeMongoId does not crash on a null inside an array (dangling reference target)', () => {
        // Regression: _populate writes null into a `multiple` reference array for
        // a dangling target; typeof null === "object" reached elem.constructor and
        // threw, taking down every read of the collection.
        const adapter = MongoAdapter.getInstance() as unknown as {
            _removeMongoId: (data: Record<string, unknown>) => Record<string, unknown>;
        };

        const withNullInArray = {
            _id: "abc",
            name: "keep",
            roles: ["Role.1", null, "Role.2"],
            nested: [{ _id: "x", value: "v" }],
        };

        let result: Record<string, unknown> | undefined;
        expect(() => { result = adapter._removeMongoId(withNullInArray); }).not.toThrow();
        // null is preserved, _id stripped, object elements still recursed.
        expect(result).toEqual({
            name: "keep",
            roles: ["Role.1", null, "Role.2"],
            nested: [{ value: "v" }],
        });
    });

    it('_removeMongoId does not crash on a top-level null value', () => {
        const adapter = MongoAdapter.getInstance() as unknown as {
            _removeMongoId: (data: Record<string, unknown>) => Record<string, unknown>;
        };
        expect(() => adapter._removeMongoId({ _id: "abc", ref: null, name: "keep" })).not.toThrow();
    });


    it('should not create a unique field with same entries', async () => {
        const data = simpleSchema.build({
            name: "Foo2",
            age: 100,
        });

        const result = await MongoAdapter.getInstance().createDocument(collectionName, data);
        expect.assertions(2);
        expect(result).toEqual(data.values);
        try {
            await MongoAdapter.getInstance().createDocument(collectionName, data);
        } catch (e) {
            expect(e).toBeInstanceOf(Error);
        }
    });


    describe("References and Population behavior", () => {
        const collectionNameReference = "testing__reference";
        const referenceSchema = new Schema("BaseCollection").load({
            single: {
                type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: 'reference',
                label: 'Single Reference',
                reference: {
                    type: "Content__" + collectionName,
                }
            },
            multiple: { 
                type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: 'referenceMultiple', 
                label: 'Multi', 
                references: [
                    {
                        type:  "Content__" + collectionName,
                    },
                    {
                        type: "Content__" + collectionNameComplex,
                    },
                ],
            },
        });

        const referenceDocument = referenceSchema.build({
            _hid: `Content__${collectionNameReference}.5e46457051e6aab371ec6667`,
            single: newData._hid.toString(),
            multiple: newDataComplex._hid.toString(),
        });

        beforeAll(async () => {
            await MongoAdapter.getInstance().createSchema(collectionNameReference, referenceSchema);
        });

        beforeEach(async () => {
            await MongoAdapter.getInstance().createDocument(collectionNameComplex, newDataComplex);
            await MongoAdapter.getInstance().createDocument(collectionName, newData);
            await MongoAdapter.getInstance().createDocument(collectionNameReference, referenceDocument);
        });
        
        it('populate reference by path', async () => {
            const loadedWithReferences = await MongoAdapter.getInstance().findDocumentById(collectionNameReference, "5e46457051e6aab371ec6667", undefined, {paths: [["single"], ["multiple"]]});
            const singleDoc = await MongoAdapter.getInstance().findDocumentById(collectionName, newData._hid.toString());
            const complexDoc = await MongoAdapter.getInstance().findDocumentById(collectionNameComplex, newDataComplex._hid.toString());
            
            expect(loadedWithReferences.single).toEqual(singleDoc);
            expect(loadedWithReferences.multiple["_document"]).toEqual(complexDoc);
        });

        it('populate reference by partial path', async () => {
            const loadedWithReferences = await MongoAdapter.getInstance().findDocumentById(collectionNameReference, "5e46457051e6aab371ec6667", undefined, {paths: [["single"]]});
            const singleDoc = await MongoAdapter.getInstance().findDocumentById(collectionName, newData._hid.toString());
            const complexDoc = await MongoAdapter.getInstance().findDocumentById(collectionNameComplex, newDataComplex._hid.toString());
            
            expect(loadedWithReferences.single).toEqual(singleDoc);
            expect(loadedWithReferences.multiple["_document"]).not.toEqual(complexDoc);
        });

        it('populate reference by level', async () => {
            const loadedWithReferences = await MongoAdapter.getInstance().findDocumentById(collectionNameReference, "5e46457051e6aab371ec6667", undefined, {level: 1});
            const singleDoc = await MongoAdapter.getInstance().findDocumentById(collectionName, newData._hid.toString());
            const complexDoc = await MongoAdapter.getInstance().findDocumentById(collectionNameComplex, newDataComplex._hid.toString());
            
            expect(loadedWithReferences.single).toEqual(singleDoc);
            expect(loadedWithReferences.multiple["_document"]).toEqual(complexDoc);
        });

    });


    describe('versions store target', () => {
        const versionsCollection = 'testing__versions';
        const versionDoc = simpleSchema.build({
            _hid: `Content__${versionsCollection}.5e46457051e6aab371ec6667`,
            name: 'Snapshot',
            age: 7,
        });

        beforeAll(async () => {
            await MongoAdapter.getInstance().createSchema(versionsCollection, simpleSchema, "versions");
        });

        it('writes and reads back through the versions connection', async () => {
            await MongoAdapter.getInstance().createDocument(versionsCollection, versionDoc, "versions");

            const results = await MongoAdapter.getInstance().findDocuments(versionsCollection, simpleSchema, { store: "versions" });
            expect(results).toHaveLength(1);
            expect(results[0].name).toBe('Snapshot');

            const count = await MongoAdapter.getInstance().countDocuments(versionsCollection, simpleSchema, undefined, "versions");
            expect(count).toBe(1);

            const byId = await MongoAdapter.getInstance().findDocumentById(versionsCollection, versionDoc._hid.toString(), undefined, undefined, "versions");
            expect(byId.name).toBe('Snapshot');
        });

        it('keeps the versions model separate from the main registry', async () => {
            // The collection only exists on the versions store; reading it via
            // the default main store finds no registered model.
            await expect(
                MongoAdapter.getInstance().findDocuments(versionsCollection, simpleSchema),
            ).rejects.toBeTruthy();
        });
    });
});
