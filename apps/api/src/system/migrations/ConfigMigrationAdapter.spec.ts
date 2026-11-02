import * as Fs from 'fs';
import * as Path from 'path';
import * as os from 'os';
import * as yaml from 'js-yaml';
import ConfigMigrationAdapter from './ConfigMigrationAdapter.js';

/**
 * @file Specs of the yml-writing migration adapter: entity, field, workflow and host-config
 * operations write only populated keys, delete cleared ones, and `changeKind` tells a create from
 * an update from a no-op (incl. the host presentation defaults of forms and displays).
 */


const TEST_BUNDLE_HID = 'Bundle.aaaaaaaaaaaaaaaaaaaaaaaa';
const TEST_ENTITY_HID = 'Entity.bbbbbbbbbbbbbbbbbbbbbbbb';
const TEST_FIELD_HID = 'Field__string.cccccccccccccccccccccccc';


async function writeYaml(filePath: string, data: unknown) {
    await Fs.promises.mkdir(Path.dirname(filePath), { recursive: true });
    await Fs.promises.writeFile(filePath, yaml.dump(data));
}

function readYaml<T>(filePath: string): T {
    return yaml.load(Fs.readFileSync(filePath, 'utf-8')) as T;
}

async function createBundle(tmpDir: string, name: string, hid: string = TEST_BUNDLE_HID) {
    await writeYaml(Path.join(tmpDir, name, `${name}.bundle.yml`), {
        _hid: hid,
        type: 'bundle',
        name,
        label: name,
    });
}

async function createEntity(
    tmpDir: string,
    bundleName: string,
    entityName: string,
    bundleHid: string = TEST_BUNDLE_HID,
    fields: Record<string, string> = {},
    entityHid: string = TEST_ENTITY_HID,
) {
    await writeYaml(Path.join(tmpDir, bundleName, `${entityName}.entity.yml`), {
        _hid: entityHid,
        type: 'entity',
        bundle: bundleHid,
        name: entityName,
        label: entityName,
        fields,
    });
}

async function createField(
    tmpDir: string,
    bundleName: string,
    fieldName: string,
    fieldType: string = 'string',
    bundleHid: string = TEST_BUNDLE_HID,
    fieldHid: string = TEST_FIELD_HID,
) {
    await writeYaml(Path.join(tmpDir, bundleName, `${fieldName}.field.yml`), {
        _hid: fieldHid,
        type: 'field',
        fieldType,
        bundle: bundleHid,
        name: fieldName,
        label: fieldName,
    });
}


describe('ConfigMigrationAdapter', () => {
    let tmpDir: string;
    let adapter: ConfigMigrationAdapter;

    beforeEach(async () => {
        tmpDir = await Fs.promises.mkdtemp(Path.join(os.tmpdir(), 'herp-config-adapter-'));
        adapter = new ConfigMigrationAdapter(tmpDir);
    });

    afterEach(async () => {
        await Fs.promises.rm(tmpDir, { recursive: true, force: true });
    });


    describe('supports', () => {

        it('should support entity and field actions', () => {
            expect(adapter.supports('ensureEntity')).toBe(true);
            expect(adapter.supports('createEntity')).toBe(true);
            expect(adapter.supports('removeEntity')).toBe(true);
            expect(adapter.supports('renameEntity')).toBe(true);
            expect(adapter.supports('ensureField')).toBe(true);
            expect(adapter.supports('addField')).toBe(true);
            expect(adapter.supports('removeField')).toBe(true);
            expect(adapter.supports('renameField')).toBe(true);
            expect(adapter.supports('changeFieldType')).toBe(true);
            expect(adapter.supports('setDefault')).toBe(true);
        });

        it('should NOT support script', () => {
            expect(adapter.supports('script')).toBe(false);
        });
    });


    describe('ensureEntity', () => {

        it('should create bundle and entity when neither exists', async () => {
            await adapter.ensureEntity({ name: 'article', bundle: 'shop', label: 'Article' });

            // Bundle should be created
            const bundlePath = Path.join(tmpDir, 'shop', 'shop.bundle.yml');
            expect(Fs.existsSync(bundlePath)).toBe(true);
            const bundle = readYaml<any>(bundlePath);
            expect(bundle.type).toBe('bundle');
            expect(bundle.name).toBe('shop');
            expect(bundle._hid).toMatch(/^Bundle\.[a-f0-9]{24}$/);

            // Entity should be created
            const entityPath = Path.join(tmpDir, 'shop', 'entities', 'article.entity.yml');
            expect(Fs.existsSync(entityPath)).toBe(true);
            const entity = readYaml<any>(entityPath);
            expect(entity.type).toBe('entity');
            expect(entity.name).toBe('article');
            expect(entity.label).toBe('Article');
            expect(entity.bundle).toBe(bundle._hid);
            expect(entity._hid).toMatch(/^Entity\.[a-f0-9]{24}$/);
            expect(entity.fields).toEqual({});
        });


        it('should create entity when bundle already exists', async () => {
            await createBundle(tmpDir, 'masterdata');

            await adapter.ensureEntity({ name: 'product', bundle: 'masterdata', label: 'Product' });

            const entity = readYaml<any>(Path.join(tmpDir, 'masterdata', 'entities', 'product.entity.yml'));
            expect(entity.name).toBe('product');
            expect(entity.bundle).toBe(TEST_BUNDLE_HID);
        });


        it('should update an existing entity and leave its fields map alone', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product', TEST_BUNDLE_HID, { title: TEST_FIELD_HID });

            await adapter.ensureEntity({
                name: 'product',
                bundle: 'masterdata',
                label: 'Changed Label',
                description: 'Now with a description',
                disableTenantScope: true,
            });

            const entity = readYaml<Record<string, unknown>>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.label).toBe('Changed Label');
            expect(entity.description).toBe('Now with a description');
            expect(entity.disableTenantScope).toBe(true);
            expect(entity._hid).toBe(TEST_ENTITY_HID);
            // The fields map belongs to the field operations — an entity upsert never rewrites it,
            // so a locally added field survives a delivery that knows nothing about it.
            expect(entity.fields).toEqual({ title: TEST_FIELD_HID });
        });


        it('should delete a cleared optional key rather than storing it empty', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product');
            await adapter.ensureEntity({ name: 'product', bundle: 'masterdata', description: 'Temporary' });

            await adapter.ensureEntity({ name: 'product', bundle: 'masterdata', description: '' });

            const entity = readYaml<Record<string, unknown>>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity).not.toHaveProperty('description');
        });


        it('should include description when provided', async () => {
            await createBundle(tmpDir, 'masterdata');

            await adapter.ensureEntity({
                name: 'article',
                bundle: 'masterdata',
                label: 'Article',
                description: 'Products in the shop',
            });

            const entity = readYaml<any>(Path.join(tmpDir, 'masterdata', 'entities', 'article.entity.yml'));
            expect(entity.description).toBe('Products in the shop');
        });
    });


    describe('createEntity', () => {

        it('should create entity when it does not exist', async () => {
            await createBundle(tmpDir, 'masterdata');

            await adapter.createEntity({ name: 'customer', bundle: 'masterdata', label: 'Customer' });

            const entity = readYaml<any>(Path.join(tmpDir, 'masterdata', 'entities', 'customer.entity.yml'));
            expect(entity.name).toBe('customer');
            expect(entity.type).toBe('entity');
        });


        it('should throw if entity already exists', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'customer');

            await expect(
                adapter.createEntity({ name: 'customer', bundle: 'masterdata', label: 'Customer' }),
            ).rejects.toThrow(/already exists/);
        });


        it('should auto-ensure bundle', async () => {
            await adapter.createEntity({ name: 'article', bundle: 'newbundle', label: 'Article' });

            expect(Fs.existsSync(Path.join(tmpDir, 'newbundle', 'newbundle.bundle.yml'))).toBe(true);
            expect(Fs.existsSync(Path.join(tmpDir, 'newbundle', 'entities', 'article.entity.yml'))).toBe(true);
        });
    });


    describe('removeEntity', () => {

        it('should remove entity file', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product');

            const entityPath = Path.join(tmpDir, 'masterdata', 'product.entity.yml');
            expect(Fs.existsSync(entityPath)).toBe(true);

            await adapter.removeEntity({ name: 'product', bundle: 'masterdata' });

            expect(Fs.existsSync(entityPath)).toBe(false);
        });


        // The end state — entity gone — is already reached. A retried migration (config half
        // applied, a later step failed) must find a no-op here, not an error that wedges it.
        it('treats an already-absent entity as done', async () => {
            await createBundle(tmpDir, 'masterdata');

            await expect(
                adapter.removeEntity({ name: 'nonexistent', bundle: 'masterdata' }),
            ).resolves.toBeUndefined();
        });
    });


    describe('renameEntity', () => {

        it('should update entity name in YAML', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product');

            await adapter.renameEntity({ from: 'product', to: 'article', bundle: 'masterdata' });

            const entity = readYaml<any>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.name).toBe('article');
        });


        it('should update label if provided', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product');

            await adapter.renameEntity({
                from: 'product',
                to: 'article',
                bundle: 'masterdata',
                label: 'New Label',
            });

            const entity = readYaml<any>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.label).toBe('New Label');
        });


        it('should throw if entity does not exist', async () => {
            await createBundle(tmpDir, 'masterdata');

            await expect(
                adapter.renameEntity({ from: 'nonexistent', to: 'x', bundle: 'masterdata' }),
            ).rejects.toThrow(/not found/);
        });
    });


    describe('ensureField', () => {

        it('should create field when it does not exist', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product');

            await adapter.ensureField({
                entity: 'product',
                name: 'title',
                bundle: 'masterdata',
                fieldType: 'string',
                label: 'Title',
            });

            // Field file should be created
            const fieldPath = Path.join(tmpDir, 'masterdata', 'fields', 'title.field.yml');
            expect(Fs.existsSync(fieldPath)).toBe(true);
            const field = readYaml<any>(fieldPath);
            expect(field.name).toBe('title');
            expect(field.fieldType).toBe('string');
            expect(field._hid).toMatch(/^Field__string\.[a-f0-9]{24}$/);

            // Entity should reference the field
            const entity = readYaml<any>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.fields.title).toBe(field._hid);
        });


        // The standalone write goes by file NAME: a different field already holding that name — an
        // operator's, or another app's in a shared bundle — must never be silently replaced.
        it('refuses to overwrite a same-named field that has a different id', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createField(tmpDir, 'masterdata', 'status', 'string');

            await expect(adapter.ensureField({
                name: 'status',
                bundle: 'masterdata',
                fieldType: 'string',
                label: 'Status',
                _hid: 'Field__string.ffffffffffffffffffffffff',
            })).rejects.toThrow(/different id/);

            // The operator's file is untouched.
            const field = readYaml<any>(Path.join(tmpDir, 'masterdata', 'status.field.yml'));
            expect(field._hid).toBe(TEST_FIELD_HID);
        });


        // The dock guard ensureField and addField already carry: a hid referenced under a DIFFERENT
        // key is an operator's rename, and docking it again would give the entity the field twice.
        it('skips a dock whose field is already referenced under another key', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createField(tmpDir, 'masterdata', 'title', 'string');
            await createEntity(tmpDir, 'masterdata', 'product', TEST_BUNDLE_HID, {
                renamedTitle: TEST_FIELD_HID,
            });

            await adapter.ensureFieldInEntity({
                entity: 'product',
                key: 'title',
                field: TEST_FIELD_HID,
                bundle: 'masterdata',
            });

            const entity = readYaml<any>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.fields).toEqual({ renamedTitle: TEST_FIELD_HID });

            expect(await adapter.changeKind('ensureFieldInEntity', {
                entity: 'product',
                key: 'title',
                field: TEST_FIELD_HID,
                bundle: 'masterdata',
                bundleHid: TEST_BUNDLE_HID,
            })).toBe('unchanged');
        });


        it('should skip if field already exists (idempotent)', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createField(tmpDir, 'masterdata', 'title', 'string');
            await createEntity(tmpDir, 'masterdata', 'product', TEST_BUNDLE_HID, {
                title: TEST_FIELD_HID,
            });

            // Should not throw
            await adapter.ensureField({
                entity: 'product',
                name: 'title',
                bundle: 'masterdata',
                fieldType: 'string',
                label: 'Title',
            });

            // Entity should still have original field reference
            const entity = readYaml<any>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.fields.title).toBe(TEST_FIELD_HID);
        });
    });


    describe('addField', () => {

        it('should create field YAML and update entity', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product');

            await adapter.addField({
                entity: 'product',
                name: 'price',
                bundle: 'masterdata',
                fieldType: 'number',
                label: 'Price',
            });

            // Field file
            const field = readYaml<any>(Path.join(tmpDir, 'masterdata', 'fields', 'price.field.yml'));
            expect(field.type).toBe('field');
            expect(field.fieldType).toBe('number');
            expect(field.name).toBe('price');
            expect(field.label).toBe('Price');
            expect(field.bundle).toBe(TEST_BUNDLE_HID);
            expect(field._hid).toMatch(/^Field__number\.[a-f0-9]{24}$/);

            // Entity updated
            const entity = readYaml<any>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.fields.price).toBe(field._hid);
        });


        // The end state being there already is "done", not a failure: a deployed configuration
        // lands before its history replays here (the boot reconcile), so an add whose field exists
        // skips — unless the name provably belongs to a DIFFERENT field.
        it('skips when the field already exists, throws when the name belongs to a different field', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createField(tmpDir, 'masterdata', 'title', 'string');
            await createEntity(tmpDir, 'masterdata', 'product', TEST_BUNDLE_HID, {
                title: TEST_FIELD_HID,
            });

            // No hid to compare — tolerated as reached end state, nothing rewritten.
            await adapter.addField({
                entity: 'product',
                name: 'title',
                bundle: 'masterdata',
                fieldType: 'string',
                label: 'Title',
            });
            const entity = readYaml<any>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.fields.title).toBe(TEST_FIELD_HID);

            // Same hid — the very field, tolerated the same way.
            await adapter.addField({
                entity: 'product',
                name: 'title',
                bundle: 'masterdata',
                fieldType: 'string',
                label: 'Title',
                _hid: TEST_FIELD_HID,
            });

            // A different field under the taken name is a genuine conflict.
            await expect(
                adapter.addField({
                    entity: 'product',
                    name: 'title',
                    bundle: 'masterdata',
                    fieldType: 'string',
                    label: 'Title',
                    _hid: 'Field__string.ffffffffffffffffffffffff',
                }),
            ).rejects.toThrow(/with a different id/);
        });


        it('should handle optional and default params', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product');

            await adapter.addField({
                entity: 'product',
                name: 'active',
                bundle: 'masterdata',
                fieldType: 'boolean',
                label: 'Active',
                optional: true,
                default: true,
            });

            const field = readYaml<any>(Path.join(tmpDir, 'masterdata', 'fields', 'active.field.yml'));
            expect(field.optional).toBe(true);
            expect(field.defaultValue).toBe(true);
        });
    });


    describe('removeField', () => {

        it('should remove field file and update entity', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createField(tmpDir, 'masterdata', 'title', 'string');
            await createEntity(tmpDir, 'masterdata', 'product', TEST_BUNDLE_HID, {
                title: TEST_FIELD_HID,
            });

            await adapter.removeField({
                entity: 'product',
                name: 'title',
                bundle: 'masterdata',
            });

            // Field file should be deleted
            expect(Fs.existsSync(Path.join(tmpDir, 'masterdata', 'title.field.yml'))).toBe(false);

            // Entity should no longer reference the field
            const entity = readYaml<any>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.fields.title).toBeUndefined();
        });


        // Same retry reasoning as removeEntity: the field being gone IS the end state.
        it('treats an already-absent field as done', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product');

            await expect(
                adapter.removeField({
                    entity: 'product',
                    name: 'nonexistent',
                    bundle: 'masterdata',
                }),
            ).resolves.toBeUndefined();
        });
    });


    describe('renameField', () => {

        it('should rename field in YAML and update entity', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createField(tmpDir, 'masterdata', 'title', 'string');
            await createEntity(tmpDir, 'masterdata', 'product', TEST_BUNDLE_HID, {
                title: TEST_FIELD_HID,
            });

            await adapter.renameField({
                entity: 'product',
                from: 'title',
                to: 'headline',
                bundle: 'masterdata',
                label: 'Headline',
            });

            // Field YAML should be updated
            const field = readYaml<any>(Path.join(tmpDir, 'masterdata', 'title.field.yml'));
            expect(field.name).toBe('headline');
            expect(field.label).toBe('Headline');

            // Entity should reference with new key
            const entity = readYaml<any>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.fields.title).toBeUndefined();
            expect(entity.fields.headline).toBe(TEST_FIELD_HID);
        });


        it('should throw if source field does not exist', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product');

            await expect(
                adapter.renameField({
                    entity: 'product',
                    from: 'nonexistent',
                    to: 'x',
                    bundle: 'masterdata',
                }),
            ).rejects.toThrow(/not found/);
        });


        it('should throw if target field already exists', async () => {
            const fieldHid2 = 'Field__string.dddddddddddddddddddddddd';
            await createBundle(tmpDir, 'masterdata');
            await createField(tmpDir, 'masterdata', 'title', 'string');
            await createField(tmpDir, 'masterdata', 'headline', 'string', TEST_BUNDLE_HID, fieldHid2);
            await createEntity(tmpDir, 'masterdata', 'product', TEST_BUNDLE_HID, {
                title: TEST_FIELD_HID,
                headline: fieldHid2,
            });

            await expect(
                adapter.renameField({
                    entity: 'product',
                    from: 'title',
                    to: 'headline',
                    bundle: 'masterdata',
                }),
            ).rejects.toThrow(/already exists/);
        });
    });


    describe('changeFieldType', () => {

        it('should update fieldType and _hid', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createField(tmpDir, 'masterdata', 'price', 'string');
            await createEntity(tmpDir, 'masterdata', 'product', TEST_BUNDLE_HID, {
                price: TEST_FIELD_HID,
            });

            await adapter.changeFieldType({
                entity: 'product',
                name: 'price',
                bundle: 'masterdata',
                from: 'string',
                to: 'number',
            });

            const field = readYaml<any>(Path.join(tmpDir, 'masterdata', 'price.field.yml'));
            expect(field.fieldType).toBe('number');
            expect(field._hid).toMatch(/^Field__number\.[a-f0-9]{24}$/);
            expect(field._hid).not.toBe(TEST_FIELD_HID);

            // Entity should reference new HID
            const entity = readYaml<any>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.fields.price).toBe(field._hid);
        });


        it('should throw if current type does not match from', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createField(tmpDir, 'masterdata', 'price', 'string');
            await createEntity(tmpDir, 'masterdata', 'product', TEST_BUNDLE_HID, {
                price: TEST_FIELD_HID,
            });

            await expect(
                adapter.changeFieldType({
                    entity: 'product',
                    name: 'price',
                    bundle: 'masterdata',
                    from: 'number',
                    to: 'boolean',
                }),
            ).rejects.toThrow(/Expected field "price" to have type "number" but found "string"/);
        });


        // Already at the target type = done. Deciding this BEFORE the from-guard matters: after a
        // configuration deploy the field already reads `to`, and re-changing would mint a fresh
        // hid and orphan every reference to the old one.
        it('skips without minting a new hid when the field already has the target type', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createField(tmpDir, 'masterdata', 'price', 'string');
            await createEntity(tmpDir, 'masterdata', 'product', TEST_BUNDLE_HID, {
                price: TEST_FIELD_HID,
            });

            await adapter.changeFieldType({
                entity: 'product',
                name: 'price',
                bundle: 'masterdata',
                from: 'number',
                to: 'string',
            });

            const field = readYaml<any>(Path.join(tmpDir, 'masterdata', 'price.field.yml'));
            expect(field.fieldType).toBe('string');
            expect(field._hid).toBe(TEST_FIELD_HID);
            const entity = readYaml<any>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.fields.price).toBe(TEST_FIELD_HID);
        });
    });


    describe('changeKind', () => {

        describe('ensureForm', () => {

            async function createForm(dir: string, bundleName: string, formName: string, bundleHid: string, extra: Record<string, unknown> = {}) {
                await writeYaml(Path.join(dir, bundleName, `${formName}.form.yml`), {
                    _hid: 'Form.aaaaaaaaaaaaaaaaaaaaaaa1',
                    type: 'form',
                    bundle: bundleHid,
                    name: formName,
                    label: formName,
                    ...extra,
                });
            }

            it('reports a create when the form does not exist', async () => {
                await createBundle(tmpDir, 'masterdata');

                const result = await adapter.changeKind('ensureForm', {
                    name: 'newForm',
                    bundle: 'masterdata',
                    bundleHid: TEST_BUNDLE_HID,
                    label: 'New Form',
                });

                expect(result).toBe('create');
            });


            it('reports unchanged when the form already says this', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createForm(tmpDir, 'masterdata', 'myForm', TEST_BUNDLE_HID, {
                    label: 'My Form',
                    description: 'A form',
                    layouts: [{ type: 'main', fields: ['name'] }],
                });

                const result = await adapter.changeKind('ensureForm', {
                    name: 'myForm',
                    bundle: 'masterdata',
                    bundleHid: TEST_BUNDLE_HID,
                    label: 'My Form',
                    description: 'A form',
                    layouts: [{ type: 'main', fields: ['name'] }],
                });

                expect(result).toBe('unchanged');
            });


            // The writers delete the yml key when a value is cleared, so a cleared value in the
            // params and an absent key on disk are the same state — reported as "update", this
            // pairing produced one fresh no-op migration per save, forever.
            it('treats a cleared value and an absent key as the same state', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createForm(tmpDir, 'masterdata', 'myForm', TEST_BUNDLE_HID, {
                    label: 'My Form',
                });

                const result = await adapter.changeKind('ensureForm', {
                    name: 'myForm',
                    bundle: 'masterdata',
                    bundleHid: TEST_BUNDLE_HID,
                    label: 'My Form',
                    contextSchema: {},
                });

                expect(result).toBe('unchanged');
            });


            it('reports an update when the label differs', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createForm(tmpDir, 'masterdata', 'myForm', TEST_BUNDLE_HID, {
                    label: 'Old Label',
                });

                const result = await adapter.changeKind('ensureForm', {
                    name: 'myForm',
                    bundle: 'masterdata',
                    bundleHid: TEST_BUNDLE_HID,
                    label: 'New Label',
                });

                expect(result).toBe('update');
            });


            it('reports an update when the layouts differ', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createForm(tmpDir, 'masterdata', 'myForm', TEST_BUNDLE_HID, {
                    label: 'My Form',
                    layouts: [{ type: 'main', fields: ['name'] }],
                });

                const result = await adapter.changeKind('ensureForm', {
                    name: 'myForm',
                    bundle: 'masterdata',
                    bundleHid: TEST_BUNDLE_HID,
                    label: 'My Form',
                    layouts: [{ type: 'main', fields: ['name', 'email'] }],
                });

                expect(result).toBe('update');
            });


            it('detects the presentation defaults and treats null like an absent key', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createForm(tmpDir, 'masterdata', 'myForm', TEST_BUNDLE_HID, {
                    label: 'My Form',
                    defaultFieldDesign: 'fact',
                });
                const params = { name: 'myForm', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID, label: 'My Form' };

                expect(await adapter.changeKind('ensureForm', { ...params, defaultFieldDesign: 'fact', defaultLabelPlacement: null })).toBe('unchanged');
                expect(await adapter.changeKind('ensureForm', { ...params, defaultFieldDesign: 'box', defaultLabelPlacement: null })).toBe('update');
                expect(await adapter.changeKind('ensureForm', { ...params, defaultFieldDesign: 'fact', defaultLabelPlacement: 'left' })).toBe('update');
                expect(await adapter.changeKind('ensureForm', { ...params, defaultFieldDesign: null })).toBe('update');
            });
        });


        describe('ensureDisplay', () => {

            async function createDisplay(dir: string, bundleName: string, displayName: string, bundleHid: string, extra: Record<string, unknown> = {}) {
                await writeYaml(Path.join(dir, bundleName, `${displayName}.display.yml`), {
                    _hid: 'Display.aaaaaaaaaaaaaaaaaaaaaaa1',
                    type: 'display',
                    bundle: bundleHid,
                    name: displayName,
                    label: displayName,
                    ...extra,
                });
            }

            const params = { name: 'myDisplay', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID, label: 'My Display' };

            it('reports unchanged when the presentation defaults already match, and null like absent', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createDisplay(tmpDir, 'masterdata', 'myDisplay', TEST_BUNDLE_HID, {
                    label: 'My Display',
                    defaultLabelPlacement: 'left',
                    hideEmptyFields: true,
                });

                expect(await adapter.changeKind('ensureDisplay', {
                    ...params, defaultFieldDesign: null, defaultLabelPlacement: 'left', hideEmptyFields: true,
                })).toBe('unchanged');
            });

            it('reports an update when a presentation default changes or is cleared', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createDisplay(tmpDir, 'masterdata', 'myDisplay', TEST_BUNDLE_HID, {
                    label: 'My Display',
                    defaultLabelPlacement: 'left',
                    hideEmptyFields: true,
                });

                expect(await adapter.changeKind('ensureDisplay', { ...params, defaultLabelPlacement: 'top' })).toBe('update');
                expect(await adapter.changeKind('ensureDisplay', { ...params, hideEmptyFields: null })).toBe('update');
                expect(await adapter.changeKind('ensureDisplay', { ...params, defaultFieldDesign: 'fact' })).toBe('update');
            });

            it('writes set keys and deletes cleared ones', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createDisplay(tmpDir, 'masterdata', 'myDisplay', TEST_BUNDLE_HID, {
                    label: 'My Display',
                    defaultFieldDesign: 'box',
                });
                const displayPath = Path.join(tmpDir, 'masterdata', 'myDisplay.display.yml');

                await adapter.ensureDisplay({ ...params, defaultFieldDesign: 'fact', defaultLabelPlacement: 'left', hideEmptyFields: true });
                expect(readYaml<Record<string, unknown>>(displayPath)).toMatchObject({ defaultFieldDesign: 'fact', defaultLabelPlacement: 'left', hideEmptyFields: true });

                await adapter.ensureDisplay({ ...params, defaultFieldDesign: null, defaultLabelPlacement: null, hideEmptyFields: null });
                const cleared = readYaml<Record<string, unknown>>(displayPath);
                expect(cleared).not.toHaveProperty('defaultFieldDesign');
                expect(cleared).not.toHaveProperty('defaultLabelPlacement');
                expect(cleared).not.toHaveProperty('hideEmptyFields');
            });
        });


        describe('ensureEntity', () => {

            it('reports a create when the entity does not exist', async () => {
                await createBundle(tmpDir, 'masterdata');

                const result = await adapter.changeKind('ensureEntity', {
                    name: 'newEntity',
                    bundle: 'masterdata',
                    bundleHid: TEST_BUNDLE_HID,
                });

                expect(result).toBe('create');
            });


            it('reports unchanged for an entity that exists, because ensureEntity skips it', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createEntity(tmpDir, 'masterdata', 'product');

                const result = await adapter.changeKind('ensureEntity', {
                    name: 'product',
                    bundle: 'masterdata',
                    bundleHid: TEST_BUNDLE_HID,
                });

                expect(result).toBe('unchanged');
            });
        });


        describe('ensureField (standalone)', () => {

            it('reports a create when the field does not exist', async () => {
                await createBundle(tmpDir, 'masterdata');

                const result = await adapter.changeKind('ensureField', {
                    name: 'title',
                    bundle: 'masterdata',
                    bundleHid: TEST_BUNDLE_HID,
                    fieldType: 'string',
                    label: 'Title',
                    _hid: TEST_FIELD_HID,
                });

                expect(result).toBe('create');
            });


            it('reports unchanged when the standalone field already says this', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createField(tmpDir, 'masterdata', 'title', 'string');

                const result = await adapter.changeKind('ensureField', {
                    name: 'title',
                    bundle: 'masterdata',
                    bundleHid: TEST_BUNDLE_HID,
                    fieldType: 'string',
                    label: 'title', // matches createField default label
                    _hid: TEST_FIELD_HID,
                });

                expect(result).toBe('unchanged');
            });


            it('reports unchanged for falsy defaults the config never stores', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createField(tmpDir, 'masterdata', 'title', 'string');

                const result = await adapter.changeKind('ensureField', {
                    name: 'title',
                    bundle: 'masterdata',
                    bundleHid: TEST_BUNDLE_HID,
                    fieldType: 'string',
                    label: 'title',
                    _hid: TEST_FIELD_HID,
                    // These come from cloneValues() but are not in the YAML config
                    protected: false,
                    forbidden: false,
                    unique: false,
                    defaultInputWidget: '',
                    defaultDisplayWidget: '',
                });

                expect(result).toBe('unchanged');
            });


            it('reports an update when the standalone field label differs', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createField(tmpDir, 'masterdata', 'title', 'string');

                const result = await adapter.changeKind('ensureField', {
                    name: 'title',
                    bundle: 'masterdata',
                    bundleHid: TEST_BUNDLE_HID,
                    fieldType: 'string',
                    label: 'Changed Title',
                    _hid: TEST_FIELD_HID,
                });

                expect(result).toBe('update');
            });
        });


        describe('ensureField (entity)', () => {

            it('reports unchanged for a field already linked to the entity', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createField(tmpDir, 'masterdata', 'title', 'string');
                await createEntity(tmpDir, 'masterdata', 'product', TEST_BUNDLE_HID, {
                    title: TEST_FIELD_HID,
                });

                const result = await adapter.changeKind('ensureField', {
                    entity: 'product',
                    name: 'title',
                    bundle: 'masterdata',
                    bundleHid: TEST_BUNDLE_HID,
                    fieldType: 'string',
                    label: 'Title',
                });

                expect(result).toBe('unchanged');
            });


            it('reports a create when the field is not linked yet', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createEntity(tmpDir, 'masterdata', 'product');

                const result = await adapter.changeKind('ensureField', {
                    entity: 'product',
                    name: 'title',
                    bundle: 'masterdata',
                    bundleHid: TEST_BUNDLE_HID,
                    fieldType: 'string',
                    label: 'Title',
                });

                expect(result).toBe('create');
            });
        });


        describe('non-ensure actions', () => {

            it('reports work for addField, which is an instruction, not a state', async () => {
                const result = await adapter.changeKind('addField', {
                    entity: 'product',
                    name: 'title',
                    bundle: 'masterdata',
                    fieldType: 'string',
                });

                expect(result).toBe('update');
            });


            it('reports work for removeField, which is an instruction, not a state', async () => {
                const result = await adapter.changeKind('removeField', {
                    entity: 'product',
                    name: 'title',
                    bundle: 'masterdata',
                });

                expect(result).toBe('update');
            });


            it('reports work for renameEntity, which is an instruction, not a state', async () => {
                const result = await adapter.changeKind('renameEntity', {
                    from: 'product',
                    to: 'article',
                    bundle: 'masterdata',
                });

                expect(result).toBe('update');
            });
        });
    });


    describe('setDefault', () => {

        it('should set defaultValue on field', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createField(tmpDir, 'masterdata', 'active', 'boolean');
            await createEntity(tmpDir, 'masterdata', 'product', TEST_BUNDLE_HID, {
                active: TEST_FIELD_HID,
            });

            await adapter.setDefault({
                entity: 'product',
                name: 'active',
                bundle: 'masterdata',
                default: false,
            });

            const field = readYaml<any>(Path.join(tmpDir, 'masterdata', 'active.field.yml'));
            expect(field.defaultValue).toBe(false);
        });


        // An update runs its migrations before the new configuration, so a backfill for a field the
        // new version introduces finds no yml yet — and needs none: the shipped field file carries
        // its own default, and the data half works on documents, not on yml.
        it('skips a field that is not configured yet', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product');

            await expect(
                adapter.setDefault({
                    entity: 'product',
                    name: 'nonexistent',
                    bundle: 'masterdata',
                    default: 'x',
                }),
            ).resolves.toBeUndefined();
        });
    });

    describe('workflow operations', () => {

        async function createWorkflow(dir: string, bundleName: string, name: string, extra: Record<string, unknown> = {}) {
            await writeYaml(Path.join(dir, bundleName, 'workflows', `${name}.workflow.yml`), {
                _hid: 'Workflow.dddddddddddddddddddddddd',
                type: 'workflow',
                bundle: TEST_BUNDLE_HID,
                name,
                label: name,
                ...extra,
            });
        }

        const NODES = [
            { id: 'n1', nodeType: 'NodeTypeMeta.trigger', position: { x: 0, y: 0 }, config: { entity: 'Entity.x' } },
            { id: 'n2', nodeType: 'NodeTypeMeta.debug', inputs: { message: '{{context(nodes.n1.content)}}' } },
        ];
        const EDGES = [{ from: 'n1', to: 'n2' }];

        it('supports ensureWorkflow and removeWorkflow', () => {
            expect(adapter.supports('ensureWorkflow')).toBe(true);
            expect(adapter.supports('removeWorkflow')).toBe(true);
        });

        it('ensureWorkflow creates the yml with only populated keys', async () => {
            await createBundle(tmpDir, 'masterdata');

            await adapter.ensureWorkflow({
                name: 'stockbooking',
                bundle: 'masterdata',
                bundleHid: TEST_BUNDLE_HID,
                label: 'Stock booking',
                nodes: NODES,
                edges: EDGES,
                concurrency: { policy: 'queue', key: '{{context(trigger.content._hid)}}' },
                description: '',
                debug: false,
            });

            const wf = readYaml<Record<string, unknown>>(Path.join(tmpDir, 'masterdata', 'workflows', 'stockbooking.workflow.yml'));
            expect(wf.type).toBe('workflow');
            expect(wf.bundle).toBe(TEST_BUNDLE_HID);
            expect(wf.label).toBe('Stock booking');
            expect(wf.nodes).toEqual(NODES);
            expect(wf.edges).toEqual(EDGES);
            expect(wf.concurrency).toEqual({ policy: 'queue', key: '{{context(trigger.content._hid)}}' });
            // cleared/empty values never reach the yml
            expect(wf).not.toHaveProperty('description');
            expect(wf).not.toHaveProperty('debug');
            expect(wf).not.toHaveProperty('timeout');
            expect(wf).not.toHaveProperty('runAs');
        });

        it('ensureWorkflow updates whitelisted keys and deletes cleared ones', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createWorkflow(tmpDir, 'masterdata', 'stockbooking', {
                description: 'old text',
                debug: true,
                nodes: NODES,
            });

            await adapter.ensureWorkflow({
                name: 'stockbooking',
                bundle: 'masterdata',
                bundleHid: TEST_BUNDLE_HID,
                label: 'Renamed',
                description: '',
                debug: false,
                edges: EDGES,
            });

            const wf = readYaml<Record<string, unknown>>(Path.join(tmpDir, 'masterdata', 'workflows', 'stockbooking.workflow.yml'));
            expect(wf.label).toBe('Renamed');
            expect(wf.edges).toEqual(EDGES);
            // untouched params stay
            expect(wf.nodes).toEqual(NODES);
            // cleared params delete their yml keys
            expect(wf).not.toHaveProperty('description');
            expect(wf).not.toHaveProperty('debug');
        });

        it('changeKind tells a create from a node change from a no-op', async () => {
            await createBundle(tmpDir, 'masterdata');

            // missing file -> would create
            expect(await adapter.changeKind('ensureWorkflow', {
                name: 'stockbooking', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID,
            })).toBe('create');

            await createWorkflow(tmpDir, 'masterdata', 'stockbooking', { nodes: NODES });

            // identical -> nothing to do; cleared params (debug:false, empty
            // description/edges) must compare equal to their absent yml keys,
            // otherwise every save re-creates a no-op migration
            expect(await adapter.changeKind('ensureWorkflow', {
                name: 'stockbooking', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID,
                label: 'stockbooking', nodes: NODES,
                description: '', debug: false, edges: [], runAs: '',
            })).toBe('unchanged');

            // clearing a value that exists in the yml IS a change
            await createWorkflow(tmpDir, 'masterdata', 'debugflow', { debug: true });
            expect(await adapter.changeKind('ensureWorkflow', {
                name: 'debugflow', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID,
                debug: false,
            })).toBe('update');

            // different nodes -> an update
            expect(await adapter.changeKind('ensureWorkflow', {
                name: 'stockbooking', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID,
                nodes: [NODES[0]],
            })).toBe('update');
        });

        it('removeWorkflow soft-deletes the config', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createWorkflow(tmpDir, 'masterdata', 'stockbooking');

            await adapter.removeWorkflow({ name: 'stockbooking', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID });

            const wf = readYaml<Record<string, unknown>>(Path.join(tmpDir, 'masterdata', 'workflows', 'stockbooking.workflow.yml'));
            expect(wf.deleted).toBe(true);
        });

        it('removeWorkflow throws when the config does not exist', async () => {
            await createBundle(tmpDir, 'masterdata');
            await expect(
                adapter.removeWorkflow({ name: 'ghost', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID }),
            ).rejects.toThrow(/not found/);
        });
    });
});
