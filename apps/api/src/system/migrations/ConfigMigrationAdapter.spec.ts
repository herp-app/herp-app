import * as Fs from 'fs';
import * as Path from 'path';
import * as os from 'os';
import * as yaml from 'js-yaml';
import type { ConfigChangeKind, IMigrationOperationParams, MigrationAction } from 'herp-types';
import { hidPattern } from 'herp-types';
import ConfigMigrationAdapter from './ConfigMigrationAdapter.js';
import type { MigrationActionMethods } from './MigrationAdapter.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import { configTypeInfo, defineConfigType } from '../configTypes/defineConfigType.js';
import { fixtureHid } from '../../../test/configTree/configTree.js';
import { timelineConfigType } from '../timelines/timeline.configType.js';
import { counterConfigType } from '../counters/counter.configType.js';

/**
 * @file Tests of ConfigMigrationAdapter on a temp configuration tree: the entity, field and workflow
 * writers, which the built-in types' ensure and remove reach through `run`, the entity and field
 * instructions, setDefault and the change detection per action; and, with probe descriptors in
 * ConfigTypeRegistry, the registry-driven `supports`, `run` and `changeKind` — the built-in timeline
 * written through `run` to the bytes and change kinds pinned here (a cleared description
 * deletes its key), the built-in counter, a type only the registry knows, a registered
 * type's remove keeping the switch's detector, a config type's actions unsupported without its
 * descriptor, and the "no implementation" error for the rest. And every registered type's ensure and
 * remove and every entity or field instruction refused before it writes anything when its bundle,
 * the name of the document it writes or renames to, a translation's language or the key a field
 * docks under is no config name (`sub/probe` among them, which once failed half-way with ENOENT) —
 * a dock refusing exactly the keys removeField refuses as names — while names of letters, digits,
 * `_` and `-` are written. A standalone field rewritten with a shorter or an emptied list replaces
 * the stored list, it is not merged into it. A field that changes its type under the same key ends,
 * in the order of an app update (removeField first, then the delivery), with the new field linked.
 */


/** A config yml as read back: the keys the assertions reach typed, every other one unknown. */
interface IConfigYaml {
    _hid: string;
    type: string;
    bundle: string;
    name: string;
    label: string;
    fields: Record<string, string>;
    [key: string]: unknown;
}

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

/** Every yml file below a folder, with its full path. */
function listYamlFiles(dir: string): Array<string> {
    return Fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = Path.join(dir, entry.name);
        if (entry.isDirectory()) { return listYamlFiles(full); }
        return entry.name.endsWith('.yml') ? [full] : [];
    });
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
            await adapter.run('ensureEntity', { name: 'article', bundle: 'shop', label: 'Article' });

            // Bundle should be created
            const bundlePath = Path.join(tmpDir, 'shop', 'shop.bundle.yml');
            expect(Fs.existsSync(bundlePath)).toBe(true);
            const bundle = readYaml<IConfigYaml>(bundlePath);
            expect(bundle.type).toBe('bundle');
            expect(bundle.name).toBe('shop');
            expect(bundle._hid).toMatch(hidPattern('Bundle'));

            // Entity should be created
            const entityPath = Path.join(tmpDir, 'shop', 'entities', 'article.entity.yml');
            expect(Fs.existsSync(entityPath)).toBe(true);
            const entity = readYaml<IConfigYaml>(entityPath);
            expect(entity.type).toBe('entity');
            expect(entity.name).toBe('article');
            expect(entity.label).toBe('Article');
            expect(entity.bundle).toBe(bundle._hid);
            expect(entity._hid).toMatch(hidPattern('Entity'));
            expect(entity.fields).toEqual({});
        });


        it('should create entity when bundle already exists', async () => {
            await createBundle(tmpDir, 'masterdata');

            await adapter.run('ensureEntity', { name: 'product', bundle: 'masterdata', label: 'Product' });

            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'entities', 'product.entity.yml'));
            expect(entity.name).toBe('product');
            expect(entity.bundle).toBe(TEST_BUNDLE_HID);
        });


        it('should update an existing entity and leave its fields map alone', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product', TEST_BUNDLE_HID, { title: TEST_FIELD_HID });

            await adapter.run('ensureEntity', {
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
            await adapter.run('ensureEntity', { name: 'product', bundle: 'masterdata', description: 'Temporary' });

            await adapter.run('ensureEntity', { name: 'product', bundle: 'masterdata', description: '' });

            const entity = readYaml<Record<string, unknown>>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity).not.toHaveProperty('description');
        });


        it('should include description when provided', async () => {
            await createBundle(tmpDir, 'masterdata');

            await adapter.run('ensureEntity', {
                name: 'article',
                bundle: 'masterdata',
                label: 'Article',
                description: 'Products in the shop',
            });

            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'entities', 'article.entity.yml'));
            expect(entity.description).toBe('Products in the shop');
        });
    });


    describe('createEntity', () => {

        it('should create entity when it does not exist', async () => {
            await createBundle(tmpDir, 'masterdata');

            await adapter.createEntity({ name: 'customer', bundle: 'masterdata', label: 'Customer' });

            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'entities', 'customer.entity.yml'));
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

            await adapter.run('removeEntity', { name: 'product', bundle: 'masterdata' });

            expect(Fs.existsSync(entityPath)).toBe(false);
        });


        // The end state — entity gone — is already reached. A retried migration (config half
        // applied, a later step failed) must find a no-op here, not an error that wedges it.
        it('treats an already-absent entity as done', async () => {
            await createBundle(tmpDir, 'masterdata');

            await expect(
                adapter.run('removeEntity', { name: 'nonexistent', bundle: 'masterdata' }),
            ).resolves.toBeUndefined();
        });
    });


    describe('renameEntity', () => {

        it('should update entity name in YAML', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product');

            await adapter.renameEntity({ from: 'product', to: 'article', bundle: 'masterdata' });

            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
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

            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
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

            await adapter.run('ensureField', {
                entity: 'product',
                name: 'title',
                bundle: 'masterdata',
                fieldType: 'string',
                label: 'Title',
            });

            // Field file should be created
            const fieldPath = Path.join(tmpDir, 'masterdata', 'fields', 'title.field.yml');
            expect(Fs.existsSync(fieldPath)).toBe(true);
            const field = readYaml<IConfigYaml>(fieldPath);
            expect(field.name).toBe('title');
            expect(field.fieldType).toBe('string');
            expect(field._hid).toMatch(hidPattern('Field__string'));

            // Entity should reference the field
            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.fields.title).toBe(field._hid);
        });


        // The standalone write goes by file NAME: a different field already holding that name — an
        // operator's, or another app's in a shared bundle — must never be silently replaced.
        it('refuses to overwrite a same-named field that has a different id', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createField(tmpDir, 'masterdata', 'status', 'string');

            await expect(adapter.run('ensureField', {
                name: 'status',
                bundle: 'masterdata',
                fieldType: 'string',
                label: 'Status',
                _hid: 'Field__string.ffffffffffffffffffffffff',
            })).rejects.toThrow(/different id/);

            // The operator's file is untouched.
            const field = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'status.field.yml'));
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

            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.fields).toEqual({ renamedTitle: TEST_FIELD_HID });

            expect(await adapter.changeKind('ensureFieldInEntity', {
                entity: 'product',
                key: 'title',
                field: TEST_FIELD_HID,
                bundle: 'masterdata',
                bundleHid: TEST_BUNDLE_HID,
            })).toBe('unchanged');
        });


        // A field update writes its whole definition: a list narrowed in the field editor has to
        // reach the yml shorter, or emptied, not merged into the stored one.
        it('rewrites a standalone field with a shorter or an emptied list', async () => {
            const linkHid = 'Field__referenceMultiple.dddddddddddddddddddddddd';
            const linkPath = Path.join(tmpDir, 'masterdata', 'link.field.yml');
            await createBundle(tmpDir, 'masterdata');
            await writeYaml(linkPath, {
                _hid: linkHid,
                type: 'field',
                fieldType: 'referenceMultiple',
                bundle: TEST_BUNDLE_HID,
                name: 'link',
                label: 'Link',
                references: [{ type: 'Content__crm__customers', path: 'name' }, { type: 'Content__sales__orders' }],
            });
            const params = (references: Array<{ type: string; path?: string }>) => ({
                name: 'link',
                bundle: 'masterdata',
                bundleHid: TEST_BUNDLE_HID,
                fieldType: 'referenceMultiple',
                label: 'Link',
                _hid: linkHid,
                references,
            });

            expect(await adapter.changeKind('ensureField', params([{ type: 'Content__sales__orders' }]))).toBe('update');
            await adapter.run('ensureField', params([{ type: 'Content__sales__orders' }]));
            expect(readYaml<{ references?: unknown }>(linkPath).references).toEqual([{ type: 'Content__sales__orders' }]);

            expect(await adapter.changeKind('ensureField', params([]))).toBe('update');
            await adapter.run('ensureField', params([]));
            expect(readYaml<{ references?: unknown }>(linkPath).references).toEqual([]);
            expect(await adapter.changeKind('ensureField', params([]))).toBe('unchanged');
        });


        it('should skip if field already exists (idempotent)', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createField(tmpDir, 'masterdata', 'title', 'string');
            await createEntity(tmpDir, 'masterdata', 'product', TEST_BUNDLE_HID, {
                title: TEST_FIELD_HID,
            });

            // Should not throw
            await adapter.run('ensureField', {
                entity: 'product',
                name: 'title',
                bundle: 'masterdata',
                fieldType: 'string',
                label: 'Title',
            });

            // Entity should still have original field reference
            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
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
            const field = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'fields', 'price.field.yml'));
            expect(field.type).toBe('field');
            expect(field.fieldType).toBe('number');
            expect(field.name).toBe('price');
            expect(field.label).toBe('Price');
            expect(field.bundle).toBe(TEST_BUNDLE_HID);
            expect(field._hid).toMatch(hidPattern('Field__number'));

            // Entity updated
            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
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
            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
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

            const field = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'fields', 'active.field.yml'));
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

            await adapter.run('removeField', {
                entity: 'product',
                name: 'title',
                bundle: 'masterdata',
            });

            // Field file should be deleted
            expect(Fs.existsSync(Path.join(tmpDir, 'masterdata', 'title.field.yml'))).toBe(false);

            // Entity should no longer reference the field
            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
            expect(entity.fields.title).toBeUndefined();
        });


        // An app update that changes the type of a field under the same key: the app ships a
        // removeField migration for the old field, and its configuration links the new one under
        // that key. An update runs the migrations first (performUpdate), so removeField meets the
        // old field, and the delivery then docks the new one. The old field file is gone, the new
        // field is linked under the key.
        it('in the order of an update, leaves the new field of a changed type under the same key', async () => {
            const secretHid = 'Field__secret.6b11209cc37825cc39378450';
            await createBundle(tmpDir, 'masterdata');
            await createField(tmpDir, 'masterdata', 'apiKey', 'string');
            await createEntity(tmpDir, 'masterdata', 'provider', TEST_BUNDLE_HID, { apiKey: TEST_FIELD_HID });

            // The migration of the new version.
            await adapter.run('removeField', { entity: 'provider', name: 'apiKey', bundle: 'masterdata' });
            // The delivered configuration of the new version, as bundleToEnsureOperations builds it.
            await adapter.run('ensureField', {
                name: 'apiKey', bundle: 'masterdata', fieldType: 'secret', label: 'API key', _hid: secretHid,
            });
            await adapter.ensureFieldInEntity({ entity: 'provider', key: 'apiKey', field: secretHid, bundle: 'masterdata' });

            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'provider.entity.yml'));
            expect(entity.fields).toEqual({ apiKey: secretHid });
            const fieldFiles = listYamlFiles(tmpDir).filter((file) => file.endsWith('.field.yml')).map((file) => readYaml<IConfigYaml>(file));
            expect(fieldFiles.map((field) => [field._hid, field.fieldType])).toEqual([[secretHid, 'secret']]);
        });


        // Same retry reasoning as removeEntity: the field being gone IS the end state.
        it('treats an already-absent field as done', async () => {
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product');

            await expect(
                adapter.run('removeField', {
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
            const field = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'title.field.yml'));
            expect(field.name).toBe('headline');
            expect(field.label).toBe('Headline');

            // Entity should reference with new key
            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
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

            const field = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'price.field.yml'));
            expect(field.fieldType).toBe('number');
            expect(field._hid).toMatch(hidPattern('Field__number'));
            expect(field._hid).not.toBe(TEST_FIELD_HID);

            // Entity should reference new HID
            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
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

            const field = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'price.field.yml'));
            expect(field.fieldType).toBe('string');
            expect(field._hid).toBe(TEST_FIELD_HID);
            const entity = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'product.entity.yml'));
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
                    defaultLabelPlacement: 'left',
                });
                const params = { name: 'myForm', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID, label: 'My Form' };

                expect(await adapter.changeKind('ensureForm', { ...params, defaultLabelPlacement: 'left' })).toBe('unchanged');
                expect(await adapter.changeKind('ensureForm', { ...params, defaultLabelPlacement: 'top' })).toBe('update');
                expect(await adapter.changeKind('ensureForm', { ...params, defaultLabelPlacement: null })).toBe('update');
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
                    ...params, defaultLabelPlacement: 'left', hideEmptyFields: true,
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
            });

            it('writes set keys and deletes cleared ones', async () => {
                await createBundle(tmpDir, 'masterdata');
                await createDisplay(tmpDir, 'masterdata', 'myDisplay', TEST_BUNDLE_HID, {
                    label: 'My Display',
                });
                const displayPath = Path.join(tmpDir, 'masterdata', 'myDisplay.display.yml');

                await adapter.run('ensureDisplay', { ...params, defaultLabelPlacement: 'left', hideEmptyFields: true });
                expect(readYaml<Record<string, unknown>>(displayPath)).toMatchObject({ defaultLabelPlacement: 'left', hideEmptyFields: true });

                await adapter.run('ensureDisplay', { ...params, defaultLabelPlacement: null, hideEmptyFields: null });
                const cleared = readYaml<Record<string, unknown>>(displayPath);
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

            const field = readYaml<IConfigYaml>(Path.join(tmpDir, 'masterdata', 'active.field.yml'));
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

            await adapter.run('ensureWorkflow', {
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

            await adapter.run('ensureWorkflow', {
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

            await adapter.run('removeWorkflow', { name: 'stockbooking', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID });

            const wf = readYaml<Record<string, unknown>>(Path.join(tmpDir, 'masterdata', 'workflows', 'stockbooking.workflow.yml'));
            expect(wf.deleted).toBe(true);
        });

        it('removeWorkflow throws when the config does not exist', async () => {
            await createBundle(tmpDir, 'masterdata');
            await expect(
                adapter.run('removeWorkflow', { name: 'ghost', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID }),
            ).rejects.toThrow(/not found/);
        });
    });


    describe('registered config types (through ConfigTypeRegistry)', () => {
        const registry = ConfigTypeRegistry.getInstance();
        const TIMELINE_HID = fixtureHid('Timeline', 'timeline');
        const TIMELINE = { name: 'feed', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID };

        /** A designer's timeline: create, a save that changes nothing, cleared and changed keys, delete, delete again. */
        const TIMELINE_STEPS: Array<[MigrationAction, IMigrationOperationParams]> = [
            ['ensureTimeline', {
                _hid: TIMELINE_HID, ...TIMELINE, label: 'Feed', description: 'Parcel events', target: TEST_ENTITY_HID,
                sources: { versions: true }, actions: [],
            }],
            ['ensureTimeline', { ...TIMELINE, label: 'Feed', description: 'Parcel events', target: TEST_ENTITY_HID, sources: { versions: true }, actions: [] }],
            ['ensureTimeline', { ...TIMELINE, label: 'Parcel feed', description: '', sources: { versions: true, comments: true } }],
            ['removeTimeline', TIMELINE],
            ['removeTimeline', { ...TIMELINE, name: 'ghost' }],
        ];

        /** The timeline yml after the steps' create, after their update (its cleared description gone), and after their remove. */
        const TIMELINE_HEAD = [`_hid: ${TIMELINE_HID}`, 'type: timeline', `bundle: ${TEST_BUNDLE_HID}`, 'name: feed'];
        const CREATED_YML = [
            ...TIMELINE_HEAD, 'label: Feed', 'description: Parcel events', `target: ${TEST_ENTITY_HID}`, 'sources:', '  versions: true', 'actions: []', '',
        ];
        const UPDATED_YML = [
            ...TIMELINE_HEAD, 'label: Parcel feed', `target: ${TEST_ENTITY_HID}`, 'sources:', '  versions: true', '  comments: true', 'actions: []', '',
        ];
        const REMOVED_YML = [...UPDATED_YML.slice(0, -1), 'deleted: true', ''];

        /**
         * Runs the timeline steps on a fresh tree through `run` and renders every change kind,
         * outcome and the file after each.
         */
        async function renderTimelineSteps(): Promise<string> {
            const root = await Fs.promises.mkdtemp(Path.join(os.tmpdir(), 'herp-config-adapter-registry-'));
            try {
                await createBundle(root, 'masterdata');
                const config = new ConfigMigrationAdapter(root);
                const lines: Array<string> = [];
                for (const [action, params] of TIMELINE_STEPS) {
                    lines.push(`${action} ${String(params.name)} — before: ${await config.changeKind(action, params)}`);
                    try {
                        await config.run(action, params);
                        lines.push('ok');
                    } catch (error) {
                        lines.push(`error: ${error instanceof Error ? error.message : String(error)}`);
                    }
                    lines.push(`after: ${await config.changeKind(action, params)}`);
                    lines.push(await Fs.promises.readFile(Path.join(root, 'masterdata', 'timelines', 'feed.timeline.yml'), 'utf-8'));
                }
                return lines.join('\n');
            } finally {
                await Fs.promises.rm(root, { recursive: true, force: true });
            }
        }

        afterEach(() => {
            registry.resetForTests();
        });


        it('supports a config type\'s ensure and remove only through its descriptor, the instructions without one', async () => {
            registry.resetForTests([]);
            expect(adapter.supports('ensureTimeline')).toBe(false);
            expect(adapter.supports('removeEntity')).toBe(false);
            expect(adapter.supports('ensureCounter')).toBe(false);
            expect(adapter.supports('renameEntity')).toBe(true);
            expect(adapter.supports('ensureFieldInEntity')).toBe(true);

            await expect(adapter.run('ensureTimeline', TIMELINE)).rejects.toThrow(
                'Adapter "config" claims to support "ensureTimeline" but has no implementation',
            );
            expect(Fs.existsSync(Path.join(tmpDir, 'masterdata'))).toBe(false);
        });


        it('writes the built-in timeline through run to its bytes, with its change kinds', async () => {
            expect(registry.get('timeline')).toBe(timelineConfigType);

            // Create, the no-op save, the update (a description cleared to '' deletes its key) and both removes.
            expect(await renderTimelineSteps()).toBe([
                'ensureTimeline feed — before: create', 'ok', 'after: unchanged', ...CREATED_YML,
                'ensureTimeline feed — before: unchanged', 'ok', 'after: unchanged', ...CREATED_YML,
                'ensureTimeline feed — before: update', 'ok', 'after: unchanged', ...UPDATED_YML,
                'removeTimeline feed — before: update', 'ok', 'after: update', ...REMOVED_YML,
                'removeTimeline ghost — before: update', 'error: Timeline "ghost" not found', 'after: update', ...REMOVED_YML,
            ].join('\n'));
        });


        it('supports, runs and classifies the built-in counter, a type only the registry knows', async () => {
            const ensureCounter = 'ensureCounter';
            const removeCounter = 'removeCounter';
            const counter = {
                _hid: fixtureHid('Counter', 'counter'), name: 'orderNumber', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID,
                label: 'Order number', period: 'week', start: 1,
            };
            const file = Path.join(tmpDir, 'masterdata', 'counters', 'orderNumber.counter.yml');
            await createBundle(tmpDir, 'masterdata');
            expect(registry.get('counter')).toBe(counterConfigType);

            expect(adapter.supports(ensureCounter)).toBe(true);
            expect(adapter.supports(removeCounter)).toBe(true);
            // Without the registry the answer would be the fallback "update".
            expect(await adapter.changeKind(ensureCounter, counter)).toBe('create');

            await adapter.run(ensureCounter, counter);
            expect(Fs.readFileSync(file, 'utf-8')).toBe([
                `_hid: ${counter._hid}`, 'type: counter', `bundle: ${TEST_BUNDLE_HID}`, 'name: orderNumber', 'label: Order number',
                'period: week', 'start: 1', '',
            ].join('\n'));
            expect(await adapter.changeKind(ensureCounter, counter)).toBe('unchanged');
            expect(await adapter.changeKind(ensureCounter, { ...counter, period: 'year' })).toBe('update');

            // A remove has no detector of its own: it claims work, as every remove without one does.
            expect(await adapter.changeKind(removeCounter, counter)).toBe('update');
            await adapter.run(removeCounter, counter);
            expect(readYaml<IConfigYaml>(file).deleted).toBe(true);

            registry.resetForTests([]);
            expect(adapter.supports(ensureCounter)).toBe(false);
            await expect(adapter.run(ensureCounter, counter)).rejects.toThrow(
                'Adapter "config" claims to support "ensureCounter" but has no implementation',
            );
        });


        it('runs and classifies a registered ensure through the descriptor, its remove keeping the switch\'s detector', async () => {
            const calls: Array<string> = [];
            const received: Array<IMigrationOperationParams> = [];
            /** Entity, its operations replaced by hooks that log what reaches them. */
            const entityProbe = defineConfigType({
                info: configTypeInfo('entity'),
                noun: 'entity', nounCapitalized: 'Entity',
                schema: async () => {
                    throw new Error('the adapter never loads a schema');
                },
                runtime: async () => ({ getById: () => undefined }),
                lifecycle: { slot: 'entity' },
                persistence: {
                    kind: 'migration', identity: ['name'], writeIdentifiers: ['name', 'type'], keys: [],
                    remove: 'unlink', changeKind: 'keys',
                    hooks: {
                        ensure: async (ctx, params) => {
                            calls.push(`ensure ${String(params.name)} in ${ctx.configurationsPath}`);
                            received.push(params);
                        },
                        remove: async (ctx, params) => {
                            calls.push(`remove ${String(params.name)} in ${ctx.configurationsPath}`);
                            received.push(params);
                        },
                        changeKind: async (ctx, params): Promise<ConfigChangeKind> => {
                            calls.push(`changeKind ${String(params.name)} in ${ctx.configurationsPath}`);
                            received.push(params);
                            return 'create';
                        },
                    },
                },
            });
            await createBundle(tmpDir, 'masterdata');
            await createEntity(tmpDir, 'masterdata', 'product');
            registry.resetForTests([entityProbe]);
            const product = { name: 'product', bundle: 'masterdata' };

            // The stored entity would make ensureEntity's own detector answer "update" or "unchanged".
            expect(await adapter.changeKind('ensureEntity', product)).toBe('create');
            // removeEntity keeps its detector: work while the entity is there, none once it is gone.
            expect(await adapter.changeKind('removeEntity', product)).toBe('update');
            expect(await adapter.changeKind('removeEntity', { ...product, name: 'ghost' })).toBe('unchanged');

            // What a migration file delivers: run hands it on as it came, the executor's _sourcePath included.
            const delivered = { ...product, bundleHid: TEST_BUNDLE_HID, _sourcePath: Path.join(tmpDir, 'masterdata', 'migrations', '0001__product.migration.yml') };
            await adapter.run('ensureEntity', delivered);
            await adapter.run('removeEntity', delivered);
            expect(calls).toEqual([`changeKind product in ${tmpDir}`, `ensure product in ${tmpDir}`, `remove product in ${tmpDir}`]);
            expect(received).toStrictEqual([product, delivered, delivered]);

            // The type's instructions are no registry operations: supported by name, never run here.
            expect(adapter.supports('renameEntity')).toBe(true);
            await expect(adapter.run('renameEntity', { from: 'product', to: 'article', bundle: 'masterdata' })).rejects.toThrow(
                'Adapter "config" claims to support "renameEntity" but has no implementation',
            );
        });


        it('refuses in run every action no registered type owns, in the executor\'s wording, and writes nothing', async () => {
            await createBundle(tmpDir, 'masterdata');
            registry.resetForTests([timelineConfigType]);
            const actions: Array<MigrationAction> = ['ensureView', 'removeView', 'setDefault', 'ensureTranslation', 'script'];

            for (const action of actions) {
                await expect(adapter.run(action, { name: 'parcels', bundle: 'masterdata' })).rejects.toThrow(
                    `Adapter "config" claims to support "${action}" but has no implementation`,
                );
            }
            expect(await Fs.promises.readdir(Path.join(tmpDir, 'masterdata'))).toEqual(['masterdata.bundle.yml']);
        });
    });


    describe('names that are no config names (configNames)', () => {
        const registry = ConfigTypeRegistry.getInstance();
        /** Out of the tree, into a folder below, a backslash and a leading dot. */
        const NON_NAMES = ['../../../escaped', 'sub/probe', 'sub\\probe', '.hidden'];
        let tree: string;
        let config: ConfigMigrationAdapter;

        /** Every file and folder below `directory`, folders ending in `/`, sorted. */
        async function entriesBelow(directory: string): Promise<Array<string>> {
            const entries: Array<string> = [];
            const walk = async (current: string): Promise<void> => {
                for (const entry of await Fs.promises.readdir(current, { withFileTypes: true })) {
                    const fullPath = Path.join(current, entry.name);
                    const relativePath = Path.relative(directory, fullPath);
                    if (entry.isDirectory()) {
                        entries.push(`${relativePath}/`);
                        await walk(fullPath);
                    } else {
                        entries.push(relativePath);
                    }
                }
            };
            await walk(directory);
            return entries.sort();
        }

        /** What a call did: `ok`, or its error message. */
        async function outcomeOf(call: () => Promise<void>): Promise<string> {
            try {
                await call();
                return 'ok';
            } catch (error) {
                return error instanceof Error ? error.message : String(error);
            }
        }

        /** The refusal of the value of `key`. */
        function refusal(key: string, value: string): string {
            return `${key} ${JSON.stringify(value)} is no config name: it becomes part of a file path, so it may hold letters, digits, "_" and "-" only`;
        }

        beforeEach(async () => {
            // The tree one folder down, so a write steered out of it still lands where entriesBelow looks.
            tree = Path.join(tmpDir, 'tree');
            await createBundle(tree, 'masterdata');
            await createEntity(tree, 'masterdata', 'product', TEST_BUNDLE_HID, { title: TEST_FIELD_HID });
            await createField(tree, 'masterdata', 'title');
            config = new ConfigMigrationAdapter(tree);
        });


        it('refuses the ensure and remove of every registered type whose bundle or document name is no config name, and writes nothing', async () => {
            const before = await entriesBelow(tmpDir);
            const outcomes: Array<string> = [];
            const refusals: Array<string> = [];
            for (const descriptor of registry.list()) {
                const nameParam = registry.nameParamOf(descriptor.type);
                if (!nameParam) {
                    continue; // not written through migrations
                }
                const typeName = `${descriptor.type.charAt(0).toUpperCase()}${descriptor.type.slice(1)}`;
                for (const action of [`ensure${typeName}`, `remove${typeName}`] as Array<MigrationAction>) {
                    for (const key of ['bundle', nameParam]) {
                        for (const nonName of NON_NAMES) {
                            const params = { [nameParam]: 'probe', label: 'Probe', fieldType: 'string', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID, [key]: nonName };
                            outcomes.push(`${action} ${key}: ${await outcomeOf(() => config.run(action, params))}`);
                            refusals.push(`${action} ${key}: ${refusal(key, nonName)}`);
                        }
                    }
                }
            }
            expect(outcomes).toEqual(refusals);
            expect(outcomes.length).toBeGreaterThan(0);
            expect(await entriesBelow(tmpDir)).toEqual(before);
        });


        it('refuses an entity or field instruction whose bundle, the name it creates or renames to, or the key it docks under is no config name, and writes nothing', async () => {
            const instructions: Array<[MigrationAction, IMigrationOperationParams, ReadonlyArray<string>]> = [
                ['createEntity', { name: 'article', bundle: 'masterdata' }, ['bundle', 'name']],
                ['renameEntity', { from: 'product', to: 'article', bundle: 'masterdata' }, ['bundle', 'to']],
                ['ensureFieldInEntity', { entity: 'product', key: 'heading', field: TEST_FIELD_HID, bundle: 'masterdata' }, ['bundle', 'key']],
                ['addField', { entity: 'product', name: 'subtitle', fieldType: 'string', bundle: 'masterdata' }, ['bundle', 'name']],
                ['renameField', { entity: 'product', from: 'title', to: 'heading', bundle: 'masterdata' }, ['bundle', 'to']],
                ['changeFieldType', { entity: 'product', name: 'title', from: 'string', to: 'number', bundle: 'masterdata' }, ['bundle']],
                ['setDefault', { entity: 'product', name: 'title', default: 'untitled', bundle: 'masterdata' }, ['bundle']],
            ];
            const methods: MigrationActionMethods = config;
            const before = await entriesBelow(tmpDir);
            const outcomes: Array<string> = [];
            const refusals: Array<string> = [];
            for (const [action, params, keys] of instructions) {
                const method = methods[action];
                if (!method) {
                    throw new Error(`ConfigMigrationAdapter has no method ${action}`);
                }
                for (const key of keys) {
                    for (const nonName of NON_NAMES) {
                        outcomes.push(`${action} ${key}: ${await outcomeOf(() => method.call(config, { ...params, [key]: nonName }))}`);
                        refusals.push(`${action} ${key}: ${refusal(key, nonName)}`);
                    }
                }
            }
            expect(outcomes).toEqual(refusals);
            expect(await entriesBelow(tmpDir)).toEqual(before);
        });


        // A docked field's key is the name its entity knows it by: removeField takes it out by that
        // `name`, which is refused when it is no config name. So a dock refuses what a remove would,
        // and a key it docks can be removed again.
        it('docks under a key exactly what removeField takes out by name', async () => {
            const before = await entriesBelow(tmpDir);
            const dock = (key: string) => outcomeOf(() => config.ensureFieldInEntity({ entity: 'product', key, field: TEST_FIELD_HID, bundle: 'masterdata' }));
            const remove = (name: string) => outcomeOf(() => config.run('removeField', { entity: 'product', name, bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID }));
            for (const nonName of NON_NAMES) {
                expect([await dock(nonName), await remove(nonName)]).toEqual([refusal('key', nonName), refusal('name', nonName)]);
            }
            expect(await entriesBelow(tmpDir)).toEqual(before);

            await createEntity(tree, 'masterdata', 'variant', TEST_BUNDLE_HID, {}, 'Entity.dddddddddddddddddddddddd');
            await config.ensureFieldInEntity({ entity: 'variant', key: 'sub_title-2', field: TEST_FIELD_HID, bundle: 'masterdata' });
            expect(readYaml<IConfigYaml>(Path.join(tree, 'masterdata', 'variant.entity.yml')).fields).toEqual({ 'sub_title-2': TEST_FIELD_HID });
            await config.run('removeField', { entity: 'variant', name: 'sub_title-2', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID });
            expect(readYaml<IConfigYaml>(Path.join(tree, 'masterdata', 'variant.entity.yml')).fields).toEqual({});
        });


        it('writes names of letters, digits, "_" and "-", the shape of every name the configurations hold', async () => {
            await config.run('ensureView', { name: 'list_all-2', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID, label: 'All' });
            await config.run('ensureTranslation', { language: 'de-CH', bundle: 'masterdata', bundleHid: TEST_BUNDLE_HID, strings: { Parcel: 'Paket' } });
            await config.run('ensureBundle', { name: 'masterdata-management', label: 'Management' });
            await config.createEntity({ name: 'form_addresses', bundle: 'masterdata' });
            await config.renameField({ entity: 'product', from: 'title', to: 'sub_title-2', bundle: 'masterdata' });

            expect((await entriesBelow(tree)).filter((entry) => !entry.endsWith('/'))).toEqual([
                'masterdata-management/masterdata-management.bundle.yml',
                'masterdata/entities/form_addresses.entity.yml',
                'masterdata/masterdata.bundle.yml',
                'masterdata/product.entity.yml',
                'masterdata/title.field.yml',
                'masterdata/translation.masterdata.de-CH.yml',
                'masterdata/views/list_all-2.view.yml',
            ]);
            expect(readYaml<IConfigYaml>(Path.join(tree, 'masterdata', 'product.entity.yml')).fields).toEqual({ 'sub_title-2': TEST_FIELD_HID });
        });
    });
});
