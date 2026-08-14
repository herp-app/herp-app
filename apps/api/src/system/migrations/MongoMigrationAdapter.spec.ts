import { jest } from '@jest/globals';
import Mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { mongo } from 'mongoose';
type Db = mongo.Db;
type Document = mongo.Document;

jest.unstable_mockModule('../utils/helper.js', () => ({
    consoleLog: jest.fn(),
    consoleError: jest.fn(),
    consoleWarn: jest.fn(),
}));

const { default: MongoMigrationAdapter } = await import('./MongoMigrationAdapter.js');


// ── Helpers ────────────────────────────────────────────────────────

async function insertDocs(db: Db, collectionName: string, docs: Document[]): Promise<void> {
    await db.collection(collectionName).insertMany(docs);
}

async function getDocs(db: Db, collectionName: string): Promise<Document[]> {
    return db.collection(collectionName).find({}).toArray();
}

async function collectionExists(db: Db, collectionName: string): Promise<boolean> {
    const cols = await db.listCollections({ name: collectionName }).toArray();
    return cols.length > 0;
}


// ── Tests ──────────────────────────────────────────────────────────

describe('MongoMigrationAdapter', () => {
    let mongoServer: MongoMemoryServer;
    let adapter: InstanceType<typeof MongoMigrationAdapter>;
    let db: Db;

    beforeAll(async () => {
        mongoServer = await MongoMemoryServer.create();
        await Mongoose.connect(mongoServer.getUri());
        db = Mongoose.connection.db;
        adapter = new MongoMigrationAdapter();
    });

    afterEach(async () => {
        // Drop all collections after each test
        const collections = await db.listCollections().toArray();
        for (const col of collections) {
            await db.dropCollection(col.name);
        }
    });

    afterAll(async () => {
        await Mongoose.disconnect();
        await mongoServer.stop();
    });


    describe('supports', () => {

        it('should support entity data operations', () => {
            expect(adapter.supports('removeEntity')).toBe(true);
            expect(adapter.supports('renameEntity')).toBe(true);
        });

        it('should support field data operations', () => {
            expect(adapter.supports('ensureField')).toBe(true);
            expect(adapter.supports('addField')).toBe(true);
            expect(adapter.supports('removeField')).toBe(true);
            expect(adapter.supports('renameField')).toBe(true);
            expect(adapter.supports('changeFieldType')).toBe(true);
            expect(adapter.supports('setDefault')).toBe(true);
        });

        it('should support script', () => {
            expect(adapter.supports('script')).toBe(true);
        });

        it('should not support entity creation (handled by ContentService)', () => {
            expect(adapter.supports('ensureEntity')).toBe(false);
            expect(adapter.supports('createEntity')).toBe(false);
        });
    });


    describe('removeEntity', () => {

        it('should drop the collection', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget', price: 10 },
                { name: 'Gadget', price: 20 },
            ]);

            await adapter.removeEntity({ name: 'product', bundle: 'shop' });

            expect(await collectionExists(db, 'shop__product')).toBe(false);
        });

        it('should not throw if collection does not exist', async () => {
            await expect(
                adapter.removeEntity({ name: 'nonexistent', bundle: 'shop' }),
            ).resolves.toBeUndefined();
        });
    });


    describe('renameEntity', () => {

        it('should rename the collection and preserve data', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget', price: 10 },
            ]);

            await adapter.renameEntity({ from: 'product', to: 'article', bundle: 'shop' });

            expect(await collectionExists(db, 'shop__product')).toBe(false);
            expect(await collectionExists(db, 'shop__article')).toBe(true);

            const docs = await getDocs(db, 'shop__article');
            expect(docs).toHaveLength(1);
            expect(docs[0].name).toBe('Widget');
        });

        it('should use params.name as fallback for from', async () => {
            await insertDocs(db, 'shop__item', [{ name: 'A' }]);

            await adapter.renameEntity({ name: 'item', to: 'product', bundle: 'shop' });

            expect(await collectionExists(db, 'shop__product')).toBe(true);
        });

        // A collection only exists once a document was inserted — an entity that never held data
        // has nothing to rename, and an app shipping that rename must not fail its update on it.
        it('skips when the source collection does not exist', async () => {
            await expect(
                adapter.renameEntity({ from: 'nonexistent', to: 'target', bundle: 'shop' }),
            ).resolves.toBeUndefined();

            expect(await collectionExists(db, 'shop__target')).toBe(false);
        });
    });


    describe('ensureField / addField', () => {

        it('should set default value on documents where field is missing', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget' },
                { name: 'Gadget' },
            ]);

            await adapter.ensureField({
                entity: 'product', name: 'active', bundle: 'shop', default: true,
            });

            const docs = await getDocs(db, 'shop__product');
            expect(docs.every(d => d.active === true)).toBe(true);
        });

        it('should not overwrite existing values', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget', status: 'draft' },
                { name: 'Gadget' },
            ]);

            await adapter.addField({
                entity: 'product', name: 'status', bundle: 'shop', default: 'new',
            });

            const docs = await getDocs(db, 'shop__product');
            const widget = docs.find(d => d.name === 'Widget');
            const gadget = docs.find(d => d.name === 'Gadget');

            expect(widget.status).toBe('draft');   // unchanged
            expect(gadget.status).toBe('new');      // set default
        });

        it('should do nothing if no default is specified', async () => {
            await insertDocs(db, 'shop__product', [{ name: 'Widget' }]);

            await adapter.ensureField({
                entity: 'product', name: 'description', bundle: 'shop',
            });

            const docs = await getDocs(db, 'shop__product');
            expect(docs[0]).not.toHaveProperty('description');
        });

        it('should handle non-existent collection gracefully', async () => {
            await expect(
                adapter.addField({
                    entity: 'nonexistent', name: 'field', bundle: 'shop', default: 'x',
                }),
            ).resolves.toBeUndefined();
        });
    });


    describe('removeField', () => {

        it('should remove the field from all documents', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget', price: 10, category: 'tools' },
                { name: 'Gadget', price: 20, category: 'tech' },
            ]);

            await adapter.removeField({
                entity: 'product', name: 'category', bundle: 'shop',
            });

            const docs = await getDocs(db, 'shop__product');
            expect(docs.every(d => !('category' in d))).toBe(true);
            // Other fields remain
            expect(docs.every(d => 'name' in d && 'price' in d)).toBe(true);
        });

        it('should handle non-existent collection gracefully', async () => {
            await expect(
                adapter.removeField({
                    entity: 'nonexistent', name: 'field', bundle: 'shop',
                }),
            ).resolves.toBeUndefined();
        });
    });


    describe('renameField', () => {

        it('should rename the field in all documents', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget', price: 10 },
                { name: 'Gadget', price: 20 },
            ]);

            await adapter.renameField({
                entity: 'product', from: 'price', to: 'cost', bundle: 'shop',
            });

            const docs = await getDocs(db, 'shop__product');
            expect(docs.every(d => 'cost' in d && !('price' in d))).toBe(true);
            expect(docs.find(d => d.name === 'Widget').cost).toBe(10);
        });

        it('should handle non-existent collection gracefully', async () => {
            await expect(
                adapter.renameField({
                    entity: 'nonexistent', from: 'a', to: 'b', bundle: 'shop',
                }),
            ).resolves.toBeUndefined();
        });
    });


    describe('changeFieldType', () => {

        it('should convert numbers to strings with toString', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget', code: 123 },
                { name: 'Gadget', code: 456 },
            ]);

            await adapter.changeFieldType({
                entity: 'product', name: 'code', bundle: 'shop',
                from: 'number', to: 'string', transform: 'toString',
            });

            const docs = await getDocs(db, 'shop__product');
            expect(docs.find(d => d.name === 'Widget').code).toBe('123');
            expect(docs.find(d => d.name === 'Gadget').code).toBe('456');
        });

        it('should convert strings to numbers with toNumber', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget', price: '9.99' },
            ]);

            await adapter.changeFieldType({
                entity: 'product', name: 'price', bundle: 'shop',
                from: 'string', to: 'number', transform: 'toNumber',
            });

            const docs = await getDocs(db, 'shop__product');
            expect(docs[0].price).toBe(9.99);
        });

        it('should convert to boolean with toBoolean', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget', active: 1 },
                { name: 'Gadget', active: 0 },
            ]);

            await adapter.changeFieldType({
                entity: 'product', name: 'active', bundle: 'shop',
                to: 'boolean', transform: 'toBoolean',
            });

            const docs = await getDocs(db, 'shop__product');
            expect(docs.find(d => d.name === 'Widget').active).toBe(true);
            expect(docs.find(d => d.name === 'Gadget').active).toBe(false);
        });

        it('should skip if no transform is specified', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget', value: 42 },
            ]);

            await adapter.changeFieldType({
                entity: 'product', name: 'value', bundle: 'shop',
                from: 'number', to: 'string',
            });

            const docs = await getDocs(db, 'shop__product');
            expect(docs[0].value).toBe(42); // unchanged
        });

        it('should not touch documents where field is null', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget', code: 123 },
                { name: 'Gadget', code: null },
            ]);

            await adapter.changeFieldType({
                entity: 'product', name: 'code', bundle: 'shop',
                to: 'string', transform: 'toString',
            });

            const docs = await getDocs(db, 'shop__product');
            expect(docs.find(d => d.name === 'Widget').code).toBe('123');
            expect(docs.find(d => d.name === 'Gadget').code).toBeNull();
        });

        it('should throw for unsupported transform', async () => {
            await insertDocs(db, 'shop__product', [{ name: 'Widget', x: 1 }]);

            await expect(
                adapter.changeFieldType({
                    entity: 'product', name: 'x', bundle: 'shop',
                    to: 'string', transform: 'toFoo',
                }),
            ).rejects.toThrow(/Unsupported transform/);
        });
    });


    describe('setDefault', () => {

        it('should set default where field does not exist', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget' },
                { name: 'Gadget', status: 'active' },
            ]);

            await adapter.setDefault({
                entity: 'product', name: 'status', bundle: 'shop', default: 'draft',
            });

            const docs = await getDocs(db, 'shop__product');
            expect(docs.find(d => d.name === 'Widget').status).toBe('draft');
            expect(docs.find(d => d.name === 'Gadget').status).toBe('active'); // unchanged
        });

        it('should set default where field is null', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget', priority: null },
            ]);

            await adapter.setDefault({
                entity: 'product', name: 'priority', bundle: 'shop', default: 0,
            });

            const docs = await getDocs(db, 'shop__product');
            expect(docs[0].priority).toBe(0);
        });

        it('should handle non-existent collection gracefully', async () => {
            await expect(
                adapter.setDefault({
                    entity: 'nonexistent', name: 'field', bundle: 'shop', default: 'x',
                }),
            ).resolves.toBeUndefined();
        });
    });


    describe('script', () => {

        it('should execute a custom pipeline on the collection', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget', price: 10 },
                { name: 'Gadget', price: 20 },
            ]);

            await adapter.script({
                collection: 'shop__product',
                pipeline: [{ $set: { currency: 'EUR' } }],
            });

            const docs = await getDocs(db, 'shop__product');
            expect(docs.every(d => d.currency === 'EUR')).toBe(true);
        });

        it('should throw if collection is missing', async () => {
            await expect(
                adapter.script({ pipeline: [{ $set: { x: 1 } }] }),
            ).rejects.toThrow(/collection/);
        });

        it('should throw if pipeline is missing', async () => {
            await expect(
                adapter.script({ collection: 'shop__product' }),
            ).rejects.toThrow(/pipeline/);
        });
    });


    describe('strategy variants (data-migration decisions)', () => {

        it('renameField strategy:drop → unsets the old key instead of moving it', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget', price: 10 },
                { name: 'Gadget', price: 20 },
            ]);
            await adapter.renameField({ entity: 'product', from: 'price', to: 'cost', bundle: 'shop', strategy: 'drop' });
            const docs = await getDocs(db, 'shop__product');
            expect(docs.every(d => !('price' in d) && !('cost' in d) && 'name' in d)).toBe(true);
        });

        it('changeFieldType transform:drop → clears the field values', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'Widget', code: 123 },
                { name: 'Gadget', code: 456 },
            ]);
            await adapter.changeFieldType({ entity: 'product', name: 'code', bundle: 'shop', from: 'number', to: 'string', transform: 'drop' });
            const docs = await getDocs(db, 'shop__product');
            expect(docs.every(d => !('code' in d) && 'name' in d)).toBe(true);
        });

        it('removeField strategy:keep → leaves the values in place', async () => {
            await insertDocs(db, 'shop__product', [{ name: 'Widget', category: 'tools' }]);
            await adapter.removeField({ entity: 'product', name: 'category', bundle: 'shop', strategy: 'keep' });
            const docs = await getDocs(db, 'shop__product');
            expect(docs[0].category).toBe('tools');
        });

        it('setDefault cascade → first matching branch wins, default fills the rest, non-empty untouched', async () => {
            await insertDocs(db, 'shop__product', [
                { name: 'A', tier: 'gold' },
                { name: 'B', tier: 'silver' },
                { name: 'C', tier: 'bronze' },
                { name: 'D', tier: 'gold', discount: 99 },
            ]);
            await adapter.setDefault({
                entity: 'product', name: 'discount', bundle: 'shop',
                default: 0,
                branches: [
                    { filter: { fields: { tier: 'gold' } }, value: 20 },
                    { filter: { fields: { tier: 'silver' } }, value: 10 },
                ],
            });
            const docs = await getDocs(db, 'shop__product');
            const by = (n: string) => docs.find(d => d.name === n) as Document;
            expect(by('A').discount).toBe(20);
            expect(by('B').discount).toBe(10);
            expect(by('C').discount).toBe(0);
            expect(by('D').discount).toBe(99);
        });

        it('ensureField with a default but no entity → touches no data (standalone field)', async () => {
            await insertDocs(db, 'shop__product', [{ name: 'Widget' }]);
            await adapter.ensureField({ name: 'note', bundle: 'shop', fieldType: 'string', default: 'x' });
            const docs = await getDocs(db, 'shop__product');
            expect(docs.every(d => !('note' in d))).toBe(true);
        });
    });
});
