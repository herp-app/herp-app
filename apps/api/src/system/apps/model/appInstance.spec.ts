import type { IApp } from './App.js';
import { hasAppInstanceFields, mergeAppRecord, splitAppRecord } from './appInstance.js';

/**
 * The split is what lets a developer commit an app record without carrying their localhost
 * process to the live host, and pull it there without losing the managed container.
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
    const identifiers = { type: 'appInstance', bundle: record.bundle, name: record.name };

    const dev = { host: 'localhost', port: 6103 };
    const live = {
        host: 'integrator', port: 8080, managed: true, alias: 'integrator',
        image: 'registry.his/integrator:1.0.0', containerId: 'c1', containerStatus: 'running',
    };


    it('keeps identity and consent in the record and moves where the app runs into the instance', () => {
        const { record: committed, instance } = splitAppRecord({ ...record, ...live } as IApp);

        expect(committed).toStrictEqual(record);
        expect(instance).toStrictEqual({ ...identifiers, ...live });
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


    it('lays the instance over the record, and the instance wins', () => {
        // A record committed from a dev checkout still says localhost — the live host keeps its container.
        const merged = mergeAppRecord({ ...record, ...dev }, { ...identifiers, ...live });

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
