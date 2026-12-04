import { jest } from '@jest/globals';
import type { IAppInstallationData, ICounterState, IValues } from 'herp-types';
import * as Fs from 'node:fs';
import * as Os from 'node:os';
import * as Path from 'node:path';
import TestSetup from '../../../../test/TestSetup.js';
import FileAdapter from '../../../adapters/FileAdapter.js';
import MongoAdapter from '../../../adapters/MongoAdapter.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import { ensureConfig } from '../../configTypes/configTypeOperations.js';
import CounterService, { COUNTER_COLLECTION } from '../../counters/CounterService.js';
import { counterConfigType } from '../../counters/counter.configType.js';
import FieldSerial from '../../fields/fields/FieldSerial.js';
import MigrationService from '../../migrations/MigrationService.js';
import type AppService from '../AppService.js';
import { installationChecksum, type IAppInstallation } from '../package/consent.js';
import { reapplyConfiguration } from './reapplyConfiguration.js';
import { validateAppConfigurations } from './validateAppConfigurations.js';

/**
 * @file Integration of the state-aware counter check with the real CounterService, over an
 * in-memory Mongo and a configuration tree on disk. A counter drawn without any definition makes an
 * app that delivers that name fail before anything is written. The caller here is drift repair.
 * Nothing is applied, and the tree and the counter's state stay untouched. Once the delivering
 * bundle defines the name in the installation, the same delivery is accepted and applied. A
 * soft-deleted definition of the delivering bundle defines nothing. It is refused the same way, and
 * its file stays untouched. A number drawn for a record of another tenant counts too, because the
 * state holds no tenant. Counters are global.
 */

type Delivered = NonNullable<IAppInstallationData['configurations']>[number];

const BUNDLE_HID = 'Bundle.6ae27031470c23d100b02600';
const COUNTER_HID = 'Counter.6ae27032e67c5e10037cd410';
const OTHER_TENANT_HID = 'Tenant.6ae27032efdd9be2bb4a11b6';

const BUNDLE: Delivered = { _hid: BUNDLE_HID, type: 'bundle', name: 'pricing', label: 'Pricing' };

function counter(name: string): Delivered {
    return { _hid: COUNTER_HID, type: 'counter', bundle: BUNDLE_HID, name, label: name, period: 'year', start: 1000 };
}

describe('validateAppConfigurations — a counter that holds numbers without a definition (real counter state)', () => {
    const test = new TestSetup();
    const counters = CounterService.getInstance();
    const state = (name: string) => MongoAdapter.getInstance().getNativeDb()
        .collection<ICounterState>(COUNTER_COLLECTION).findOne({ _id: name });

    let root: string;
    let installed: jest.SpiedFunction<ConfigurationDAO['getAll']>;
    let applied: jest.SpiedFunction<MigrationService['applyConfigurationOperations']>;

    /** Every file below the configuration root with its content. */
    const tree = async (): Promise<Record<string, string>> => {
        const files = await Fs.promises.readdir(root, { recursive: true, withFileTypes: true });
        const entries = await Promise.all(files.filter((file) => file.isFile()).map(async (file) => {
            const path = Path.join(file.parentPath, file.name);
            return [Path.relative(root, path), await Fs.promises.readFile(path, 'utf8')] as const;
        }));
        return Object.fromEntries(entries);
    };

    /** The drift repair of an installed app delivering `configurations`, its package matching the consent. */
    const reapply = (configurations: Array<Delivered>) => {
        const data = { configurations } as unknown as IAppInstallation;
        const id = 'App.6ae270338c259e6c2df1b7ff';
        const app = { _hid: id, name: 'pricing.herp.app', values: { installed: true, installationChecksum: installationChecksum(data, '1.0.0'), version: '1.0.0' } };
        const service = {
            requireAppById: () => app,
            installedVersionOf: () => '1.0.0',
            readInstallation: async () => ({ data }),
            // The delivery context of the run lists the other apps: there are none.
            allApps: [],
        } as unknown as AppService;
        return reapplyConfiguration(service, id);
    };

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
    });

    beforeEach(async () => {
        root = await Fs.promises.mkdtemp(Path.join(Os.tmpdir(), 'herp-counter-state-'));
        await Fs.promises.mkdir(Path.join(root, 'pricing'));
        await Fs.promises.writeFile(Path.join(root, 'pricing', 'pricing.bundle.yml'), `_hid: ${BUNDLE_HID}\ntype: bundle\nname: pricing\nlabel: Pricing\n`);
        // The installation's live documents, read from the tree as ConfigurationDAO loads it: soft-deleted ones left out.
        installed = jest.spyOn(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async () => {
            const files = await FileAdapter.getInstance().readFilesInDirectory<IValues>(root, ['yml'], true);
            return files.map((file) => file.data).filter((data) => data?.type !== undefined && data.deleted !== true);
        });
        // Nothing reaches the real configuration directory: the apply only records its operations.
        applied = jest.spyOn(MigrationService.getInstance(), 'applyConfigurationOperations').mockResolvedValue(undefined);
    });

    afterEach(async () => {
        installed.mockRestore();
        applied.mockRestore();
        await Fs.promises.rm(root, { recursive: true, force: true });
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });


    it('refuses a delivery of a name drawn without a definition before anything is written, and accepts it once the bundle defines it', async () => {
        await counters.next('invoiceNumber');
        const stateBefore = await state('invoiceNumber');
        const treeBefore = await tree();

        await expect(reapply([BUNDLE, counter('invoiceNumber')])).rejects.toThrow(
            `counter "invoiceNumber" already holds state in this installation and bundle pricing (${BUNDLE_HID}) does not define it — `
            + 'if it belongs to this app, add pricing/counters/invoiceNumber.counter.yml to this installation\'s configuration and reload it; otherwise rename the app\'s counter',
        );
        expect(applied).not.toHaveBeenCalled();
        expect(await tree()).toEqual(treeBefore);
        expect(await state('invoiceNumber')).toEqual(stateBefore);

        // The way out the message names: the definition in the delivering bundle, at the named path.
        const ctx = { configurationsPath: root, fileAdapter: FileAdapter.getInstance() };
        await ensureConfig(ctx, counterConfigType, { name: 'invoiceNumber', bundle: 'pricing', bundleHid: BUNDLE_HID, _hid: COUNTER_HID });
        expect(Object.keys(await tree())).toContain(Path.join('pricing', 'counters', 'invoiceNumber.counter.yml'));

        await expect(reapply([BUNDLE, counter('invoiceNumber')])).resolves.toEqual({ reapplied: true });
        expect(applied).toHaveBeenCalledTimes(1);
        expect(applied.mock.calls[0][0].map((operation) => operation.action)).toContain('ensureCounter');
        expect(await state('invoiceNumber')).toEqual(stateBefore);
    });

    it('refuses a drawn name whose definition in the delivering bundle is soft-deleted, its file and state untouched', async () => {
        await Fs.promises.mkdir(Path.join(root, 'pricing', 'counters'));
        await Fs.promises.writeFile(
            Path.join(root, 'pricing', 'counters', 'invoiceNumber.counter.yml'),
            `_hid: ${COUNTER_HID}\ntype: counter\nbundle: ${BUNDLE_HID}\nname: invoiceNumber\nlabel: invoiceNumber\nperiod: month\ndeleted: true\n`,
        );
        await counters.set('invoiceNumber', 41);
        const stateBefore = await state('invoiceNumber');
        const treeBefore = await tree();

        await expect(reapply([BUNDLE, counter('invoiceNumber')])).rejects.toThrow(
            `counter "invoiceNumber" already holds state in this installation and bundle pricing (${BUNDLE_HID}) does not define it`,
        );
        expect(applied).not.toHaveBeenCalled();
        expect(await tree()).toEqual(treeBefore);
        expect(await state('invoiceNumber')).toEqual(stateBefore);
    });

    it('accepts a name without state, and refuses it from its first draw on', async () => {
        await expect(validateAppConfigurations([BUNDLE, counter('trackingNumber')], BUNDLE_HID)).resolves.toBeUndefined();

        await counters.next('trackingNumber');

        await expect(validateAppConfigurations([BUNDLE, counter('trackingNumber')], BUNDLE_HID)).rejects.toThrow('counter "trackingNumber" already holds state in this installation');
    });

    it('refuses a name drawn for a record of another tenant: the state is global, the check reads all of it', async () => {
        const serial = new FieldSerial({
            type: 'field', name: 'number', bundle: BUNDLE_HID, fieldType: 'serial', label: 'Number', format: 'R-{{index(receiptNumber)}}',
        });
        serial.setPath(['number']);
        const prepared = await serial.prepare({ values: { tenant: OTHER_TENANT_HID }, path: serial.path, allocateCounters: true });
        expect(prepared?.indices).toEqual({ receiptNumber: 1 });
        expect(await state('receiptNumber')).not.toHaveProperty('tenant');

        await expect(validateAppConfigurations([BUNDLE, counter('receiptNumber')], BUNDLE_HID)).rejects.toThrow('counter "receiptNumber" already holds state in this installation');
    });
});
