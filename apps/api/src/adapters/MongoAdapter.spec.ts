import { jest } from '@jest/globals';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Schema from '../system/schemas/Schema.js';
import mongoose from 'mongoose';
import BaseCollection from '../system/fields/BaseCollection.js';
import Filter from '../system/filters/Filter.js';
import type { IFilter } from '../system/filters/Filter.js';
import FilterSchema from '../system/filters/FilterSchema.js';
import DataError from '../system/systemLogMessages/DataError.js';
import NotFoundError from '../system/systemLogMessages/NotFoundError.js';
import UniqueViolationError from '../system/systemLogMessages/UniqueViolationError.js';
import MongoAdapter from './MongoAdapter.js';
import { IndexChangeLog, LIST_INDEX_NAME, TEXT_INDEX_NAME, reconcileIndexes, type IWantedIndex } from './mongoIndexReconcile.js';
import SystemLogMessageService from '../system/systemLogMessages/SystemLogMessageService.js';
import { CONTENT_TYPE_ROOT, joinType, toHid } from 'herp-types';

/**
 * @file Tests of the MongoAdapter against an in-memory MongoDB: CRUD, population of references
 * (dangling targets and targets of an unregistered model included), the built-filter guard and
 * filter conversion (empty `$in`, conditions on a referenceMultiple and on lists of them),
 * deterministic paging, the typed write errors (unique violation, missing record), the versions
 * store, the field indexes (reference fields included, the key of a backwards lookup, and the
 * referenced id of a referenceMultiple and of lists of references), the reconcile of herp's own
 * indexes and backwards lookups, which leave soft-deleted records out. A dateRange indexes its
 * parts start and seriesEnd, a range condition on `<field>.start` uses that index, and the window
 * condition finds the records that overlap a time window.
 */

let mongoServer: MongoMemoryServer;

/** A record of the reference collection as Mongo stores it, its referenceMultiple a subdocument. */
interface IStoredRecord {
    _id: mongoose.Types.ObjectId;
    _hid: string;
    single?: mongoose.Types.ObjectId;
    multiple?: { _objectId: mongoose.Types.ObjectId; _document?: mongoose.Types.ObjectId; _type: string; _model?: string };
}

describe('Mongo Adapter Tests', () => {
    const collectionName = 'testing__simple';
    const collectionNameComplex = 'testing__complex';
    /** The content types of the two collections. Each is "Content__" plus the collection name. */
    const simpleType = joinType(CONTENT_TYPE_ROOT, collectionName);
    const complexType = joinType(CONTENT_TYPE_ROOT, collectionNameComplex);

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
        _hid: toHid(simpleType, '5e46457051e6aab371ec6667'),
        name: 'Hans',
        age: 31,
    });


    const newData2: BaseCollection = simpleSchema.build({
        name: 'Tobias',
        age: 11,
    });

    const newDataComplex = complexSchema.build({
        _hid: toHid(complexType, '604229fd98338f3b4a1d73d2'),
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

    // Mongo's E11000 used to reach REST as an unknown error, a 500 — a taken value is the
    // client's conflict (409), and the message has to say which field it is.
    it('a unique violation on create or update is a UniqueViolationError (a DataError) naming the field', async () => {
        const adapter = MongoAdapter.getInstance();
        await adapter.awaitIndexBuild(collectionName);
        await adapter.createDocument(collectionName, newData);
        await adapter.createDocument(collectionName, newData2);

        const onCreate = await adapter.createDocument(collectionName, simpleSchema.build({ name: 'Hans', age: 50 }))
            .catch((error: unknown) => error);
        expect(onCreate).toBeInstanceOf(UniqueViolationError);
        expect(onCreate).toBeInstanceOf(DataError);
        expect(onCreate).toHaveProperty('fields', ['name']);
        expect((onCreate as Error).message).toMatch(/"name"/);

        const onUpdate = await adapter.updateDocumentById(collectionName, newData2._hid.toString(), simpleSchema.build({ name: 'Hans', age: 11 }, newData2.values))
            .catch((error: unknown) => error);
        expect(onUpdate).toBeInstanceOf(UniqueViolationError);
        expect(onUpdate).toHaveProperty('fields', ['name']);
    });

    // Both used to dereference the missing document's null result (a TypeError, a 500); the
    // reads answer a missing record with NotFoundError, which REST maps to 404.
    it('update and delete of a missing record throw the NotFoundError of the reads', async () => {
        const adapter = MongoAdapter.getInstance();
        const missing = toHid(simpleType, '5e46457051e6aab371ec0001');
        const message = `No content found for this request: ${collectionName} and id: ${missing}`;

        const onUpdate = await adapter.updateDocumentById(collectionName, missing, simpleSchema.build({ name: 'Ghost', age: 1 }))
            .catch((error: unknown) => error);
        expect(onUpdate).toBeInstanceOf(NotFoundError);
        expect((onUpdate as Error).message).toBe(message);

        const onDelete = await adapter.deleteDocumentById(collectionName, missing).catch((error: unknown) => error);
        expect(onDelete).toBeInstanceOf(NotFoundError);
        expect((onDelete as Error).message).toBe(message);

        // Neither write created the record on its way.
        expect(await adapter.countDocuments(collectionName, simpleSchema)).toBe(0);
    });

    // Records equal under the sort keys (a bulk import sharing one updatedAt) came back in
    // whatever order the server picked, so skip/limit pages could repeat or skip records.
    it('pages over equal sort keys are deterministic: ties break on _id in the direction of the sort', async () => {
        const adapter = MongoAdapter.getInstance();
        // Inserted out of id order, so the natural order is no accidental answer.
        const ids = ['5e46457051e6aab371ec0003', '5e46457051e6aab371ec0001', '5e46457051e6aab371ec0002'];
        for (const id of ids) {
            await adapter.createDocument(collectionName, simpleSchema.build({ _hid: toHid(simpleType, id), name: `Same ${id}`, age: 7 }));
        }
        const ascending = [...ids].sort().map((id) => toHid(simpleType, id));

        const pages: string[] = [];
        for (let skip = 0; skip < ids.length; skip++) {
            const page = await adapter.findDocuments(collectionName, simpleSchema, { sort: { age: 1 }, skip, limit: 1 });
            pages.push(String(page[0]._hid));
        }
        expect(pages).toEqual(ascending);

        expect(await adapter.findDocumentIds(collectionName, simpleSchema, { sort: { age: -1 } })).toEqual([...ascending].reverse());
        // A sort that names the identity itself is total already and stays as asked.
        expect(await adapter.findDocumentIds(collectionName, simpleSchema, { sort: { _hid: 1 } })).toEqual(ascending);
    });


    describe("References and Population behavior", () => {
        const collectionNameReference = "testing__reference";
        const referenceType = joinType(CONTENT_TYPE_ROOT, collectionNameReference);
        const referenceSchema = new Schema("BaseCollection").load({
            single: {
                type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: 'reference',
                label: 'Single Reference',
                reference: {
                    type: simpleType,
                }
            },
            multiple: { 
                type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: 'referenceMultiple', 
                label: 'Multi', 
                references: [
                    {
                        type:  simpleType,
                    },
                    {
                        type: complexType,
                    },
                ],
            },
        });

        const referenceDocument = referenceSchema.build({
            _hid: toHid(referenceType, '5e46457051e6aab371ec6667'),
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

        // A referenceMultiple whose target is gone used to throw (`null.toObject()`) inside the
        // populate promise, which then never settled: the read hung instead of answering. The
        // target populates to null, as a single reference does, and the stored reference stays,
        // so the read still names the hid like an unpopulated one.
        it('populating a dangling target neither throws nor drops the stored referenceMultiple', async () => {
            const goneId = '5e46457051e6aab371ec0000';
            const dangling = referenceSchema.build({
                _hid: toHid(referenceType, '5e46457051e6aab371ec6668'),
                single: toHid(simpleType, goneId),
                multiple: toHid(complexType, goneId),
            });
            await MongoAdapter.getInstance().createDocument(collectionNameReference, dangling);

            const byId = await MongoAdapter.getInstance().findDocumentById(collectionNameReference, dangling._hid.toString(), undefined, { level: 1 });
            expect(byId.single).toBeNull();
            expect(byId.multiple).toMatchObject({ _type: complexType, _model: collectionNameComplex, _document: null });
            expect(String((byId.multiple as Record<string, unknown>)._objectId)).toBe(goneId);

            const listed = await MongoAdapter.getInstance().findDocuments(collectionNameReference, referenceSchema, { populate: { paths: [["multiple"]] } });
            const listedDangling = listed.find((record) => record._hid === dangling._hid.toString());
            expect(listedDangling?.multiple).toMatchObject({ _type: complexType, _document: null });
            // The live target next to it still populates.
            expect(listed.find((record) => record._hid === referenceDocument._hid.toString())?.multiple).toMatchObject({ _document: { name: "Foo" } });
        });

        // A target whose model is not registered (a typo, a removed entity, an app no longer
        // installed) made mongoose throw MissingSchemaError for the whole populate, so every
        // populated read of a record holding one failed. It stays unpopulated instead, its
        // reference as stored, and everything else still populates.
        it('populating a target of an unregistered model leaves it as stored', async () => {
            const ghostId = new mongoose.Types.ObjectId('5e46457051e6aab371ec0001');
            const recordHex = '5e46457051e6aab371ec6669';
            const ghostRecord = `Content__${collectionNameReference}.${recordHex}`;
            await MongoAdapter.getInstance().getNativeDb().collection<IStoredRecord>(collectionNameReference).insertOne({
                _id: new mongoose.Types.ObjectId(recordHex),
                _hid: ghostRecord,
                single: new mongoose.Types.ObjectId(newData._hid.toHexString()),
                multiple: { _objectId: ghostId, _document: ghostId, _type: "Content__ghost__things", _model: "ghost__things" },
            });
            const singleDoc = await MongoAdapter.getInstance().findDocumentById(collectionName, newData._hid.toString());

            const byId = await MongoAdapter.getInstance().findDocumentById(collectionNameReference, recordHex, undefined, { level: 1 });
            expect(byId.single).toEqual(singleDoc);
            expect(byId.multiple).toMatchObject({ _type: "Content__ghost__things", _model: "ghost__things" });
            expect(String((byId.multiple as Record<string, unknown>)._document)).toBe(ghostId.toHexString());

            const listed = await MongoAdapter.getInstance().findDocuments(collectionNameReference, referenceSchema, { populate: { level: 1 } });
            expect(listed.find((record) => record._hid === ghostRecord)?.multiple).toMatchObject({ _model: "ghost__things" });
            expect(listed.find((record) => record._hid === referenceDocument._hid.toString())?.multiple).toMatchObject({ _document: { name: "Foo" } });
        });

    });


    describe('versions store target', () => {
        const versionsCollection = 'testing__versions';
        const versionsType = joinType(CONTENT_TYPE_ROOT, versionsCollection);
        const versionDoc = simpleSchema.build({
            _hid: toHid(versionsType, '5e46457051e6aab371ec6667'),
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


    describe('built-filter guard', () => {
        // The bug shape: a hand-written object cast into the Filter position.
        // It carries no `values`, so the adapter used to walk an EMPTY filter —
        // findDocuments silently returned everything, countDocuments crashed.
        const fakeFilter = { _hid: "", fields: { name: { $eq: "Hans" } } } as unknown as Filter;

        it('findDocuments refuses a hand-written filter object', async () => {
            await expect(
                MongoAdapter.getInstance().findDocuments(collectionName, simpleSchema, { filter: fakeFilter }),
            ).rejects.toThrow(/without built values/);
        });

        it('countDocuments refuses a hand-written filter object', async () => {
            await expect(
                MongoAdapter.getInstance().countDocuments(collectionName, simpleSchema, fakeFilter),
            ).rejects.toThrow(/without built values/);
        });

        it('deleteDocumentHard refuses a hand-written filter object', async () => {
            await expect(
                MongoAdapter.getInstance().deleteDocumentHard(collectionName, fakeFilter),
            ).rejects.toThrow(/without built values/);
        });

        it('a schema-built filter narrows find/count, and soft-deleted records stay out', async () => {
            await MongoAdapter.getInstance().createDocument(collectionName, newData);
            await MongoAdapter.getInstance().createDocument(collectionName, newData2);

            const filter = new FilterSchema(simpleSchema).build({ fields: { name: { $eq: "Hans" } } });
            const found = await MongoAdapter.getInstance().findDocuments(collectionName, simpleSchema, { filter });
            expect(found).toHaveLength(1);
            expect(found[0].name).toBe("Hans");
            expect(await MongoAdapter.getInstance().countDocuments(collectionName, simpleSchema, filter)).toBe(1);

            // Soft-delete the match — the same filter must stop finding it.
            await MongoAdapter.getInstance().deleteDocumentById(collectionName, newData._hid.toString());
            expect(await MongoAdapter.getInstance().findDocuments(collectionName, simpleSchema, { filter })).toHaveLength(0);
            expect(await MongoAdapter.getInstance().countDocuments(collectionName, simpleSchema, filter)).toBe(0);
        });

        it('a built filter with empty fields is a legal match-all on find/count — but never on a hard delete', async () => {
            await MongoAdapter.getInstance().createDocument(collectionName, newData);
            await MongoAdapter.getInstance().createDocument(collectionName, newData2);

            const empty = new FilterSchema(simpleSchema).build({ fields: {} });
            expect(await MongoAdapter.getInstance().findDocuments(collectionName, simpleSchema, { filter: empty })).toHaveLength(2);
            // countDocuments used to crash on this ("Cannot convert undefined
            // or null to object"); an explicit empty filter counts everything.
            expect(await MongoAdapter.getInstance().countDocuments(collectionName, simpleSchema, empty)).toBe(2);
            // A hard delete over an empty filter would wipe the collection.
            await expect(
                MongoAdapter.getInstance().deleteDocumentHard(collectionName, empty),
            ).rejects.toThrow(/empty filter/);
        });

        it('a _hid condition inside $or or $and narrows find/count like a top-level one', async () => {
            await MongoAdapter.getInstance().createDocument(collectionName, newData);
            await MongoAdapter.getInstance().createDocument(collectionName, newData2);
            const hid = newData._hid.toString();

            // An own grant on users is a `_hid` condition; several roles join theirs with `$or`,
            // and a list joins the read scope with the client's filter under `$and`.
            const conditions = (fields: Record<string, unknown>) => new FilterSchema(simpleSchema).build({ fields: fields as IFilter["fields"] });
            const either = conditions({ $or: [{ _hid: { $eq: hid } }, { name: { $eq: "Nobody" } }] });
            const found = await MongoAdapter.getInstance().findDocuments(collectionName, simpleSchema, { filter: either });
            expect(found.map((document) => document.name)).toEqual(["Hans"]);
            expect(await MongoAdapter.getInstance().countDocuments(collectionName, simpleSchema, either)).toBe(1);

            const both = conditions({ $and: [{ _hid: { $in: [hid] } }, { _hid: { $eq: hid } }] });
            expect((await MongoAdapter.getInstance().findDocuments(collectionName, simpleSchema, { filter: both })).map((document) => document.name)).toEqual(["Hans"]);
            expect(await MongoAdapter.getInstance().countDocuments(collectionName, simpleSchema, both)).toBe(1);
        });

        // The value walk only visits leaves, so `{ $in: [] }` left nothing behind and the
        // condition fell away: an empty set matched EVERY record (a duplicate check without
        // hits, a reference picker over an empty list, a user without tenants). Mongo, mingo
        // and the in-memory lists read an empty `$in` as "matches nothing".
        it('an empty $in matches nothing, on _hid and on any other field, also inside $or / $and', async () => {
            const adapter = MongoAdapter.getInstance();
            await adapter.createDocument(collectionName, newData);
            await adapter.createDocument(collectionName, newData2);
            const conditions = (fields: Record<string, unknown>) => new FilterSchema(simpleSchema).build({ fields: fields as IFilter["fields"] });
            const names = async (fields: Record<string, unknown>) =>
                (await adapter.findDocuments(collectionName, simpleSchema, { filter: conditions(fields), sort: { name: 1 } })).map((document) => document.name);

            const nothing: Array<Record<string, unknown>> = [
                { _hid: { $in: [] } },
                { name: { $in: [] } },
                { name: { $in: [] }, age: { $gte: 0 } },
                { $and: [{ name: { $in: [] } }, { age: { $gte: 0 } }] },
                { $or: [{ _hid: { $in: [] } }] },
            ];
            for (const fields of nothing) {
                expect(await names(fields)).toEqual([]);
                expect(await adapter.countDocuments(collectionName, simpleSchema, conditions(fields))).toBe(0);
                expect(await adapter.findDocumentIds(collectionName, simpleSchema, { filter: conditions(fields) })).toEqual([]);
            }

            // A branch that matches nothing leaves the others; "not in the empty set" holds for all.
            expect(await names({ $or: [{ _hid: { $in: [] } }, { name: { $eq: "Tobias" } }] })).toEqual(["Tobias"]);
            expect(await names({ name: { $not: { $in: [] } } })).toEqual(["Hans", "Tobias"]);

            // A hard delete over an empty set removes nothing (it used to refuse as "empty filter").
            await adapter.deleteDocumentHard(collectionName, conditions({ name: { $in: [] } }));
            expect(await adapter.countDocuments(collectionName, simpleSchema)).toBe(2);
        });

        it('deleteDocumentHard with a built filter removes exactly the matches', async () => {
            await MongoAdapter.getInstance().createDocument(collectionName, newData);
            await MongoAdapter.getInstance().createDocument(collectionName, newData2);

            const filter = new FilterSchema(simpleSchema).build({ fields: { name: { $eq: "Hans" } } });
            await MongoAdapter.getInstance().deleteDocumentHard(collectionName, filter);

            const remaining = await MongoAdapter.getInstance().findDocuments(collectionName, simpleSchema);
            expect(remaining).toHaveLength(1);
            expect(remaining[0].name).toBe("Tobias");
        });
    });

    describe('Mongo Adapter field indexes (IField.index / IField.unique)', () => {
        const collectionName = 'testing__indexed';
        const indexedSchema = new Schema("BaseCollection").load({
            key: { type: "field", name: "key", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "number", label: "Key", index: true },
            code: { type: "field", name: "code", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Code", optional: true, unique: true },
            title: { type: "field", name: "title", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Title" },
            // The forward field a backwards lookup matches on (`<referencing>.<fieldKey> == $$id`).
            owner: { type: "field", name: "owner", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "reference", label: "Owner", optional: true, index: true, reference: { type: "Content__testing__simple" } },
        });
    
        interface IIndexInfo { key: Record<string, unknown>; unique?: boolean; partialFilterExpression?: Record<string, unknown> }
    
        async function indexesOf(): Promise<IIndexInfo[]> {
            const adapter = MongoAdapter.getInstance() as unknown as { _models: Map<string, mongoose.Model<mongoose.Document>> };
            const model = adapter._models.get(collectionName);
            if (!model) { throw new Error("model not registered"); }
            await MongoAdapter.getInstance().awaitIndexBuild(collectionName);
            return (await model.collection.indexes()) as unknown as IIndexInfo[];
        }
    
        beforeAll(async () => {
            await MongoAdapter.getInstance().createSchema(collectionName, indexedSchema);
        });
    
        it('creates a plain index for `index: true` and a partial unique index for `unique: true`', async () => {
            const indexes = await indexesOf();
            const keyIndex = indexes.find((i) => i.key.key === 1);
            expect(keyIndex).toBeDefined();
            expect(keyIndex?.unique).toBeUndefined();
            const codeIndex = indexes.find((i) => i.key.code === 1);
            expect(codeIndex?.unique).toBe(true);
            expect(codeIndex?.partialFilterExpression).toEqual({ code: { $type: "string" } });
        });
    
        it('creates a plain index for `index: true` on a reference field (the key a backwards lookup matches on)', async () => {
            const ownerIndex = (await indexesOf()).find((i) => i.key.owner === 1);
            expect(ownerIndex).toBeDefined();
            expect(ownerIndex?.unique).toBeUndefined();
        });

        it('lets documents WITHOUT the optional unique field coexist, but rejects a duplicate value', async () => {
            const adapter = MongoAdapter.getInstance();
            await adapter.createDocument(collectionName, indexedSchema.build({ key: 1, title: "no code A" }));
            await adapter.createDocument(collectionName, indexedSchema.build({ key: 2, title: "no code B" }));
            await adapter.createDocument(collectionName, indexedSchema.build({ key: 3, title: "coded", code: "ALU" }));
            await expect(
                adapter.createDocument(collectionName, indexedSchema.build({ key: 4, title: "dup", code: "ALU" })),
            ).rejects.toBeInstanceOf(Error);
        });

        it('rebuilds a stored index whose options changed (plain unique → partial unique) instead of failing', async () => {
            // Mongo refuses a same-named index with different options; the old
            // field-level `unique` left plain unique indexes behind on live dbs.
            const staleCollection = 'testing__reindexed';
            await mongoose.connection.collection(staleCollection).createIndex({ code: 1 }, { unique: true });
            await MongoAdapter.getInstance().createSchema(staleCollection, indexedSchema);
            await MongoAdapter.getInstance().awaitIndexBuild(staleCollection);
            const indexes = (await mongoose.connection.collection(staleCollection).indexes()) as unknown as IIndexInfo[];
            const codeIndexes = indexes.filter((i) => i.key.code === 1);
            expect(codeIndexes).toHaveLength(1);
            expect(codeIndexes[0].unique).toBe(true);
            expect(codeIndexes[0].partialFilterExpression).toEqual({ code: { $type: "string" } });
        });
    });
    describe('herp-owned storage indexes', () => {
        const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
        const listedSchema = (codeIndex: Record<string, unknown> = { unique: true }) => new Schema("BaseCollection").load({
            code: { type: "field", name: "code", bundle: BUNDLE, fieldType: "string", label: "Code", optional: true, ...codeIndex },
            title: { type: "field", name: "title", bundle: BUNDLE, fieldType: "string", label: "Title", optional: true },
            tenant: { type: "field", name: "tenant", bundle: BUNDLE, fieldType: "string", label: "Tenant", optional: true },
            updatedAt: { type: "field", name: "updatedAt", bundle: BUNDLE, fieldType: "date", label: "Updated", optional: true },
            deleted: { type: "field", name: "deleted", bundle: BUNDLE, fieldType: "boolean", label: "Deleted", optional: true },
        });

        interface IStored { name: string; key: Record<string, unknown>; unique?: boolean }
        const indexesOf = async (collection: string): Promise<IStored[]> => {
            await MongoAdapter.getInstance().awaitIndexBuild(collection);
            return (await mongoose.connection.collection(collection).indexes()) as unknown as IStored[];
        };
        const names = async (collection: string) => (await indexesOf(collection)).map((index) => index.name).sort();

        it('names its indexes and builds the default list index next to the field and text indexes', async () => {
            await MongoAdapter.getInstance().createSchema('testing__owned', listedSchema());

            const indexes = await indexesOf('testing__owned');

            expect(indexes.map((index) => index.name).sort()).toEqual(['$**_text', '_id_', 'herp_code', 'herp_list_default']);
            expect(indexes.find((index) => index.name === 'herp_list_default')?.key).toEqual({ tenant: 1, updatedAt: -1, _id: -1, deleted: 1 });
        });

        it('drops its own indexes nobody asks for any more, never an operator\'s', async () => {
            const collection = mongoose.connection.collection('testing__orphans');
            await collection.createIndex({ title: 1 }, { name: 'herp_title' });
            await collection.createIndex({ title: -1 }, { name: 'operator_titles' });

            await MongoAdapter.getInstance().createSchema('testing__orphans', listedSchema(), "main", { textIndex: false });

            expect(await names('testing__orphans')).toEqual(['_id_', 'herp_code', 'herp_list_default', 'operator_titles']);
        });

        it('drops the full-text index once the entity no longer needs it', async () => {
            await MongoAdapter.getInstance().createSchema('testing__text', listedSchema());
            expect(await names('testing__text')).toContain('$**_text');

            await MongoAdapter.getInstance().updateSchema('testing__text', listedSchema(), { textIndex: false });

            expect(await names('testing__text')).not.toContain('$**_text');
        });

        it('keeps the previous index and reports when a rebuild fails on stored duplicates', async () => {
            const collection = mongoose.connection.collection('testing__duplicates');
            await collection.insertMany([{ code: 'ALU' }, { code: 'ALU' }]);
            await collection.createIndex({ code: 1 }, { name: 'code_1' }); // legacy plain index of `index: true`
            const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log')
                .mockImplementation((entry) => ({ id: 'test', category: 'data', ...entry }) as ReturnType<SystemLogMessageService['log']>);

            await MongoAdapter.getInstance().createSchema('testing__duplicates', listedSchema({ unique: true }), "main", { textIndex: false });

            const indexes = await indexesOf('testing__duplicates');
            expect(indexes.find((index) => index.key.code === 1)).toEqual(expect.objectContaining({ name: 'code_1' }));
            expect(log).toHaveBeenCalledWith(expect.objectContaining({ variant: 'error', message: expect.stringContaining('herp_code') }));
            log.mockRestore();
        });

        it('changes nothing when it reconciles the same indexes again, as after a restart', async () => {
            const collection = mongoose.connection.collection('testing__restart') as unknown as mongoose.mongo.Collection;
            await collection.insertOne({ code: 'ALU' });
            const wanted: Array<IWantedIndex> = [
                { name: 'herp_code', key: { code: 1 }, unique: true, partialFilterExpression: { code: { $type: 'string' } } },
                { name: LIST_INDEX_NAME, key: { tenant: 1, updatedAt: -1, _id: -1, deleted: 1 } },
                { name: TEXT_INDEX_NAME, key: { '$**': 'text' } },
            ];

            expect((await reconcileIndexes(collection, 'testing__restart', wanted)).map((step) => step.action)).toEqual(['created', 'created', 'created']);
            expect(await reconcileIndexes(collection, 'testing__restart', wanted)).toEqual([]);
        });

        it('rebuilds a text index whose fields changed', async () => {
            const collection = mongoose.connection.collection('testing__textfields') as unknown as mongoose.mongo.Collection;
            await collection.createIndex({ title: 'text' }, { name: TEXT_INDEX_NAME });

            const steps = await reconcileIndexes(collection, 'testing__textfields', [{ name: TEXT_INDEX_NAME, key: { '$**': 'text' } }]);

            expect(steps).toEqual([{ action: 'rebuilt', index: TEXT_INDEX_NAME }]);
        });

        it('writes one console line per action for all collections', () => {
            const lines: Array<string> = [];
            const changes = new IndexChangeLog((line) => lines.push(line));

            changes.add('a', [{ action: 'rebuilt', index: TEXT_INDEX_NAME }, { action: 'created', index: 'herp_code' }]);
            changes.add('b', [{ action: 'rebuilt', index: TEXT_INDEX_NAME }, { action: 'failed', index: 'herp_x', message: 'duplicates' }]);
            changes.add('c', []);
            changes.flush();

            expect(lines).toEqual(['MongoAdapter: indexes created on: a', 'MongoAdapter: indexes rebuilt on: a, b']);
        });

        it('finds nothing for a $text filter on a collection without a full-text index instead of failing', async () => {
            const schema = listedSchema();
            await MongoAdapter.getInstance().createSchema('testing__notext', schema, "main", { textIndex: false });
            await MongoAdapter.getInstance().awaitIndexBuild('testing__notext');
            await MongoAdapter.getInstance().createDocument('testing__notext', schema.build({ title: 'Aluminium' }));
            const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log')
                .mockImplementation((entry) => ({ id: 'test', category: 'data', ...entry }) as ReturnType<SystemLogMessageService['log']>);
            const filter = new FilterSchema(schema).build({ fields: { $text: { $search: 'Aluminium' } } as IFilter["fields"] });

            expect(await MongoAdapter.getInstance().findDocuments('testing__notext', schema, { filter })).toEqual([]);
            expect(await MongoAdapter.getInstance().countDocuments('testing__notext', schema, filter)).toBe(0);
            expect(log).toHaveBeenCalledWith(expect.objectContaining({ variant: 'warning' }));
            log.mockRestore();
        });
    });

    // A block stores only its chosen alternative, and an optional document may be left out. Mongoose
    // checks `required` on nested paths even when their parent is missing, so a required list inside
    // the other alternative (or inside the missing document) failed the save. herp's own validation
    // decides those; the storage schema only keeps `required` where the parent is always there.
    describe('required fields below a block or an optional document', () => {
        const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
        const nestedCollection = 'testing__nestedRequired';
        const requiredList = (name: string) => ({
            type: "field", name, bundle: BUNDLE, fieldType: "multiple", label: name, optional: false,
            items: { type: "field", name: `${name}Item`, bundle: BUNDLE, fieldType: "string", label: "Item" },
        }) as const;
        const nestedSchema = new Schema("BaseCollection").load({
            title: { type: "field", name: "title", bundle: BUNDLE, fieldType: "string", label: "Title" },
            kind: {
                type: "field", name: "kind", bundle: BUNDLE, fieldType: "block", label: "Kind", optional: false,
                fields: {
                    data: { type: "field", name: "data", bundle: BUNDLE, fieldType: "document", label: "Data", optional: false, fields: { operations: requiredList("operations") } },
                    action: { type: "field", name: "action", bundle: BUNDLE, fieldType: "document", label: "Action", optional: false, fields: { steps: requiredList("steps") } },
                },
            },
            extra: { type: "field", name: "extra", bundle: BUNDLE, fieldType: "document", label: "Extra", optional: true, fields: { tags: requiredList("tags") } },
        });

        beforeAll(async () => {
            await MongoAdapter.getInstance().createSchema(nestedCollection, nestedSchema);
        });

        it('stores the chosen alternative without the required list of the other one, and without the optional document', async () => {
            const record = nestedSchema.build({ title: "Action only", kind: { action: { steps: ["a"] } } });
            await expect(MongoAdapter.getInstance().createDocument(nestedCollection, record)).resolves.toBeDefined();
            const other = nestedSchema.build({ title: "Data only", kind: { data: { operations: ["list"] } } });
            await expect(MongoAdapter.getInstance().createDocument(nestedCollection, other)).resolves.toBeDefined();
        });
    });

    // A referenceMultiple is stored as `{ _objectId, _document, _type, _model }` (list items with an
    // own `_id` besides). A condition with a hid on it used to become that whole subdocument, in
    // another key order, and matched nothing; an index went on the subdocument, a list of
    // references never got one, and a record leaving an optional one out failed to save.
    describe('referenceMultiple conditions, indexes and backwards lookups', () => {
        const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
        const linksCollection = 'testing__links';
        const targetsCollection = 'testing__linkTargets';
        const anyRecord = { type: "field", name: "link", bundle: BUNDLE, fieldType: "referenceMultiple", label: "Link", optional: true } as const;
        const linksSchema = new Schema("BaseCollection").load({
            title: { type: "field", name: "title", bundle: BUNDLE, fieldType: "string", label: "Title" },
            link: { ...anyRecord, index: true },
            links: { type: "field", name: "links", bundle: BUNDLE, fieldType: "multiple", label: "Links", optional: true, index: true, items: anyRecord },
            refs: {
                type: "field", name: "refs", bundle: BUNDLE, fieldType: "multiple", label: "Refs", optional: true, index: true,
                items: { type: "field", name: "ref", bundle: BUNDLE, fieldType: "reference", label: "Ref", reference: { type: `Content__${targetsCollection}` } },
            },
            tags: {
                type: "field", name: "tags", bundle: BUNDLE, fieldType: "multiple", label: "Tags", optional: true, index: true,
                items: { type: "field", name: "tag", bundle: BUNDLE, fieldType: "string", label: "Tag" },
            },
        });
        const backwards = (name: string, fieldKey: string, multiple: boolean) => ({
            type: "field", name, bundle: BUNDLE, fieldType: "referenceBackwards", label: name,
            reference: { type: `Content__${linksCollection}`, field: "Field__referenceMultiple.5e46457051e6aab371ec0001", fieldKey, multiple },
        }) as const;
        const targetsSchema = new Schema("BaseCollection").load({
            name: { type: "field", name: "name", bundle: BUNDLE, fieldType: "string", label: "Name" },
            linkedBy: { type: "field", name: "linkedBy", bundle: BUNDLE, fieldType: "multiple", label: "Linked by", optional: true, items: backwards("linkedByItem", "links", true) },
            mainLinkOf: { ...backwards("mainLinkOf", "link", false), optional: true },
        });

        const T1 = `Content__${targetsCollection}.5e46457051e6aab371ec1001`;
        const T2 = `Content__${targetsCollection}.5e46457051e6aab371ec1002`;
        const other = `Content__${collectionName}.5e46457051e6aab371ec6667`;

        beforeAll(async () => {
            await MongoAdapter.getInstance().createSchema(linksCollection, linksSchema);
            await MongoAdapter.getInstance().createSchema(targetsCollection, targetsSchema);
        });

        beforeEach(async () => {
            const adapter = MongoAdapter.getInstance();
            await adapter.createDocument(targetsCollection, targetsSchema.build({ _hid: T1, name: "T1" }));
            await adapter.createDocument(targetsCollection, targetsSchema.build({ _hid: T2, name: "T2" }));
            await adapter.createDocument(linksCollection, linksSchema.build({ title: "A", link: T1, links: [T1, other], refs: [T1] }));
            await adapter.createDocument(linksCollection, linksSchema.build({ title: "B", links: [T2], refs: [T2] }));
            await adapter.createDocument(linksCollection, linksSchema.build({ title: "C" }));
        });

        const conditions = (fields: Record<string, unknown>) => new FilterSchema(linksSchema).build({ fields: fields as IFilter["fields"] });
        const titles = async (fields: Record<string, unknown>) =>
            (await MongoAdapter.getInstance().findDocuments(linksCollection, linksSchema, { filter: conditions(fields), sort: { title: 1 } })).map((document) => document.title);

        it('matches $eq / $ne / $in / $not on a referenceMultiple and on a list of them, also inside $or', async () => {
            expect(await titles({ links: { $eq: T1 } })).toEqual(["A"]);
            expect(await titles({ links: { $eq: other } })).toEqual(["A"]);
            expect(await titles({ links: { $in: [T1, T2] } })).toEqual(["A", "B"]);
            expect(await titles({ links: { $ne: T1 } })).toEqual(["B", "C"]);
            expect(await titles({ links: { $not: { $in: [T2] } } })).toEqual(["A", "C"]);
            expect(await titles({ links: { $exists: true } })).toEqual(["A", "B"]);
            expect(await titles({ link: { $eq: T1 } })).toEqual(["A"]);
            expect(await titles({ link: { $ne: T1 } })).toEqual(["B", "C"]);
            expect(await titles({ $or: [{ links: { $eq: T2 } }, { link: { $eq: T1 } }] })).toEqual(["A", "B"]);
            expect(await titles({ links: { $in: [] } })).toEqual([]);
            // A list of plain references keeps matching element-wise.
            expect(await titles({ refs: { $eq: T2 } })).toEqual(["B"]);

            const adapter = MongoAdapter.getInstance();
            expect(await adapter.countDocuments(linksCollection, linksSchema, conditions({ links: { $in: [T1, T2] } }))).toBe(2);
            expect(await adapter.findDocumentIds(linksCollection, linksSchema, { filter: conditions({ links: { $eq: T2 } }) })).toHaveLength(1);
        });

        it('still stores and reads a referenceMultiple as its subdocument', async () => {
            const [stored] = await mongoose.connection.collection(linksCollection).find({ title: "A" }).toArray();
            expect(stored.link).toMatchObject({ _type: `Content__${targetsCollection}`, _model: targetsCollection });
            expect(String(stored.link._objectId)).toBe("5e46457051e6aab371ec1001");
            expect(stored.links.map((entry: { _type: string }) => entry._type)).toEqual([`Content__${targetsCollection}`, `Content__${collectionName}`]);
        });

        it('indexes the referenced id of a referenceMultiple and of a list of references, no other list', async () => {
            await MongoAdapter.getInstance().awaitIndexBuild(linksCollection);
            const indexes = (await mongoose.connection.collection(linksCollection).indexes()) as unknown as Array<{ name: string; key: Record<string, unknown> }>;
            const byName = new Map(indexes.map((index) => [index.name, index.key]));

            expect(byName.get('herp_link._objectId')).toEqual({ "link._objectId": 1 });
            expect(byName.get('herp_links._objectId')).toEqual({ "links._objectId": 1 });
            expect(byName.get('herp_refs')).toEqual({ refs: 1 });
            expect([...byName.keys()].some((name) => name.startsWith('herp_tags'))).toBe(false);
            expect(byName.has('herp_link')).toBe(false);
        });

        it('makes a unique referenceMultiple partial on its referenced id', async () => {
            const uniqueCollection = 'testing__uniqueLink';
            const schema = new Schema("BaseCollection").load({ owner: { ...anyRecord, name: "owner", unique: true } });
            await MongoAdapter.getInstance().createSchema(uniqueCollection, schema, "main", { textIndex: false });
            await MongoAdapter.getInstance().awaitIndexBuild(uniqueCollection);
            const indexes = (await mongoose.connection.collection(uniqueCollection).indexes()) as unknown as Array<{ name: string; unique?: boolean; partialFilterExpression?: Record<string, unknown> }>;

            expect(indexes.find((index) => index.name === 'herp_owner._objectId')).toMatchObject({
                unique: true,
                partialFilterExpression: { "owner._objectId": { $type: "objectId" } },
            });
        });

        it('looks up the records whose referenceMultiple or list of them names the target', async () => {
            const targets = await MongoAdapter.getInstance().findDocuments(targetsCollection, targetsSchema, { sort: { name: 1 } });
            const linkedBy = (name: string, key: "linkedBy" | "mainLinkOf") =>
                ((targets.find((target) => target.name === name)?.[key] ?? []) as Array<{ title: string }>).map((entry) => entry.title);

            expect(linkedBy("T1", "linkedBy")).toEqual(["A"]);
            expect(linkedBy("T2", "linkedBy")).toEqual(["B"]);
            expect(linkedBy("T1", "mainLinkOf")).toEqual(["A"]);
            expect(linkedBy("T2", "mainLinkOf")).toEqual([]);
        });

        it('leaves a soft-deleted record out of the backwards lists, on a list read and a single read alike', async () => {
            const adapter = MongoAdapter.getInstance();
            const gone = await adapter.createDocument(linksCollection, linksSchema.build({ title: "D", link: T1, links: [T1] }));
            await adapter.deleteDocumentById(linksCollection, gone._hid as string);
            const titlesOf = (entries: unknown) => ((entries ?? []) as Array<{ title: string }>).map((entry) => entry.title);

            const targets = await adapter.findDocuments(targetsCollection, targetsSchema, { sort: { name: 1 } });
            const listed = targets.find((target) => target.name === "T1");
            expect(titlesOf(listed?.linkedBy)).toEqual(["A"]);
            expect(titlesOf(listed?.mainLinkOf)).toEqual(["A"]);

            const single = await adapter.findDocumentById(targetsCollection, T1, undefined, undefined, "main", targetsSchema);
            expect(titlesOf(single.linkedBy)).toEqual(["A"]);
            expect(titlesOf(single.mainLinkOf)).toEqual(["A"]);
        });
    });

    describe('the parts of a dateRange: indexes and the window query', () => {
        const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
        const eventsCollection = 'testing__events';
        const rangeSchema = (index: boolean) => new Schema("BaseCollection").load({
            title: { type: "field", name: "title", bundle: BUNDLE, fieldType: "string", label: "Title" },
            range: {
                _hid: "Field__dateRange.6b06c55c86fc6e5d1745b3b0",
                type: "field", name: "range", bundle: BUNDLE, fieldType: "dateRange", label: "Range", optional: true, index,
            },
        });
        const eventsSchema = rangeSchema(true);

        interface IStored { name: string; key: Record<string, unknown> }
        /** An event as Mongo stores it. */
        interface IStoredEvent { _id: mongoose.Types.ObjectId; _hid: string; title: string; range: { start: Date; seriesEnd?: Date } }
        const indexesOf = async (collection: string): Promise<IStored[]> => {
            await MongoAdapter.getInstance().awaitIndexBuild(collection);
            return (await mongoose.connection.collection(collection).indexes()) as unknown as IStored[];
        };

        /** The Mongo query a built filter becomes, the same one findDocuments sends. */
        const toQuery = (filter: Filter): Record<string, unknown> =>
            (MongoAdapter.getInstance() as unknown as { _toFilterQuery: (filter: Filter, method: string) => Record<string, unknown> })._toFilterQuery(filter, "spec");
        const filterOf = (fields: Record<string, unknown>) => new FilterSchema(eventsSchema).build({ fields } as unknown as IFilter);

        beforeAll(async () => {
            await MongoAdapter.getInstance().createSchema(eventsCollection, eventsSchema);
            await MongoAdapter.getInstance().createSchema('testing__eventsunindexed', rangeSchema(false));
        });

        beforeEach(async () => {
            const adapter = MongoAdapter.getInstance();
            const event = (title: string, startLocal: string, endLocal: string) => adapter.createDocument(eventsCollection, eventsSchema.build({
                title, range: { startLocal, endLocal, timeZone: "Europe/Berlin" },
            }));
            await event("before", "2026-10-01T10:00", "2026-11-01T00:00");
            await event("inside", "2026-10-30T10:00", "2026-11-02T10:00");
            await event("after", "2026-12-01T00:00", "2026-12-02T10:00");
            await adapter.createDocument(eventsCollection, eventsSchema.build({ title: "allDay", range: { startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true } }));
            await adapter.createDocument(eventsCollection, eventsSchema.build({ title: "none" }));
        });

        it('indexes start and seriesEnd for `index: true`, and no part without it', async () => {
            const names = (await indexesOf(eventsCollection)).map((index) => index.name);
            expect(names).toEqual(expect.arrayContaining(['herp_range.start', 'herp_range.seriesEnd']));
            expect((await indexesOf(eventsCollection)).find((index) => index.name === 'herp_range.start')?.key).toEqual({ "range.start": 1 });
            expect(names.filter((name) => name.startsWith('herp_range.'))).toHaveLength(2);

            const unindexed = (await indexesOf('testing__eventsunindexed')).map((index) => index.name);
            expect(unindexed.filter((name) => name.startsWith('herp_range'))).toEqual([]);
        });

        it('sends a range condition on start to Mongo as dates and reads it through the start index', async () => {
            const filter = filterOf({ "range.start": { $gte: "2026-10-15T00:00:00.000Z", $lt: "2026-11-15T00:00:00.000Z" } });
            const query = toQuery(filter);
            expect(query).toEqual({ "range.start": { $gte: new Date("2026-10-15T00:00:00.000Z"), $lt: new Date("2026-11-15T00:00:00.000Z") } });

            const found = await MongoAdapter.getInstance().findDocuments(eventsCollection, eventsSchema, { filter, sort: { "range.start": 1 } });
            expect(found.map((record) => record.title)).toEqual(["inside"]);

            const planOf = async (collection: string) => {
                const explain = await mongoose.connection.collection(collection)
                    .find({ deleted: { $ne: true }, ...query }).sort({ "range.start": 1, _id: 1 }).explain() as unknown as { queryPlanner: { winningPlan: unknown } };
                return JSON.stringify(explain.queryPlanner.winningPlan);
            };
            const plan = await planOf(eventsCollection);
            expect(plan).toContain('"stage":"IXSCAN"');
            expect(plan).toContain('"indexName":"herp_range.start"');
            // Without the index Mongo reads the whole collection
            await MongoAdapter.getInstance().createDocument('testing__eventsunindexed', rangeSchema(false).build({
                title: "inside", range: { startLocal: "2026-10-30T10:00", endLocal: "2026-11-02T10:00", timeZone: "Europe/Berlin" },
            }));
            expect(await planOf('testing__eventsunindexed')).not.toContain('"stage":"IXSCAN"');
        });

        it('finds the records that overlap a window: start before its end, seriesEnd after its start or missing', async () => {
            // November 2026 in Berlin. "before" ends exactly at the window start, "after" starts at its end.
            const windowStart = "2026-10-31T23:00:00.000Z";
            const windowEnd = "2026-11-30T23:00:00.000Z";
            // An open series: a start and no seriesEnd. The build always derives seriesEnd, so it is stored raw.
            const openHex = "6b060c48adc6b3d91c436520";
            await MongoAdapter.getInstance().getNativeDb().collection<IStoredEvent>(eventsCollection).insertOne({
                _id: new mongoose.Types.ObjectId(openHex),
                _hid: `Content__${eventsCollection}.${openHex}`,
                title: "open",
                range: { start: new Date("2026-01-01T00:00:00.000Z") },
            });
            const filter = filterOf({ $and: [{
                "range.start": { $lt: windowEnd },
                $or: [
                    { "range.seriesEnd": { $gt: windowStart } },
                    { "range.seriesEnd": { $exists: false } },
                ],
            }] });

            const found = await MongoAdapter.getInstance().findDocuments(eventsCollection, eventsSchema, { filter, sort: { "range.start": 1 } });

            expect(found.map((record) => record.title)).toEqual(["open", "inside", "allDay"]);
        });
    });
});
