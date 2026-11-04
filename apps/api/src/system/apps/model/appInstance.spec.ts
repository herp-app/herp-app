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
 * localhost process to the live host, and pull it there without losing the managed container. Since
 * B8a the instance is a BC: its hid, derived from the app's, is its first key, it names its app, a
 * stored hid or app that differs is reported and never trusted, and record and instance are written
 * through their config types' stores.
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
        image: 'registry.his/integrator:1.0.0', containerId: 'c1', containerStatus: 'running',
    };


    it('keeps identity and consent in the record and moves where the app runs into the instance', () => {
        const { record: committed, instance } = splitAppRecord({ ...record, ...live } as IApp);

        expect(committed).toStrictEqual(record);
        expect(instance).toStrictEqual({ ...identifiers, ...live });
        // The order the yml is written in: the derived hid first, the app after the identifiers.
        expect(Object.keys(instance)).toEqual(['_hid', 'type', 'bundle', 'name', 'app', ...Object.keys(live)]);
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
