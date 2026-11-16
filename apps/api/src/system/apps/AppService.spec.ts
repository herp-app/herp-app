import _ from 'lodash';
import ConfigurationGenerator from '../../../test/ConfigurationGenerator.js';
import { isolateAppService, setupApps } from '../../../test/appsHarness.js';
import App, { type IApp } from './model/App.js';
import AppSchema from './model/AppSchema.js';
import ConfigurationDAO from '../configurations/ConfigurationDAO.js';
import AppService from './AppService.js';
import type { IValues } from '../fields/BaseCollection.js';
import { appOwnedHid } from './model/appOwnedHid.js';
import nconf from 'nconf';
import CoreUpdateService from '../coreUpdate/CoreUpdateService.js';

/**
 * @file Spec of the app registry: loading the records and their instance documents, looking an
 * instance up by its derived hid, finding the app of an app user, and the run lock: one run per
 * app at a time.
 */

/**
 * The service itself: the list of apps it owns, and how it answers for them.
 *
 * Everything it *does* — installing, updating, adding, reconciling, steering containers — lives in
 * its own file now, and so do those tests. What is left here is the registry: what the core knows
 * about the apps, and that reading it does not lose anything.
 */
describe('AppService', () => {

    isolateAppService();

    const app1: IApp = ConfigurationGenerator.apps.app();
    const app2: IApp = {
        ...ConfigurationGenerator.apps.app(),
        host: '127.0.0.1:9002',
        version: 'v2.0.2.1.04.14-Pandemic-Edition',
        installed: true,
    };

    const test = setupApps([app1, app2]);

    it('smoke test', () => {
        expect(AppService.getInstance()).toBeInstanceOf(AppService);
    });

    it('should load all apps', async () => {
        // Arrange
        const appService = AppService.getInstance();

        // Act
        await appService.init();

        // Assert
        expect(appService.getApps().data).toHaveLength(2);
        expect(appService.getApps().data[0]).toBeInstanceOf(App);
        expect(appService.getApps().data[0].name).toEqual(app1.name);
    });

    it('should load all apps and update configs without miss the _hid', async () => {
        // Arrange
        let myApp = [_.cloneDeep(app1), _.cloneDeep(app2)];
        delete myApp[0]._hid;
        delete myApp[1]._hid;

        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => myApp);
        const appService = AppService.getInstance();

        // Act
        await appService.init();

        // Assert
        expect(appService.getApps().data).toHaveLength(2);
        expect(appService.getApps().data[0]).toBeInstanceOf(App);
        expect(appService.getApps().data[0].label).toEqual(app1.label);
        // Two apps, each persisted as record + instance.
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(4);
        // An instance written at load carries the hid derived from its app's, and its app.
        const instances = test.mocks.ConfigurationDAO.set.mock.calls.map(([data]) => data as IValues).filter((data) => data.type === 'appInstance');
        expect(instances.map((instance) => [instance._hid, instance.app])).toEqual(
            appService.getApps().data.map((app) => [appOwnedHid('AppInstance', app._hid.toString()), app._hid.toString()]),
        );
    });


    // The instance document is a BC whose hid is derived from its app's. It is computed over
    // the apps as loaded, built through AppInstanceSchema from the record in memory.
    it('looks an app\'s instance up by the hid derived from the app\'s', async () => {
        const appService = AppService.getInstance();
        await appService.init();
        const [first, second] = appService.getApps().data;
        const hid = appOwnedHid('AppInstance', first._hid.toString());

        const instance = appService.getAppInstanceByHid(hid);
        expect(instance?.schema.name).toBe('AppInstance');
        expect(instance?.values).toStrictEqual({
            _hid: hid, type: 'appInstance', bundle: first.values.bundle, name: first.name, app: first._hid.toString(), host: app1.host, port: app1.port,
        });
        expect(appService.getAppInstanceByHid(appOwnedHid('AppInstance', second._hid.toString()))?.values.host).toBe(app2.host);
        expect(appService.getAppInstanceByHid(first._hid.toString())).toBeUndefined();
        expect(appService.getAppInstanceByHid(hid.toLowerCase())).toBeUndefined();
        expect(appService.getAppInstanceByHid(appOwnedHid('AppSettings', first._hid.toString()))).toBeUndefined();
    });


    // The load writes only in two cases. The schema completes the record, or the record still
    // carries installation fields. An older instance yml without hid and app is left as it is. It
    // gets both keys at the app's next write. A stored hid that is not the derived one is never
    // trusted, and the load logs it.
    it('writes nothing at load for a clean record and its instance, whatever hid the instance holds', async () => {
        const record = _.omit(app1, ['host', 'port', 'endpoints']) as IApp;
        const olderInstance: IValues = { type: 'appInstance', bundle: app1.bundle, name: app1.name, host: app1.host, port: app1.port };
        const foreignHid = appOwnedHid('AppInstance', app2._hid.toString());
        const cases: Array<[IValues, Array<string>]> = [
            [olderInstance, []],
            [{ ...olderInstance, _hid: foreignHid, app: app2._hid }, [`holds _hid ${foreignHid}, not ${appOwnedHid('AppInstance', String(app1._hid))}`, `holds app ${String(app2._hid)}, not ${String(app1._hid)}`]],
        ];
        for (const [instance, logged] of cases) {
            // The load reads the records, then the instances: once each, so later tests read their own.
            const stored = async (type: string): Promise<Array<IValues>> => (type === 'app' ? [record] : type === 'appInstance' ? [instance] : []);
            test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(stored).mockImplementationOnce(stored);
            test.mocks.ConfigurationDAO.set.mockClear();
            const appService = AppService.getInstance();
            const warnings: Array<string> = [];
            test.spy(console, 'warn').mockImplementation((...args: Array<unknown>) => {
                warnings.push(args.map(String).join(' '));
            });
            const consoleLogging: unknown = nconf.get('server:consoleLogging');
            nconf.set('server:consoleLogging', true);

            try {
                await appService.init();
            } finally {
                nconf.set('server:consoleLogging', consoleLogging);
            }

            expect(warnings.filter((warning) => warning.includes('appInstance configuration'))).toEqual(logged.map((part) => expect.stringContaining(part)));
            expect(test.mocks.ConfigurationDAO.set).not.toHaveBeenCalled();
            expect(appService.getAppInstanceByHid(appOwnedHid('AppInstance', String(app1._hid)))?.values).toMatchObject({ app: app1._hid, host: app1.host, port: app1.port });
            expect(appService.getAppInstanceByHid(foreignHid)).toBeUndefined();
        }
    });

    // The installation names an app's user `<name>@herp.app`, exactly. A second user under the
    // same address in other letters, or a second record under the name, must not be taken for it.
    it('finds the app of an app user by the exact address, and none when the name is not unique', async () => {
        const appService = AppService.getInstance();
        await appService.init();
        const app = appService.getApps().data[0];

        expect(appService.findAppOfUserEmail(`${app.name}@herp.app`)).toBe(app);
        expect(appService.findAppOfUserEmail(`${app.name.toUpperCase()}@HERP.APP`)).toBeUndefined();

        const twin = new AppSchema().build({ ...ConfigurationGenerator.apps.app(), name: app.name });
        appService.allApps.push(twin);
        expect(appService.findAppOfUserEmail(`${app.name}@herp.app`)).toBeUndefined();
    });

    /**
     * One install, update, uninstall or container action runs per app at a time. A second one is
     * refused, and none starts while the core itself is updated.
     */
    describe('the run lock of an app', () => {
        const loaded = async (): Promise<{ service: AppService; first: string; second: string }> => {
            const service = AppService.getInstance();
            await service.init();
            const [first, second] = service.getApps().data.map((app) => app._hid.toString());
            return { service, first, second };
        };

        /** Work that runs until `finish` is called. */
        const pendingWork = (): { work: () => Promise<string>; finish: () => void } => {
            let finish: () => void = () => undefined;
            const done = new Promise<void>((resolve) => { finish = resolve; });
            return { work: async () => { await done; return 'done'; }, finish };
        };

        it('runs the work, gives its result back and holds the lock only while it runs', async () => {
            const { service, first } = await loaded();
            const { work, finish } = pendingWork();

            const running = service.exclusively(first, work);

            expect(service.isRunning(first)).toBe(true);
            expect(service.hasActiveRuns()).toBe(true);
            finish();
            await expect(running).resolves.toBe('done');
            expect(service.isRunning(first)).toBe(false);
            expect(service.hasActiveRuns()).toBe(false);
        });

        it('refuses a second run of the same app, but lets another app run', async () => {
            const { service, first, second } = await loaded();
            const { work, finish } = pendingWork();
            const running = service.exclusively(first, work);

            await expect(service.exclusively(first, async () => 'second')).rejects.toThrow('already running');
            await expect(service.exclusively(second, async () => 'other app')).resolves.toBe('other app');

            finish();
            await running;
        });

        it('gives the lock back when the work fails', async () => {
            const { service, first } = await loaded();

            await expect(service.exclusively(first, async () => { throw new Error('broke'); })).rejects.toThrow('broke');

            expect(service.isRunning(first)).toBe(false);
            await expect(service.exclusively(first, async () => 'again')).resolves.toBe('again');
        });

        it('starts no run while the core itself is updated', async () => {
            const { service, first } = await loaded();
            test.spy(CoreUpdateService.getInstance(), 'isUpdateRunning').mockReturnValue(true);
            let ran = false;

            await expect(service.exclusively(first, async () => { ran = true; })).rejects.toThrow('A core update is running');

            expect(ran).toBe(false);
            expect(service.isRunning(first)).toBe(false);
        });

        it('refuses an app it does not know', async () => {
            const { service } = await loaded();

            await expect(service.exclusively('App.unknown', async () => 'never')).rejects.toThrow('not yet registered');
        });
    });
});
