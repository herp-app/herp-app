import * as Fs from 'fs';
import * as Path from 'path';
import * as os from 'os';
import * as yaml from 'js-yaml';
import type { IMigrationOperationParams } from 'herp-types';
import ConfigMigrationAdapter from '../ConfigMigrationAdapter.js';

/**
 * @file Specs of the widget type migration operations: an app delivery writes every delivered
 * key (incl. label placement and the own-empty-state flag), changes are detected, cleared keys
 * are deleted from the yml, and the document can be removed.
 */

const BUNDLE_HID = 'Bundle.b00000000000000000000001';
const TYPE_HID = 'FieldWidgetType.aa0000000000000000000010';
const APP_HID = 'App.aa0000000000000000000001';

function readYaml<T>(filePath: string): T {
    return yaml.load(Fs.readFileSync(filePath, 'utf-8')) as T;
}

/** The ensure params an app delivery produces for one widget type (bundle already resolved). */
function priceType(overrides: Record<string, unknown> = {}): IMigrationOperationParams {
    return {
        _hid: TYPE_HID,
        bundle: 'testbundle',
        bundleHid: BUNDLE_HID,
        name: 'priceInput',
        label: 'Price',
        widgetType: 'input',
        forFieldsOf: 'Field__document',
        source: { app: APP_HID, entry: 'widgets/price.js', export: 'priceInput' },
        ...overrides,
    } as IMigrationOperationParams;
}


describe('fieldWidgetType operations', () => {
    let tmpDir: string;
    let adapter: ConfigMigrationAdapter;
    const filePath = () => Path.join(tmpDir, 'testbundle', 'fieldWidgetTypes', 'priceInput.fieldWidgetType.yml');

    beforeEach(async () => {
        tmpDir = await Fs.promises.mkdtemp(Path.join(os.tmpdir(), 'herp-widget-type-'));
        await Fs.promises.mkdir(Path.join(tmpDir, 'testbundle'), { recursive: true });
        await Fs.promises.writeFile(
            Path.join(tmpDir, 'testbundle', 'testbundle.bundle.yml'),
            yaml.dump({ _hid: BUNDLE_HID, type: 'bundle', name: 'testbundle', label: 'Test Bundle' }),
        );
        adapter = new ConfigMigrationAdapter(tmpDir);
    });

    afterEach(async () => {
        await Fs.promises.rm(tmpDir, { recursive: true, force: true });
    });


    it('creates the document under fieldWidgetTypes/ with every delivered key', async () => {
        expect(await adapter.changeKind('ensureFieldWidgetType', priceType())).toBe('create');

        await adapter.ensureFieldWidgetType(priceType({ multiple: true, description: 'Price of a position' }));

        const written = readYaml<Record<string, unknown>>(filePath());
        expect(written).toEqual({
            _hid: TYPE_HID,
            type: 'fieldWidgetType',
            bundle: BUNDLE_HID,
            name: 'priceInput',
            label: 'Price',
            description: 'Price of a position',
            widgetType: 'input',
            forFieldsOf: 'Field__document',
            multiple: true,
            source: { app: APP_HID, entry: 'widgets/price.js', export: 'priceInput' },
        });
    });


    it('detects a changed source as an update and an identical delivery as unchanged', async () => {
        await adapter.ensureFieldWidgetType(priceType());

        expect(await adapter.changeKind('ensureFieldWidgetType', priceType())).toBe('unchanged');
        const moved = priceType({ source: { app: APP_HID, entry: 'widgets/price-v2.js', export: 'priceInput' } });
        expect(await adapter.changeKind('ensureFieldWidgetType', moved)).toBe('update');

        await adapter.ensureFieldWidgetType(moved);
        expect(readYaml<{ source: { entry: string } }>(filePath()).source.entry).toBe('widgets/price-v2.js');
    });


    it('deletes a yml key when its value is cleared, and reports that as unchanged afterwards', async () => {
        await adapter.ensureFieldWidgetType(priceType({ description: 'to be cleared' }));

        await adapter.ensureFieldWidgetType(priceType({ description: null, source: null }));

        const written = readYaml<Record<string, unknown>>(filePath());
        expect(written).not.toHaveProperty('description');
        expect(written).not.toHaveProperty('source');
        expect(await adapter.changeKind('ensureFieldWidgetType', priceType({ description: null, source: null }))).toBe('unchanged');
    });


    it('writes, detects and deletes the label placement default and the own-empty-state flag', async () => {
        await adapter.ensureFieldWidgetType(priceType({ labelPlacement: 'left', ownEmptyState: true }));
        expect(readYaml<Record<string, unknown>>(filePath())).toMatchObject({ labelPlacement: 'left', ownEmptyState: true });

        expect(await adapter.changeKind('ensureFieldWidgetType', priceType({ labelPlacement: 'left', ownEmptyState: true }))).toBe('unchanged');
        expect(await adapter.changeKind('ensureFieldWidgetType', priceType({ labelPlacement: 'inherit' }))).toBe('update');
        expect(await adapter.changeKind('ensureFieldWidgetType', priceType({ ownEmptyState: null }))).toBe('update');

        await adapter.ensureFieldWidgetType(priceType({ labelPlacement: 'inherit', ownEmptyState: null }));
        const updated = readYaml<Record<string, unknown>>(filePath());
        expect(updated.labelPlacement).toBe('inherit');
        expect(updated).not.toHaveProperty('ownEmptyState');

        await adapter.ensureFieldWidgetType(priceType({ labelPlacement: null }));
        expect(readYaml<Record<string, unknown>>(filePath())).not.toHaveProperty('labelPlacement');
        expect(await adapter.changeKind('ensureFieldWidgetType', priceType({ labelPlacement: null, ownEmptyState: null }))).toBe('unchanged');
    });


    it('removes the document', async () => {
        await adapter.ensureFieldWidgetType(priceType());
        await adapter.removeFieldWidgetType({ bundle: 'testbundle', bundleHid: BUNDLE_HID, name: 'priceInput' } as IMigrationOperationParams);
        expect(Fs.existsSync(filePath())).toBe(false);
        await expect(adapter.removeFieldWidgetType({ bundle: 'testbundle', bundleHid: BUNDLE_HID, name: 'priceInput' } as IMigrationOperationParams))
            .rejects.toThrow(/not found/);
    });
});
