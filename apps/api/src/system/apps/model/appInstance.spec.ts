import { jest } from '@jest/globals';
import type { IApp } from './App.js';
import type { IValues } from '../../fields/BaseCollection.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import ConfigTypeRegistry from '../../configTypes/ConfigTypeRegistry.js';
import EventLogService from '../../eventLogs/EventLogService.js';
import { hasAppInstanceFields, mergeAppRecord, persistApp, splitAppRecord, untrustedInstanceKeys } from './appInstance.js';

/**
 * @file Specs for the split of an app record into the committed record and this installation's
 * instance document. The split is what lets a developer commit an app record without carrying their
 * localhost process to the live host, and pull it there without losing the managed container. The
 * instance is a BC: its hid, derived from the app's, is its first key, it names its app, a
 * stored hid or app that differs is reported and never trusted, and record and instance are written
 * through their config types' stores. The consented sidecars travel with the record, the sidecar
 * containers and the choice of optional sidecars stay with the instance. Two writes of one app land
 * in the order they were started, and a failed one does not stop the next. The icon stays with the
 * instance too, because it names an asset of this installation.
 */
describe('appInstance', () => {

    const record = {
        _hid: 'App.637cb3403a08a75b4489f798',
        type: 'app' as const,
        bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
        name: 'integrator.herp.app',
        label: 'Integrator',
        installed: true,
        installationChecksum: 'abc',
        installedVersion: '1.0.0',
        version: '1.0.0',
        endpoints: [{ task: { name: 'restart', title: 'Restart', path: '/restart' } }],
    };
    // AppInstance.<first 24 hex of sha256("herp:AppInstance\0" + record._hid)>, see appOwnedHid.spec.
    const INSTANCE_HID = 'AppInstance.6e8a56439fffa3f90c3f847b';
    const identifiers = { _hid: INSTANCE_HID, type: 'appInstance', bundle: record.bundle, name: record.name, app: record._hid };

    const dev = { host: 'localhost', port: 6103 };
    const live = {
        host: 'integrator', port: 8080, managed: true, alias: 'integrator',
        image: 'registry.example.com/integrator:1.0.0', containerId: 'c1', containerStatus: 'running',
    };


    it('keeps identity and consent in the record and moves where the app runs into the instance', () => {
        const { record: committed, instance } = splitAppRecord({ ...record, ...live } as IApp);

        expect(committed).toStrictEqual(record);
        expect(instance).toStrictEqual({ ...identifiers, ...live });
        // The order the yml is written in: the derived hid first, the app after the identifiers.
        expect(Object.keys(instance)).toEqual(['_hid', 'type', 'bundle', 'name', 'app', ...Object.keys(live)]);
    });


    it('keeps the consented sidecars in the record and the sidecar containers and choices in the instance', () => {
        const sidecars = [{ name: 'gotenberg', label: 'Gotenberg', image: 'gotenberg/gotenberg:8.12.0' }];
        const local = {
            sidecarsEnabled: { samba: true },
            sidecarContainers: [{ name: 'gotenberg', containerId: 'c2', containerStatus: 'running' }],
        };
        const { record: committed, instance } = splitAppRecord({ ...record, ...live, sidecars, volumes: [{ name: 'share' }], ...local } as IApp);

        expect(committed).toStrictEqual({ ...record, sidecars, volumes: [{ name: 'share' }] });
        expect(instance).toStrictEqual({ ...identifiers, ...live, ...local });
    });


    // The icon is the hid of an asset record in the database of this installation. In the record
    // that travels it would point at nothing on the next instance.
    it('keeps the icon in the instance, because its asset is content of this installation', () => {
        const icon = 'Content__system__assets.6a77a8c657b716282a5cba01';
        const { record: committed, instance } = splitAppRecord({ ...record, ...live, icon } as IApp);

        expect(committed).toStrictEqual(record);
        expect(instance).toStrictEqual({ ...identifiers, ...live, icon });
        // An icon a pulled record still carries moves over at the next load.
        expect(hasAppInstanceFields({ ...record, icon })).toBe(true);
        // The icon of this installation wins over the one a pulled record carries.
        expect(mergeAppRecord({ ...record, icon: 'Content__system__assets.6a77a8c657b716282a5cba02' }, { ...identifiers, icon }).icon).toBe(icon);
    });


    it('derives the instance hid from the app hid, the same on every split, and none for a record without a hid', () => {
        const first = splitAppRecord({ ...record, ...live } as IApp).instance;
        const again = splitAppRecord({ ...record, ...dev } as IApp).instance;
        const other = splitAppRecord({ ...record, _hid: 'App.6ae0c02db369e2a6951eec0b', ...live } as IApp).instance;

        expect(again._hid).toBe(first._hid);
        expect(other).toMatchObject({ _hid: 'AppInstance.676f6129a621895a03d3ae33', app: 'App.6ae0c02db369e2a6951eec0b' });
        const { _hid: _omitted, ...withoutHid } = record;
        expect(splitAppRecord({ ...withoutHid, ...live } as IApp).instance).toStrictEqual({ type: 'appInstance', bundle: record.bundle, name: record.name, ...live });
    });


    it('drops undefined values instead of writing them to either document', () => {
        const { record: committed, instance } = splitAppRecord({ ...record, host: undefined, icon: undefined } as unknown as IApp);

        expect(committed).toStrictEqual(record);
        expect(instance).toStrictEqual(identifiers);
    });


    it('soft-deletes the instance with the record', () => {
        const { instance } = splitAppRecord({ ...record, ...live, deleted: true } as IApp);

        expect(instance.deleted).toBe(true);
    });


    it('announces a persisted app under its hid, so a browser refreshes what the app delivers', async () => {
        const writes: Array<IValues> = [];
        const dao = ConfigurationDAO.getInstance();
        const set = dao.set;
        dao.set = (async (data: IValues) => { writes.push(data); }) as typeof dao.set;
        // Emitting builds an EventLog through the schema registry, which this unit spec never
        // boots — the announcement itself is what is under test, so the emit is recorded.
        const events = EventLogService.getInstance();
        const emit = events.emit;
        const seen: Array<Parameters<typeof emit>[0]> = [];
        events.emit = ((event: Parameters<typeof emit>[0]) => { seen.push(event); }) as typeof emit;
        try {
            await persistApp({ ...record, ...live } as IApp);
        } finally {
            dao.set = set;
            events.emit = emit;
        }

        expect(writes.map((entry) => entry.type)).toEqual(['app', 'appInstance']);
        expect(writes[1]).toStrictEqual({ ...identifiers, ...live });
        expect(seen).toEqual([{ source: ['app', record._hid], action: 'update', name: 'app:update', payload: { content: record._hid } }]);
    });


    // Both go through their descriptors' stores — a ConfigurationDAO.set into the one folder of both rows.
    it('writes the record through the app store and the instance through the appInstance store, into one folder', async () => {
        const directories: Array<[string, string | undefined]> = [];
        const records: Array<IValues> = [];
        const instances: Array<IValues> = [];
        const registry = ConfigTypeRegistry.getInstance();
        const writeRecord = jest.spyOn(registry.store('app'), 'write');
        const writeInstance = jest.spyOn(registry.store('appInstance'), 'write');
        const dao = ConfigurationDAO.getInstance();
        const set = jest.spyOn(dao, 'set').mockImplementation(async (data, options) => {
            directories.push([String(data.type), options?.directory]);
        });
        const emit = jest.spyOn(EventLogService.getInstance(), 'emit').mockImplementation(() => undefined);
        try {
            await persistApp({ ...record, ...live } as IApp);
            records.push(...writeRecord.mock.calls.map(([document]) => document));
            instances.push(...writeInstance.mock.calls.map(([document]) => document));
        } finally {
            writeRecord.mockRestore();
            writeInstance.mockRestore();
            set.mockRestore();
            emit.mockRestore();
        }

        expect(records).toEqual([record]);
        expect(instances).toEqual([{ ...identifiers, ...live }]);
        expect(directories).toEqual([['app', 'system/apps'], ['appInstance', 'system/apps']]);
    });


    // A registration and the end of an install can write the same app at the same time. The writes
    // land in the order they were started, so the older one never overwrites the newer one.
    it('writes the records of one app in the order they were persisted, also when the first is slow', async () => {
        const versions: Array<string> = [];
        let releaseFirst: () => void = () => undefined;
        const firstHeld = new Promise<void>((resolve) => { releaseFirst = resolve; });
        const dao = ConfigurationDAO.getInstance();
        const set = jest.spyOn(dao, 'set').mockImplementation(async (data) => {
            if (data.type === 'app' && data.version === 'older') {
                await firstHeld;
            }
            if (data.type === 'app') {
                versions.push(String(data.version));
            }
        });
        const emit = jest.spyOn(EventLogService.getInstance(), 'emit').mockImplementation(() => undefined);
        try {
            const first = persistApp({ ...record, version: 'older' } as IApp);
            const second = persistApp({ ...record, version: 'newer' } as IApp);
            await new Promise((resolve) => setTimeout(resolve, 10));
            releaseFirst();
            await Promise.all([first, second]);
        } finally {
            set.mockRestore();
            emit.mockRestore();
        }

        expect(versions).toEqual(['older', 'newer']);
    });


    // A failed write is the caller's to handle. The next write of the app still runs.
    it('runs the next write of an app after one that failed', async () => {
        const versions: Array<string> = [];
        const dao = ConfigurationDAO.getInstance();
        const set = jest.spyOn(dao, 'set').mockImplementation(async (data) => {
            if (data.type === 'app' && data.version === 'broken') {
                throw new Error('the disk is full');
            }
            if (data.type === 'app') {
                versions.push(String(data.version));
            }
        });
        const emit = jest.spyOn(EventLogService.getInstance(), 'emit').mockImplementation(() => undefined);
        try {
            await expect(persistApp({ ...record, version: 'broken' } as IApp)).rejects.toThrow('the disk is full');
            await persistApp({ ...record, version: 'next' } as IApp);
        } finally {
            set.mockRestore();
            emit.mockRestore();
        }

        expect(versions).toEqual(['next']);
    });


    it('names a stored instance hid or app that is not its app\'s, and nothing for one that is or has none', () => {
        expect(untrustedInstanceKeys({ ...identifiers, ...live }, record._hid)).toEqual([]);
        expect(untrustedInstanceKeys({ type: 'appInstance', bundle: record.bundle, name: record.name, ...live }, record._hid)).toEqual([]);
        expect(untrustedInstanceKeys(undefined, record._hid)).toEqual([]);

        expect(untrustedInstanceKeys({ ...identifiers, _hid: 'AppInstance.676f6129a621895a03d3ae33', app: 'App.6ae0c02db369e2a6951eec0b' }, record._hid)).toEqual([
            `The appInstance configuration of app "${record.name}" holds _hid AppInstance.676f6129a621895a03d3ae33, not ${INSTANCE_HID} — ignored, the next write of the app corrects it`,
            `The appInstance configuration of app "${record.name}" holds app App.6ae0c02db369e2a6951eec0b, not ${record._hid} — ignored, the next write of the app corrects it`,
        ]);
    });


    it('lays the instance over the record, and the instance wins', () => {
        // A record committed from a dev checkout still says localhost — the live host keeps its container.
        const merged = mergeAppRecord({ ...record, ...dev }, { ...identifiers, ...live });

        expect(merged).toStrictEqual({ ...record, ...live });
    });


    // The instance's own hid and app never reach the record: the record keeps the app's hid.
    it('takes nothing but the installation fields from the instance, its hid and app included', () => {
        const merged = mergeAppRecord(record, { ...identifiers, _hid: 'AppInstance.676f6129a621895a03d3ae33', app: 'App.6ae0c02db369e2a6951eec0b', ...live });

        expect(merged).toStrictEqual({ ...record, ...live });
    });


    it('leaves a record alone when there is no instance', () => {
        expect(mergeAppRecord(record, undefined)).toStrictEqual(record);
    });


    it('tells a record from before the split by the installation fields it still carries', () => {
        expect(hasAppInstanceFields({ ...record, ...dev })).toBe(true);
        expect(hasAppInstanceFields(record)).toBe(false);
        expect(hasAppInstanceFields({ ...record, host: undefined })).toBe(false);
    });
});
