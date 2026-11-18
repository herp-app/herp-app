import * as Fs from 'fs';
import * as Path from 'path';
import * as os from 'os';
import * as yaml from 'js-yaml';
import type { IMigrationOperationParams } from 'herp-types';
import ConfigMigrationAdapter from '../migrations/ConfigMigrationAdapter.js';

/**
 * @file Specs of the widget type keys herp-ui added to fieldWidgetType.configType.ts: an app
 * delivery writes the label placement default and the own-empty-state flag, a change is detected,
 * and a cleared key is deleted from the yml.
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


describe('fieldWidgetType presentation keys', () => {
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


    it('writes, detects and deletes the label placement default and the own-empty-state flag', async () => {
        await adapter.run('ensureFieldWidgetType', priceType({ labelPlacement: 'left', ownEmptyState: true }));
        expect(readYaml<Record<string, unknown>>(filePath())).toMatchObject({ labelPlacement: 'left', ownEmptyState: true });

        expect(await adapter.changeKind('ensureFieldWidgetType', priceType({ labelPlacement: 'left', ownEmptyState: true }))).toBe('unchanged');
        expect(await adapter.changeKind('ensureFieldWidgetType', priceType({ labelPlacement: 'inherit' }))).toBe('update');
        expect(await adapter.changeKind('ensureFieldWidgetType', priceType({ ownEmptyState: null }))).toBe('update');

        await adapter.run('ensureFieldWidgetType', priceType({ labelPlacement: 'inherit', ownEmptyState: null }));
        const updated = readYaml<Record<string, unknown>>(filePath());
        expect(updated.labelPlacement).toBe('inherit');
        expect(updated).not.toHaveProperty('ownEmptyState');

        await adapter.run('ensureFieldWidgetType', priceType({ labelPlacement: null }));
        expect(readYaml<Record<string, unknown>>(filePath())).not.toHaveProperty('labelPlacement');
        expect(await adapter.changeKind('ensureFieldWidgetType', priceType({ labelPlacement: null, ownEmptyState: null }))).toBe('unchanged');
    });
});
