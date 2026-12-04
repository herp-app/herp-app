import { jest } from '@jest/globals';
import _ from 'lodash';
import * as Fs from 'fs';
import * as Os from 'os';
import * as Path from 'path';
import nconf from 'nconf';
import Axios from 'axios';
import * as yaml from 'js-yaml';
import type { IAppFile } from 'herp-types/app';
import { contentTypeOf, isHidOfType } from 'herp-types';
import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import ContentGenerator from '../../../../test/ContentGenerator.js';
import {
    APP_HID, IMAGE, WORKDIR, addApp, deployedRecord, installedApp, isolateAppService, packageImage,
    registerOnCandidate, registration, setupApps, trackerStub, useAppDataPath, useFakeRuntime,
    stubInstallUsers, watchAppStates, writeCredentialsFile,
} from '../../../../test/appsHarness.js';
import type { IApp } from '../model/App.js';
import FakeContainerRuntime from '../../../../test/FakeContainerRuntime.js';
import AppService, { type IAppInstallation } from '../AppService.js';
import AppError from '../AppError.js';
import ContainerRuntimeService from '../runtime/ContainerRuntimeService.js';
import NoneContainerRuntime from '../runtime/NoneContainerRuntime.js';
import AssetService from '../../assets/AssetService.js';
import AssetTypeService from '../../assetTypes/AssetTypeService.js';
import ContentService from '../../content/ContentService.js';
import UserService from '../../user/UserService.js';
import type User from '../../user/User.js';
import MigrationService from '../../migrations/MigrationService.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import AppResolver from '../../../resolvers/AppResolver.js';
import NodeTypeService from '../../workflows/engine/NodeTypeService.js';
import AppInstallDocumentService from '../live/AppInstallDocument.js';
import { useMemorySecrets } from '../../../../test/memorySecretStore.js';
import { performInstall } from './performInstall.js';

/**
 * @file Installing an app: the operator's consent turning into everything the app is given — the
 * settings schema its package declares among it — and the order that makes it safe. The container
 * is the last step, so an install that fails halfway has never let the app's own code run; a
 * delivery the validation refuses, such as one naming a bundle or a document by something that is
 * no config name, writes nothing at all. The record says installed, with its settings schema,
 * before the app gets its credentials and before its container starts, so the app can read its
 * settings at its first boot. This mark stays in memory, the disk gets it only with the finished
 * install. A failed credentials or container step takes it back, removes the app container and
 * revokes the access of the app user. A reconcile keeps the record as it was, with its access. The
 * grant to act as the user is recorded only from the
 * package the operator reviewed. A finished install tells the browser with `app:state`. A failed
 * one does not, unless it failed after its container started. An external app gets no sidecars on
 * its record, because the core runs nothing for it. A failed step is named in the live run document
 * with its message, the secret of the new api key goes to the secret store, and the icon asset
 * follows the app user and the record.
 */
describe('installing an app', () => {

    isolateAppService();

    /** The two seeded records the external-app tests below install against. */
    const app1: IApp = ConfigurationGenerator.apps.app();
    const app2: IApp = {
        ...ConfigurationGenerator.apps.app(),
        host: '127.0.0.1:9002',
        version: 'v2.0.2.1.04.14-Pandemic-Edition',
        installed: true,
    };

    const test = setupApps([app1, app2]);
    const getRuntime = useFakeRuntime();
    const getDataPath = useAppDataPath();

    let runtime: FakeContainerRuntime;
    let dataPath: string;
    beforeEach(() => {
        runtime = getRuntime();
        dataPath = getDataPath();
    });

    stubInstallUsers(test);
    const appStates = watchAppStates();

    const packaged = (manifest: Record<string, unknown> = {}, folders: Record<string, Array<IAppFile>> = {}, image = IMAGE) =>
        packageImage(runtime, manifest, folders, image);

    /** The connection the install handed the app, as it lies in the mounted folder. */
    const writtenConnection = (): Record<string, unknown> => {
        const file = Path.join(dataPath, 'shipping-svc', 'configuration', 'config.json');
        const written = JSON.parse(Fs.readFileSync(file, 'utf8')) as {
            app: { connection: Record<string, unknown> };
        };
        return written.app.connection;
    };

    // The image holds a package before every test — an add that reads nothing has nothing to write.
    beforeEach(() => {
        packaged();
    });

    /** Add the app and install it, the way an operator does. */
    const install = async (): Promise<{ app: AppService; id: string }> => {
        // Not packaged again: a test that re-states the manifest must keep what it stated.
        const { app, id } = await addApp(runtime, { package: false });
        await app.getInstallInfo(id);
        await app.installApp(id);
        return { app, id };
    };

    it('runs no container before the operator has installed it', async () => {
        const app = AppService.getInstance();
        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
        await app.awaitProvisioning(provisioningId);

        expect(runtime.calls.map((call) => call.op)).not.toContain('run');

        const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;
        await app.getInstallInfo(added._hid.toString());

        // Even reviewing it starts nothing — that is the difference from asking an app.
        expect(runtime.calls.map((call) => call.op)).not.toContain('run');
    });

    it('starts the container as the last step of the installation', async () => {
        const { app, id } = await install();

        expect(runtime.calls.map((call) => call.op)).toContain('run');
        expect(app.getAppById(id).values).toMatchObject({
            installed: true,
            installedVersion: '1.0.0',
            containerStatus: 'running',
        });
    });

    it('announces the finished install with app:state, once', async () => {
        const { id } = await install();

        expect(appStates()).toEqual([id]);
    });

    it('announces nothing when the container of an install fails to start', async () => {
        const { app, id } = await addApp(runtime, { package: false });
        await app.getInstallInfo(id);
        runtime.run = async () => { throw new AppError('runtimeError', 'no disk left'); };

        await expect(app.installApp(id)).rejects.toThrow('no disk left');

        expect(appStates()).toEqual([]);
    });

    // The container already runs when the record fails, so open pages must hear of it.
    it('announces an install that failed after its container started', async () => {
        const { app, id } = await addApp(runtime, { package: false });
        await app.getInstallInfo(id);
        test.spy(app, 'recordVersion').mockImplementation(async () => { throw new Error('the disk is full'); });

        await expect(app.installApp(id)).rejects.toThrow('the disk is full');

        expect(appStates()).toEqual([id]);
    });

    // The ask to act as the user is shown in the review and consented to with the rest of the
    // package: the record takes the grant from exactly that package, and from nothing else.
    it('records the grant to act as the user the reviewed package asks for', async () => {
        packaged({ actAsUser: true });
        const { app, id } = await addApp(runtime, { package: false });

        const review = await app.getInstallInfo(id);
        expect(review.actAsUser).toBe(true);
        await app.installApp(id);

        expect(app.getAppById(id).values).toMatchObject({ installed: true, actAsUser: true });
    });

    // The public api is consented to with the package like the ask to act as the user; the record
    // keeps the prefix the reviewed package asked for.
    it('records the public api prefix the reviewed package asks for', async () => {
        packaged({ publicApi: { prefix: 'shop' } });
        const { app, id } = await addApp(runtime, { package: false });

        const review = await app.getInstallInfo(id);
        expect(review.publicApi).toEqual({ prefix: 'shop' });
        await app.installApp(id);

        expect(app.getAppById(id).values).toMatchObject({ installed: true, publicApiPrefix: 'shop' });
    });

    // One prefix routes to one app: an install that asks for a prefix another installed app holds
    // is refused before it writes anything.
    it('refuses a public api prefix another installed app already holds', async () => {
        const service = AppService.getInstance();
        const holder = await installedApp(runtime, { name: 'webshop-svc', image: 'registry.example/webshop-svc:1.0.0', manifest: { hid: 'App.6af31904518a828c47050284' }, service });
        service.getAppById(holder.id).values.publicApiPrefix = 'shop';
        packaged({ publicApi: { prefix: 'shop' } });
        const { app, id } = await addApp(runtime, { package: false, service });
        await app.getInstallInfo(id);

        await expect(app.installApp(id)).rejects.toThrow(/"shop" is already used/);
        expect(app.getAppById(id).values.installed).not.toBe(true);
    });

    it('records no grant for a package that does not ask to act as the user', async () => {
        const { app, id } = await install();

        expect(app.getAppById(id).values.installed).toBe(true);
        expect(app.getAppById(id).values.actAsUser).toBeUndefined();
    });

    // An app cannot slip the ask in after the operator looked: the package then no longer hashes
    // to the consent, and nothing is installed.
    it('refuses a package that asks to act as the user only after the review', async () => {
        const { app, id } = await addApp(runtime, { package: false });
        await app.getInstallInfo(id);
        packaged({ actAsUser: true });

        await expect(app.installApp(id)).rejects.toMatchObject({ status: 'invalidChecksum' });
        expect(app.getAppById(id).values.installed).not.toBe(true);
        expect(app.getAppById(id).values.actAsUser).toBeUndefined();
    });

    // The settings schema is the package's word: the added app has none yet, the installation
    // puts the one its manifest declares on the record.
    it('puts the package\'s settings schema on the record with the installation', async () => {
        packaged({ settings: { fields: { url: { fieldType: 'string', label: 'Gotenberg URL' } } } });
        const { app, id } = await addApp(runtime, { package: false });
        expect(app.getAppById(id).values.settingsSchema).toBeUndefined();

        await app.getInstallInfo(id);
        await app.installApp(id);

        expect(app.getAppById(id).values).toMatchObject({
            installed: true,
            settingsSchema: { fields: { url: { name: 'url', label: 'Gotenberg URL', fieldType: 'string' } } },
        });
    });

    /**
     * The record says installed before the app runs. An app that reads its settings in its first
     * boot must not get a 401, so `installed` and the settings schema are on the record before the
     * container starts. A failed start takes them back, so a failed install is never marked
     * installed.
     */
    describe('the record before the first boot', () => {
        const SETTINGS = { fields: { share: { fieldType: 'string', defaultValue: 'files' } } };

        // Each getInstance of this spec makes a new service. The self settings route has to reach
        // the one service that runs the install, so a test that reads through it shares it.
        const isolatedGetInstance = AppService.getInstance;
        const shareService = (service: AppService): void => {
            AppService.getInstance = () => service;
        };
        afterEach(() => {
            AppService.getInstance = isolatedGetInstance;
        });
        // No settings saved yet: a read gives the defaults of the schema.
        beforeEach(() => {
            test.spy(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async () => []);
        });

        /** The user of an app as the self settings route meets it: the app address and the user type app. */
        const appUserOf = (name: string): User => ({
            _hid: new HerpId('Content__system__users'),
            email: `${name}@herp.app`,
            values: { userType: ['app'] },
        } as unknown as User);

        /** The app record as it was written to disk the last time, or undefined when it never was. */
        const recordOnDisk = (): Record<string, unknown> | undefined => test.mocks.ConfigurationDAO.set.mock.calls
            .map(([data]) => data as Record<string, unknown>)
            .filter((data) => data.type === 'app' && data.name === 'shipping-svc')
            .pop();

        /** The access of the app user is taken away, as the uninstall does it. */
        const watchRevoke = () => test.spy(UserService.getInstance(), 'revokeAppUserAccess').mockImplementation(async () => 1);

        /** The record as it is when the container of the app starts, read in the fake run. */
        const recordAtRun = (app: AppService, id: string): { values?: IApp } => {
            const seen: { values?: IApp } = {};
            const originalRun = runtime.run.bind(runtime);
            runtime.run = async (spec) => {
                if (spec.name === 'shipping-svc') {
                    seen.values = { ...app.getAppById(id).values };
                }
                return originalRun(spec);
            };
            return seen;
        };

        it('marks the app installed, with its settings schema, before its container runs', async () => {
            packaged({ settings: SETTINGS });
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            const atRun = recordAtRun(app, id);

            await app.installApp(id);

            expect(atRun.values).toMatchObject({
                installed: true,
                installedVersion: '1.0.0',
                settingsSchema: { fields: { share: { name: 'share', fieldType: 'string' } } },
            });
            // The container itself is written only after it runs.
            expect(atRun.values?.containerId).toBeUndefined();
        });

        // A core that dies while the app boots must not come back with a record that says installed
        // but has no container, no sidecars and no completed version. So the mark is only in memory
        // until the install has finished, also when the app registers in between.
        it('writes the mark to disk only when the install has finished', async () => {
            packaged({ settings: SETTINGS });
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            let onDiskWhileBooting: Record<string, unknown> | undefined;
            const originalRun = runtime.run.bind(runtime);
            runtime.run = async (spec) => {
                const info = await originalRun(spec);
                if (spec.name === 'shipping-svc') {
                    await app.registerApp({ ...registration('ignored'), version: '1.0.0' }, 'shipping-svc@herp.app');
                    onDiskWhileBooting = recordOnDisk();
                }
                return info;
            };

            await app.installApp(id);

            expect(onDiskWhileBooting).toBeDefined();
            expect(onDiskWhileBooting?.installed).toBeFalsy();
            expect(onDiskWhileBooting?.installedVersion).toBeUndefined();
            expect(onDiskWhileBooting?.settingsSchema).toBeUndefined();
            expect(recordOnDisk()).toMatchObject({ installed: true, installedVersion: '1.0.0' });
        });

        it('lets the app read its own settings while it boots the first time', async () => {
            packaged({ settings: SETTINGS });
            const appUser = appUserOf('shipping-svc');
            test.spy(UserService.getInstance(), 'getUserByEmail').mockImplementation(async () => appUser);
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            shareService(app);
            let atBoot: unknown;
            const originalRun = runtime.run.bind(runtime);
            runtime.run = async (spec) => {
                if (spec.name === 'shipping-svc') {
                    atBoot = await AppResolver.getInstance().getOwnSettings(appUser, { kind: 'apiKey' });
                }
                return originalRun(spec);
            };

            await app.installApp(id);

            expect(atBoot).toEqual({ values: { share: 'files' } });
        });

        it('takes the mark back when the container does not start', async () => {
            packaged({ settings: SETTINGS, actAsUser: true });
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            runtime.run = async () => { throw new AppError('runtimeError', 'no disk left'); };

            await expect(app.installApp(id)).rejects.toThrow('no disk left');

            const values = app.getAppById(id).values;
            expect(values.installed).toBeFalsy();
            expect(values.installedVersion).toBeUndefined();
            expect(values.settingsSchema).toBeUndefined();
            expect(values.actAsUser).toBeUndefined();
        });

        it('takes the mark back when the credentials cannot be written', async () => {
            packaged({ settings: SETTINGS, actAsUser: true, publicApi: { prefix: 'shop' } });
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            const revoke = watchRevoke();
            // A file where the folder of the app has to go, so the credentials cannot be written.
            Fs.writeFileSync(Path.join(dataPath, 'shipping-svc'), 'in the way');

            await expect(app.installApp(id)).rejects.toThrow();

            const values = app.getAppById(id).values;
            expect(values.installed).toBeFalsy();
            expect(values.installedVersion).toBeUndefined();
            expect(values.settingsSchema).toBeUndefined();
            expect(values.actAsUser).toBeUndefined();
            expect(values.publicApiPrefix).toBeUndefined();
            expect(runtime.calls.map((call) => call.op)).not.toContain('run');
            // The api key of this attempt is nobody's now.
            expect(revoke).toHaveBeenCalledWith('shipping-svc@herp.app');
        });

        // Setting the node types back is a step of its own. When it fails, the log says that, and
        // not that the record still says installed.
        it('logs node types it could not set back, and still takes the mark back', async () => {
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            runtime.run = async () => { throw new AppError('runtimeError', 'no disk left'); };
            const nodeTypes = jest.spyOn(NodeTypeService.getInstance(), 'registerAppNodeTypes').mockImplementation(() => {
                throw new Error('the palette is broken');
            });
            const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log');
            let messages: Array<string> = [];
            try {
                await expect(app.installApp(id)).rejects.toThrow('no disk left');
                messages = log.mock.calls.map(([entry]) => entry.message);
            } finally {
                nodeTypes.mockRestore();
                log.mockRestore();
            }

            expect(app.getAppById(id).values.installed).toBeFalsy();
            expect(messages.some((message) => message.includes('the palette is broken'))).toBe(true);
            expect(messages.some((message) => message.includes('could not be set back'))).toBe(false);
        });

        // A sidecar that starts after the app waits for the registration of the app. When it then
        // fails, the app container already ran, but the install still failed.
        it('takes the mark back when a required sidecar fails after the app registered', async () => {
            packaged({
                settings: SETTINGS,
                sidecars: [{ name: 'share', label: 'Share', image: 'registry.example/share:1.0.0', required: true, startAfterApp: true }],
            });
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            const originalRun = runtime.run.bind(runtime);
            runtime.run = async (spec) => {
                if (spec.name === 'shipping-svc-share') {
                    throw new AppError('runtimeError', 'the share does not start');
                }
                const info = await originalRun(spec);
                // The app signs its first registration with the key it was handed, like the SDK does.
                void app.registerApp({ ...registration('ignored'), version: '1.0.0' }, 'shipping-svc@herp.app');
                return info;
            };

            const revoke = watchRevoke();

            await expect(app.installApp(id)).rejects.toThrow('the share does not start');

            const values = app.getAppById(id).values;
            expect(values.installed).toBeFalsy();
            expect(values.installedVersion).toBeUndefined();
            expect(values.settingsSchema).toBeUndefined();
            // The app container ran and booted as installed. It must not keep running with live
            // credentials while the record says not installed.
            await expect(runtime.inspect('shipping-svc')).rejects.toThrow('No such container');
            expect(revoke).toHaveBeenCalledWith('shipping-svc@herp.app');
            expect(recordOnDisk()?.installed).toBeFalsy();
        });

        // The record says installed while the app boots, so its first registration has to be signed
        // with its own key. The SDK signs it with the key the install wrote. Unsigned, it is refused.
        it('asks the first registration of the app for its own key', async () => {
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            let unsigned: unknown;
            const originalRun = runtime.run.bind(runtime);
            runtime.run = async (spec) => {
                unsigned = await app.registerApp({ ...registration('ignored'), version: '1.0.0' }).catch((error: unknown) => error);
                return originalRun(spec);
            };

            await app.installApp(id);

            expect(unsigned instanceof AppError ? unsigned.status : 'registered').toBe('unauthorized');
        });

        // A reconcile installs a record that already says installed. A failed run leaves it as it
        // was, it does not mark it as not installed.
        it('leaves a reconciled record as it was when its container does not start', async () => {
            const { app, id } = await deployedRecord(runtime);
            // Values the mark of this package would change: it asks for neither of them. So a lost
            // rollback shows up here.
            const record = app.getAppById(id);
            record.values.actAsUser = true;
            record.values.publicApiPrefix = 'old-prefix';
            const before = { ...record.values };
            let markAtRun: { actAsUser?: unknown; publicApiPrefix?: unknown } = {};
            runtime.run = async () => {
                const atRun = app.getAppById(id).values;
                markAtRun = { actAsUser: atRun.actAsUser, publicApiPrefix: atRun.publicApiPrefix };
                throw new AppError('runtimeError', 'no disk left');
            };
            const revoke = watchRevoke();

            await expect(performInstall(app, id, true)).rejects.toThrow('no disk left');

            // The mark was on the record while the container started.
            expect(markAtRun).toEqual({ actAsUser: undefined, publicApiPrefix: undefined });
            const values = app.getAppById(id).values;
            expect(values.installed).toBe(true);
            expect(values.installedVersion).toBe(before.installedVersion);
            expect(values.settingsSchema).toEqual(before.settingsSchema);
            expect(values.actAsUser).toBe(true);
            expect(values.publicApiPrefix).toBe('old-prefix');
            // The record still says installed, so the access of the app stays.
            expect(revoke).not.toHaveBeenCalled();
        });

        // An app the core does not run gets its credentials over http and may read its settings
        // as soon as it has them.
        it('marks an external app installed before it hands over the credentials', async () => {
            const appUser = appUserOf(app1.name);
            test.spy(UserService.getInstance(), 'getUserByEmail').mockImplementation(async () => appUser);
            let atHandOver: unknown;
            test.spy(Axios, 'get').mockImplementation(async () => ({ data: { configurations: [], permissions: [] } }));
            test.spy(Axios, 'post').mockImplementation(async () => {
                atHandOver = await AppResolver.getInstance().getOwnSettings(appUser, { kind: 'apiKey' });
                return null;
            });
            const service = AppService.getInstance();
            await service.init();
            shareService(service);
            const id = app1._hid.toString();
            await service.getInstallInfo(id);

            await service.installApp(id);

            expect(atHandOver).toEqual({ values: {} });
        });

        // The grant is part of the mark, so the app may act as the user from its first boot on.
        it('carries the grant to act as the user on the record before its container runs', async () => {
            packaged({ actAsUser: true });
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            const atRun = recordAtRun(app, id);

            await app.installApp(id);

            expect(atRun.values?.actAsUser).toBe(true);
        });

        // A hold that stayed would keep every later write of the record on the old values.
        it('holds nothing back after a finished install, a later write reaches the disk', async () => {
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            await app.installApp(id);

            await app.writeApp(app.getAppById(id), { label: 'Shipping two' });

            expect(recordOnDisk()).toMatchObject({ label: 'Shipping two', installed: true, installedVersion: '1.0.0' });
        });

        // The mark may already be on the record when setting it fails.
        it('takes the mark back and holds nothing when the mark cannot be set', async () => {
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            const setMark = app.holdInstallMark.bind(app);
            jest.spyOn(app, 'holdInstallMark').mockImplementation((record, mark) => {
                setMark(record, mark);
                throw new Error('the record cannot be built');
            });

            await expect(app.installApp(id)).rejects.toThrow('the record cannot be built');

            const values = app.getAppById(id).values;
            expect(values.installed).toBeFalsy();
            expect(values.installedVersion).toBeUndefined();
            expect(runtime.calls.map((call) => call.op)).not.toContain('run');
            // No hold stays: a later write reaches the disk with its new values.
            await app.writeApp(app.getAppById(id), { installedVersion: '9.9.9' });
            expect(recordOnDisk()).toMatchObject({ installedVersion: '9.9.9' });
        });

        // The node types read the apps from the shared service, and skip an app that is not installed.
        it('offers the workflow nodes of the app as soon as the install has finished', async () => {
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            await app.writeApp(app.getAppById(id), { endpoints: [{ node: { path: '/label' } }] });
            shareService(app);
            const nodeId = 'workflow/app/shipping-svc/label';
            NodeTypeService.getInstance().registerAppNodeTypes();
            expect(NodeTypeService.getInstance().has(nodeId)).toBe(false);

            try {
                await app.installApp(id);

                expect(NodeTypeService.getInstance().has(nodeId)).toBe(true);
            } finally {
                // The node type must not stay for the next test.
                AppService.getInstance = isolatedGetInstance;
                NodeTypeService.getInstance().registerAppNodeTypes();
            }
        });
    });

    // The app reads its credentials from the folder its container mounts. It is not
    // running yet, so they have to be there before it starts, in the shape its SDK reads.
    it('writes the credentials where the app will look for them', async () => {
        await install();

        expect(writtenConnection().apiKey).toBeTruthy();
        expect(writtenConnection().apiSecret).toBeTruthy();
    });

    // The app calls the api over the container network, never the public address, so
    // that traffic can be denied a route out. It only knows where that is if it is told.
    it('writes the internal api address alongside them', async () => {
        nconf.set('containerRuntime', {
            provider: 'docker',
            appDataPath: dataPath,
            apiAddress: 'http://herp-api:5050',
        });

        await install();

        expect(writtenConnection()).toMatchObject({ host: 'http://herp-api', port: 5050 });
    });

    // Without configuration the api's own container hostname is the best it can do, and
    // docker's embedded DNS resolves it within a user-defined network.
    it('falls back to its own hostname when no address is configured', async () => {
        await install();

        expect(writtenConnection().host).toBe(`http://${Os.hostname()}`);
    });

    // The folder outlives the container and is the operator's to edit. An install adds to it.
    it('keeps what the operator put in the file', async () => {
        const directory = Path.join(dataPath, 'shipping-svc', 'configuration');
        Fs.mkdirSync(directory, { recursive: true });
        Fs.writeFileSync(
            Path.join(directory, 'config.json'),
            JSON.stringify({ app: { server: { port: 7000 }, connection: { routePrefix: '/api' } } }),
        );

        await install();

        expect(writtenConnection().routePrefix).toBe('/api');
    });

    // The credentials folder is bind-mounted where the image works — mount it elsewhere and
    // the app writes into a layer that is thrown away with the next container.
    it('mounts that folder where the image works', async () => {
        const { app, id } = await install();

        const containerId = String(app.getAppById(id).values.containerId);
        const mount = runtime.getContainer(containerId)?.spec.configMount;
        expect(mount?.containerPath).toBe(`${WORKDIR}/configuration`);
        expect(mount?.hostPath).toBe(Path.join(dataPath, 'shipping-svc', 'configuration'));
    });

    // An app may keep its configuration wherever it likes as long as it says so, and the
    // core mounts there — the two must agree or the app reads an empty folder.
    it('mounts where the manifest says the app keeps its configuration', async () => {
        runtime.imageFiles.set(IMAGE, new Map([[`${WORKDIR}/manifest.yml`, [{
            name: 'manifest.yml',
            content: yaml.dump({
                name: 'shipping-svc',
                label: 'Shipping',
                hid: 'App.5e464570b8bb5fe826744444',
                bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                version: '1.0.0',
                paths: { configuration: 'var/instance' },
            }),
        }]]]));

        const { app, id } = await install();

        expect(app.getAppById(id).values.configurationPath).toBe(`${WORKDIR}/var/instance`);
        const containerId = String(app.getAppById(id).values.containerId);
        expect(runtime.getContainer(containerId)?.spec.configMount?.containerPath).toBe(`${WORKDIR}/var/instance`);
    });

    // The escape hatch for an image that keeps its configuration somewhere other than where
    // it works. It wins over the image — which is also why nothing sets it by default: a
    // leftover value here would silently mount every app's folder in the wrong place.
    it('lets a configured mount path win over the image', async () => {
        nconf.set('containerRuntime', {
            provider: 'docker',
            appDataPath: dataPath,
            configMountPath: '/app/configuration',
        });

        const { app, id } = await install();

        const containerId = String(app.getAppById(id).values.containerId);
        expect(runtime.getContainer(containerId)?.spec.configMount?.containerPath).toBe('/app/configuration');
    });

    // Release notes say what changed from one version to the next. A first install has no version
    // before it, so its review shows none. They belong to the review of an update.
    it('shows no release notes in the review of an install', async () => {
        const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
        packaged({}, {
            releases: [
                { name: '1.0.0.md', content: '# First version\n\n![shot](assets/shot.png)' },
                { name: 'assets/shot.png', content: png.toString('base64'), encoding: 'base64' },
            ],
        });
        const app = AppService.getInstance();
        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
        await app.awaitProvisioning(provisioningId);
        const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;

        const info = await app.getInstallInfo(added._hid.toString());

        expect(info.releaseNotes).toEqual([]);
        expect(info.releaseImages).toEqual([]);
        // The notes are no part of what the operator agrees to, so they are not in the answer at all.
        expect(info).not.toHaveProperty('releases');
    });

    // The icon travels with the package, becomes an Image asset at install, lands on the
    // record and as the app user's avatar — one face everywhere.
    it('stores a shipped icon as an asset, on the record and as the user avatar', async () => {
        const app = AppService.getInstance();
        runtime.imageFiles.set(IMAGE, new Map([
            [`${WORKDIR}/manifest.yml`, [{
                name: 'manifest.yml',
                content: yaml.dump({
                    name: 'shipping-svc',
                    label: 'Shipping',
                    hid: 'App.5e464570b8bb5fe826744444',
                    bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                    version: '1.0.0',
                }),
            }]],
            [`${WORKDIR}/icon.svg`, [{
                name: 'icon.svg',
                content: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>',
            }]],
        ]));
        // Real asset-type gate, mocked blob store — the disk half has no place in a unit test.
        const storeBlob = test.spy(AssetService.getInstance(), 'storeBlob').mockImplementation(
            async () => ({ key: 'blob-key', size: 42, mimeType: 'image/svg+xml', checksum: 'blob-key' }),
        );
        // The default tenant the asset is filed under.
        test.mocks.MongoAdapter.findDocuments.mockImplementation(
            async (collection: string) => collection === 'system__tenants'
                ? [{ _hid: 'Content__system__tenants.5e46457051e6aab371ec9999' }]
                : [],
        );

        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
        await app.awaitProvisioning(provisioningId);
        const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;
        const id = added._hid.toString();

        await app.getInstallInfo(id);
        await app.installApp(id);

        expect(storeBlob).toHaveBeenCalledTimes(1);
        const iconHid = String(app.getAppById(id).values.icon);
        expect(isHidOfType(iconHid, contentTypeOf('system', 'assets'))).toBe(true);

        const createdUser = test.mocks.UserService.createUser.mock.calls[0][0] as { avatar?: string };
        expect(createdUser.avatar).toBe(iconHid);

        storeBlob.mockRestore();
    });

    // A failed install has stored the asset but never reached the record write at the end —
    // the leftover user's avatar is the surviving reference, and the retry anchors its
    // dedupe on it instead of minting a duplicate record for the same bytes.
    it('reuses the icon asset a failed attempt left on the app user', async () => {
        const app = AppService.getInstance();
        runtime.imageFiles.set(IMAGE, new Map([
            [`${WORKDIR}/manifest.yml`, [{
                name: 'manifest.yml',
                content: yaml.dump({
                    name: 'shipping-svc',
                    label: 'Shipping',
                    hid: 'App.5e464570b8bb5fe826744444',
                    bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                    version: '1.0.0',
                }),
            }]],
            [`${WORKDIR}/icon.svg`, [{
                name: 'icon.svg',
                content: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>',
            }]],
        ]));
        test.spy(AssetService.getInstance(), 'storeBlob').mockImplementation(
            async () => ({ key: 'blob-key', size: 42, mimeType: 'image/svg+xml', checksum: 'blob-key' }),
        );
        test.mocks.MongoAdapter.findDocuments.mockImplementation(
            async (collection: string) => collection === 'system__tenants'
                ? [{ _hid: 'Content__system__tenants.5e46457051e6aab371ec9999' }]
                : [],
        );

        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
        await app.awaitProvisioning(provisioningId);
        const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;
        const id = added._hid.toString();
        await app.getInstallInfo(id);

        // The first attempt dies at the container, after asset and user exist.
        const originalRun = runtime.run.bind(runtime);
        let failNextRun = true;
        runtime.run = async (spec) => {
            if (failNextRun) {
                failNextRun = false;
                throw new AppError('runtimeError', 'no disk left');
            }
            return originalRun(spec);
        };
        await expect(app.installApp(id)).rejects.toThrow('no disk left');
        const iconHid = String((test.mocks.UserService.createUser.mock.calls[0][0] as { avatar?: string }).avatar);
        expect(app.getAppById(id).values.icon).toBeUndefined();

        // The retry adopts the user — and with it the asset its avatar still references.
        // The anchor is accepted only because the asset was created BY this very user;
        // an admin-linked library asset would be left alone.
        const reuseUserHid = 'Content__system__users.5e46457051e6aab371ec0055';
        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
        const readUser = test.spy(UserService.getInstance(), 'getUserByEmail').mockImplementation(
            async () => ({ _hid: new HerpId(reuseUserHid), values: { userType: ['app'], avatar: iconHid } } as unknown as User),
        );
        const roleRefresh = test.spy(UserService.getInstance(), 'setAppRolePermissions').mockImplementation(async () => true);
        const readRecorded = test.spy(ContentService.getInstance(), 'getByHerpId').mockImplementation(
            async () => ({ values: {
                blob: { key: 'blob-key' },
                filename: 'icon.svg',
                createdBy: reuseUserHid,
            } } as unknown as Awaited<ReturnType<ContentService['getByHerpId']>>),
        );

        await app.getInstallInfo(id);
        await app.installApp(id);

        expect(String(app.getAppById(id).values.icon)).toBe(iconHid);
        const assetCreates = test.mocks.MongoAdapter.createDocument.mock.calls
            .filter((call) => String(call[0]).endsWith('__assets'));
        expect(assetCreates).toHaveLength(1);

        countUsers.mockRestore();
        readUser.mockRestore();
        roleRefresh.mockRestore();
        readRecorded.mockRestore();
        test.mocks.AssetService.storeBlob.mockRestore();
    });

    // A record that came by git can name an icon asset of another instance. The avatar of the
    // app user that is already here is the icon of this instance, so the icon is stored over it.
    it('stores the icon over the avatar asset when the recorded one is not on this instance', async () => {
        const app = AppService.getInstance();
        runtime.imageFiles.set(IMAGE, new Map([
            [`${WORKDIR}/manifest.yml`, [{
                name: 'manifest.yml',
                content: yaml.dump({
                    name: 'shipping-svc',
                    label: 'Shipping',
                    hid: 'App.5e464570b8bb5fe826744445',
                    bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                    version: '1.0.0',
                }),
            }]],
            [`${WORKDIR}/icon.svg`, [{
                name: 'icon.svg',
                content: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="2" height="2"/></svg>',
            }]],
        ]));
        test.spy(AssetService.getInstance(), 'storeBlob').mockImplementation(
            async () => ({ key: 'blob-key', size: 42, mimeType: 'image/svg+xml', checksum: 'blob-key' }),
        );

        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
        await app.awaitProvisioning(provisioningId);
        const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;
        const id = added._hid.toString();

        const foreignHid = 'Content__system__assets.5e46457051e6aab371ec0020';
        const avatarHid = 'Content__system__assets.5e46457051e6aab371ec0021';
        const userHid = 'Content__system__users.5e46457051e6aab371ec0056';
        app.getAppById(id).values.icon = foreignHid;
        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
        const readUser = test.spy(UserService.getInstance(), 'getUserByEmail').mockImplementation(
            async () => ({ _hid: new HerpId(userHid), values: { userType: ['app'], avatar: avatarHid } } as unknown as User),
        );
        const roleRefresh = test.spy(UserService.getInstance(), 'setAppRolePermissions').mockImplementation(async () => true);
        const readAsset = test.spy(ContentService.getInstance(), 'getByHerpId').mockImplementation(async (hid) => {
            if (hid.toString() !== avatarHid) {
                throw new Error('not found');
            }
            return { values: { blob: { key: 'blob-key' }, filename: 'icon.svg', createdBy: userHid } } as unknown as Awaited<ReturnType<ContentService['getByHerpId']>>;
        });

        await app.getInstallInfo(id);
        await app.installApp(id);

        expect(String(app.getAppById(id).values.icon)).toBe(avatarHid);
        const assetCreates = test.mocks.MongoAdapter.createDocument.mock.calls
            .filter((call) => String(call[0]).endsWith('__assets'));
        expect(assetCreates).toHaveLength(0);

        countUsers.mockRestore();
        readUser.mockRestore();
        roleRefresh.mockRestore();
        readAsset.mockRestore();
        test.mocks.AssetService.storeBlob.mockRestore();
    });

    // A failed installation leaves the app user behind — installed was never written,
    // so the operator simply tries again, and the retry must reuse that user instead of
    // duplicating it (a duplicate breaks every later update's user check for good).
    it('retries a failed installation without duplicating the app user', async () => {
        const app = AppService.getInstance();
        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
        await app.awaitProvisioning(provisioningId);
        const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;
        const id = added._hid.toString();
        await app.getInstallInfo(id);

        // The first attempt dies at the very end, after the user step already ran.
        const originalRun = runtime.run.bind(runtime);
        let failNextRun = true;
        runtime.run = async (spec) => {
            if (failNextRun) {
                failNextRun = false;
                throw new AppError('runtimeError', 'no disk left');
            }
            return originalRun(spec);
        };
        await expect(app.installApp(id)).rejects.toThrow('no disk left');
        expect(test.mocks.UserService.createUser).toHaveBeenCalledTimes(1);
        expect(app.getAppById(id).values.installed).toBeFalsy();

        // The retry finds the user from the first attempt and keeps it.
        test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
        test.spy(UserService.getInstance(), 'getUserByEmail').mockImplementation(
            async () => ({ _hid: new HerpId('Content__system__users'), values: { userType: ['app'] } } as unknown as User),
        );
        const roleRefresh = test.spy(UserService.getInstance(), 'setAppRolePermissions').mockImplementation(async () => true);

        await app.getInstallInfo(id);
        const handedOver = await app.installApp(id);

        expect(test.mocks.UserService.createUser).toHaveBeenCalledTimes(1);
        expect(app.getAppById(id).values.installed).toBe(true);
        // The three promises of the reuse branch, pinned: role refreshed, fresh api key
        // pair handed over, and no password — the key pair is the credential.
        expect(roleRefresh).toHaveBeenCalledWith('shipping-svc@herp.app', []);
        expect(handedOver).toMatchObject({ installed: true, password: '' });
        expect(String(handedOver.apiKey)).toBeTruthy();
        expect(String(handedOver.apiSecret)).toBeTruthy();
    });

    // The email is derived from the manifest name — attacker-chosen — and herp.app is a
    // real domain: a staff account under that address is never the install's to adopt.
    it('refuses to adopt a non-app user carrying the app address', async () => {
        const app = AppService.getInstance();
        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
        await app.awaitProvisioning(provisioningId);
        const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;
        const id = added._hid.toString();
        await app.getInstallInfo(id);

        test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
        test.spy(UserService.getInstance(), 'getUserByEmail').mockImplementation(
            async () => ({ _hid: new HerpId('Content__system__users'), values: { userType: ['person'] } } as unknown as User),
        );

        await expect(app.installApp(id)).rejects.toThrow(/belongs to a regular user/);
        expect(app.getAppById(id).values.installed).toBeFalsy();
    });

    // Duplicates from installs older than the reuse logic: creating a third user would
    // bury the problem — the install names the cleanup instead.
    it('refuses to install over duplicate app users', async () => {
        const app = AppService.getInstance();
        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
        await app.awaitProvisioning(provisioningId);
        const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;
        const id = added._hid.toString();
        await app.getInstallInfo(id);

        test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 2);

        await expect(app.installApp(id)).rejects.toThrow(/2 users with the address/);
        expect(test.mocks.UserService.createUser).not.toHaveBeenCalled();
    });

    // The operator may add an app under a different alias than the manifest's name.
    // Everything that has to agree — container name, its network alias, the recorded host,
    // the credentials folder and its mount — then follows the *alias*: the record's host is
    // what the core calls, and docker's DNS resolves the container name.
    it('runs the container under the alias the operator chose, not the manifest name', async () => {
        const app = AppService.getInstance();
        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-two' });
        await app.awaitProvisioning(provisioningId);

        const added = app.getApps().data.find((entry) => entry.values.alias === 'shipping-two')!;
        expect(added).toBeDefined();
        expect(added.values.host).toBe('shipping-two');
        const id = added._hid.toString();

        await app.getInstallInfo(id);
        await app.installApp(id);

        const containerId = String(app.getAppById(id).values.containerId);
        const container = runtime.getContainer(containerId);
        expect(container?.spec.name).toBe('shipping-two');
        expect(container?.spec.env?.HERP_APP_HOST).toBe('shipping-two');
        expect(container?.spec.configMount?.hostPath).toBe(Path.join(dataPath, 'shipping-two', 'configuration'));

        // The credentials landed in the folder that mount reads.
        const config = Path.join(dataPath, 'shipping-two', 'configuration', 'config.json');
        expect(Fs.existsSync(config)).toBe(true);
    });


    /**
     * The live run document is what the operator watches. A step that fails is named there with
     * its message, and the run ends as failed.
     */
    describe('the run document of a failed install', () => {
        const runOf = (id: string) => AppInstallDocumentService.getInstance().getRun(id);
        const stepOf = (id: string, key: string) => runOf(id)?.steps.find((step) => step.key === key);

        /** The message of the error a failed install threw. */
        const failureOf = async (run: Promise<unknown>): Promise<string> => {
            const error = await run.then(() => undefined, (thrown: unknown) => thrown);
            return String((error as { message?: unknown } | undefined)?.message ?? '');
        };

        it('names the failed user step and its message', async () => {
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            test.mocks.UserService.countUsersWithEmail.mockImplementation(async () => { throw new Error('the database is gone'); });

            await expect(app.installApp(id)).rejects.toThrow('the database is gone');

            expect(stepOf(id, 'user')).toMatchObject({ status: 'failed', error: 'the database is gone' });
        });

        it('ends the run as failed with the message when the user step fails', async () => {
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            test.mocks.UserService.createUser.mockImplementation(async () => { throw new Error('the database is gone'); });

            const message = await failureOf(app.installApp(id));

            expect(message).toContain('the database is gone');
            expect(runOf(id)).toMatchObject({ status: 'failed', error: message });
        });

        it('ends the run as failed with the message when the configuration cannot be applied', async () => {
            const tracker = trackerStub();
            const applied = jest.spyOn(MigrationService.getInstance(), 'applyConfigurationOperations')
                .mockImplementation(async () => { throw new Error('the config folder is read only'); });
            const onDisk = jest.spyOn(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async () => []);
            try {
                packaged({}, {
                    config: [{
                        name: 'shipping.bundle.yml',
                        content: yaml.dump({ type: 'bundle', _hid: 'Bundle.60225c7f7b6d3248e45a5f00', name: 'shipping', label: 'Shipping' }),
                    }],
                });
                const { app, id } = await addApp(runtime, { package: false });
                await app.getInstallInfo(id);

                const message = await failureOf(app.installApp(id));

                expect(message).toContain('the config folder is read only');
                expect(runOf(id)).toMatchObject({ status: 'failed', error: message });
                expect(app.getAppById(id).values.installed).toBeFalsy();
            } finally {
                applied.mockRestore();
                onDisk.mockRestore();
                tracker.restore();
            }
        });

        it('names the failed credentials step and its message', async () => {
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            test.spy(UserService.getInstance(), 'revokeAppUserAccess').mockImplementation(async () => 1);
            // A file where the folder of the app has to go, so the credentials cannot be written.
            Fs.writeFileSync(Path.join(dataPath, 'shipping-svc'), 'in the way');

            await expect(app.installApp(id)).rejects.toThrow('ENOTDIR');

            expect(stepOf(id, 'credentials')).toMatchObject({ status: 'failed', error: expect.stringContaining('ENOTDIR') });
        });

        it('names the failed container step and its message', async () => {
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            test.spy(UserService.getInstance(), 'revokeAppUserAccess').mockImplementation(async () => 1);
            runtime.run = async () => { throw new AppError('runtimeError', 'no disk left'); };

            await expect(app.installApp(id)).rejects.toThrow('no disk left');

            expect(stepOf(id, 'container')).toMatchObject({ status: 'failed', error: 'no disk left' });
        });

        // run() never pulls, so the image of a required sidecar is pulled before the first write.
        it('fails in the validation, before the first write, when the image of a required sidecar cannot be pulled', async () => {
            const sidecarImage = 'gotenberg/gotenberg:8.12.0';
            packaged({ sidecars: [{ name: 'gotenberg', label: 'Gotenberg', image: sidecarImage, port: 3000 }] });
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            const applied = jest.spyOn(MigrationService.getInstance(), 'applyConfigurationOperations');
            runtime.pull = async (image: string) => { throw new AppError('runtimeError', `Could not pull ${image}`); };

            try {
                await expect(app.installApp(id)).rejects.toThrow(`Could not pull ${sidecarImage}`);

                expect(stepOf(id, 'validation')).toMatchObject({ status: 'failed', error: `Could not pull ${sidecarImage}` });
                expect(stepOf(id, 'user')?.status).toBe('pending');
                expect(test.mocks.UserService.createUser).not.toHaveBeenCalled();
                expect(applied).not.toHaveBeenCalled();
                expect(runtime.calls.map((call) => call.op)).not.toContain('run');
                expect(app.getAppById(id).values.installed).toBeFalsy();
            } finally {
                applied.mockRestore();
            }
        });
    });

    // Only a reconcile may install over a record that says installed.
    it('refuses to install an app that is already installed', async () => {
        const { app, id } = await install();
        // The consent on the record still fits the package, so only the installed mark stands in the way.
        expect(app.getAppById(id).values.installationChecksum).toBeTruthy();
        const runsBefore = runtime.calls.filter((call) => call.op === 'run').length;

        await expect(app.installApp(id)).rejects.toMatchObject({ status: 'alreadyInstalled' });

        expect(test.mocks.UserService.createUser).toHaveBeenCalledTimes(1);
        expect(runtime.calls.filter((call) => call.op === 'run')).toHaveLength(runsBefore);
    });

    /** The core keeps the secret of the api key it hands to the app in the secret store. */
    describe('the secret of the new api key', () => {
        const secrets = useMemorySecrets();

        it('seals the secret of the api key it hands to the app', async () => {
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);

            const handedOver = await app.installApp(id);

            const sealed = [...secrets().store.values.entries()].filter(([key]) => key.endsWith('|secret'));
            expect(sealed).toHaveLength(1);
            const [[key, secret]] = sealed;
            expect(key).toContain(String(handedOver.apiKey));
            expect(secret).toBe(handedOver.apiSecret);
        });
    });

    /**
     * The icon asset has one owner, the app. The avatar of the app user follows it, and an asset
     * nothing points at any more is removed, because nothing else would ever collect it.
     */
    describe('the icon asset of the app', () => {
        const USER_HID = 'Content__system__users.5e46457051e6aab371ec0077';
        const RECORDED_ICON = 'Content__system__assets.5e46457051e6aab371ec0088';
        const restores: Array<{ mockRestore: () => void }> = [];

        afterEach(() => {
            restores.splice(0).forEach((spy) => spy.mockRestore());
        });

        /** Put an icon into the package, and make the asset store work without a disk. */
        const shipIcon = (): void => {
            runtime.imageFiles.get(IMAGE)?.set(`${WORKDIR}/icon.svg`, [{
                name: 'icon.svg',
                content: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>',
            }]);
            restores.push(jest.spyOn(AssetService.getInstance(), 'storeBlob').mockImplementation(
                async () => ({ key: 'blob-key', size: 42, mimeType: 'image/svg+xml', checksum: 'blob-key' }),
            ));
            test.mocks.MongoAdapter.findDocuments.mockImplementation(
                async (collection: string) => collection === 'system__tenants'
                    ? [{ _hid: 'Content__system__tenants.5e46457051e6aab371ec9999' }]
                    : [],
            );
        };

        /** The app user as it is in the database, with this avatar. */
        const appUser = (avatar?: string): void => {
            restores.push(jest.spyOn(UserService.getInstance(), 'getUserByEmail').mockImplementation(
                async () => ({ _hid: new HerpId(USER_HID), values: { userType: ['app'], avatar } } as unknown as User),
            ));
        };

        /** The avatars written to the app user, in order. `null` clears it. */
        const watchAvatarWrites = (): Array<unknown> => {
            const avatars: Array<unknown> = [];
            restores.push(jest.spyOn(ContentService.getInstance(), 'update').mockImplementation(async (hid, content) => {
                if (hid === USER_HID) {
                    avatars.push(content.values.avatar ?? null);
                }
                return content;
            }));
            return avatars;
        };

        /** The hids of the assets that were deleted, in order. */
        const watchDiscards = (): Array<string> => {
            const discarded: Array<string> = [];
            restores.push(jest.spyOn(ContentService.getInstance(), 'deleteByNameAndId').mockImplementation(async (bundle, entity, hid) => {
                if (bundle === 'system' && entity === 'assets') {
                    discarded.push(hid);
                }
                return undefined as unknown as Awaited<ReturnType<ContentService['deleteByNameAndId']>>;
            }));
            return discarded;
        };

        /** The asset the record already points at holds the same bytes as the shipped icon. */
        const recordedAssetIsTheIcon = (): void => {
            restores.push(jest.spyOn(ContentService.getInstance(), 'getByHerpId').mockImplementation(
                async () => ({ values: { blob: { key: 'blob-key' }, filename: 'icon.svg' } } as unknown as Awaited<ReturnType<ContentService['getByHerpId']>>),
            ));
        };

        it('gives a kept app user the stored icon as its avatar', async () => {
            shipIcon();
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            test.mocks.UserService.countUsersWithEmail.mockImplementation(async () => 1);
            appUser();
            const avatars = watchAvatarWrites();

            await app.installApp(id);

            const iconHid = String(app.getAppById(id).values.icon);
            expect(isHidOfType(iconHid, contentTypeOf('system', 'assets'))).toBe(true);
            expect(avatars).toEqual([iconHid]);
        });

        it('removes the fresh icon asset when the app user cannot be created', async () => {
            shipIcon();
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            test.mocks.UserService.createUser.mockImplementation(async () => { throw new Error('the database is gone'); });
            const discarded = watchDiscards();

            await expect(app.installApp(id)).rejects.toThrow('User could not be created');

            expect(discarded).toHaveLength(1);
            expect(isHidOfType(discarded[0], contentTypeOf('system', 'assets'))).toBe(true);
            expect(app.getAppById(id).values.icon).toBeUndefined();
        });

        // A reinstall reuses the asset the record still points at. That one is not of this attempt.
        it('keeps the icon asset the record already points at when the app user cannot be created', async () => {
            shipIcon();
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            await app.writeApp(app.getAppById(id), { icon: RECORDED_ICON });
            recordedAssetIsTheIcon();
            test.mocks.UserService.createUser.mockImplementation(async () => { throw new Error('the database is gone'); });
            const discarded = watchDiscards();

            await expect(app.installApp(id)).rejects.toThrow('User could not be created');

            // The user was built with the asset of the record, so the reuse really happened.
            expect(test.mocks.UserService.createUser.mock.calls[0][0]).toMatchObject({ avatar: RECORDED_ICON });
            expect(discarded).toEqual([]);
            expect(String(app.getAppById(id).values.icon)).toBe(RECORDED_ICON);
        });

        // The icon from before the uninstall is not the face of a version that ships none.
        it('drops the recorded icon when the reinstalled package ships none', async () => {
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            await app.writeApp(app.getAppById(id), { icon: RECORDED_ICON });
            appUser(RECORDED_ICON);
            // The recorded asset is on this instance, so it is the one that is deleted.
            recordedAssetIsTheIcon();
            const avatars = watchAvatarWrites();
            const discarded = watchDiscards();

            await app.installApp(id);

            expect(avatars).toEqual([null]);
            expect(discarded).toEqual([RECORDED_ICON]);
            const values = app.getAppById(id).values;
            expect(values.installed).toBe(true);
            expect(values.icon ?? undefined).toBeUndefined();
        });
    });


    /**
     * An app the core does NOT run: the package comes from the app itself over http, and the
     * install covers the same ground otherwise — consent, configuration, credentials.
     */
    describe('an external app', () => {
        const mockResponse: IAppInstallation = {
            configurations: [],
            permissions: [],
        };
        const axiosGetMock = jest.spyOn(Axios, 'get').mockImplementation(async () => ({ data: mockResponse }));
        const axiosPostMock = jest.spyOn(Axios, 'post').mockImplementation(async () => null);

        afterEach(() => {
            axiosGetMock.mockClear();
            axiosPostMock.mockClear();
        });

        beforeEach(async () => {
            await AppService.getInstance().registerApp({
                _hid: 'App.5e464570b8bb5fe826741111',
                label: 'New App',
                name: 'new App',
                type: 'app',
                bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                host: '127.0.0.1:1111',
                port: 1111,
                version: 'v1',
                endpoints: [],
            } as IApp);
        });

        it('should get install info for an app', async () => {
            // Arrange
            const appService = AppService.getInstance();
            await appService.init();
            // Act
            const installInfo = await appService.getInstallInfo(app1._hid.toString());

            // Assert — the manifest as delivered, plus what only the core can add: what each
            // delivered object would change, and the migrations that will run — none, a fresh
            // install applies no history. The review of an install never has release notes.
            expect(installInfo).toStrictEqual({ ...mockResponse, releaseNotes: [], releaseImages: [], changes: [], migrations: [] });
            expect(axiosGetMock).toHaveBeenCalledTimes(1);
        });

        it('should install an app', async () => {
            const appService = AppService.getInstance();
            await appService.init();
            // Act
            await appService.getInstallInfo(app1._hid.toString());
            axiosGetMock.mockClear();

            const installInfo = await appService.installApp(app1._hid.toString());

            // Assert
            expect(installInfo).toMatchObject({
                installed: true,
            });
            expect(axiosGetMock).toHaveBeenCalledTimes(1);
            expect(axiosPostMock).toHaveBeenCalledTimes(1);
            expect(test.mocks.UserService.createUser).toHaveBeenCalledTimes(1);
        });

        // The endpoint answer carries the ask the same way the image does.
        it('records the grant to act as the user an external app asks for', async () => {
            const asking = async () => ({ data: { ...mockResponse, actAsUser: true } });
            // Once per read: the review arms the checksum, the install re-reads to verify it.
            axiosGetMock.mockImplementationOnce(asking).mockImplementationOnce(asking);
            const appService = AppService.getInstance();
            await appService.init();

            const review = await appService.getInstallInfo(app1._hid.toString());
            expect(review.actAsUser).toBe(true);
            await appService.installApp(app1._hid.toString());

            expect(appService.getAppById(app1._hid.toString()).values).toMatchObject({ installed: true, actAsUser: true });
        });

        // herp runs nothing for an app it does not manage, so a sidecar block in its answer is no
        // consent for anything and stays off the record.
        it('does not record sidecars or volumes for an app the core does not run', async () => {
            const withSidecars = async () => ({
                data: {
                    ...mockResponse,
                    sidecars: [{ name: 'gotenberg', label: 'Gotenberg', image: 'gotenberg/gotenberg:8.12.0' }],
                    volumes: [{ name: 'share', path: '/data/share' }],
                },
            });
            // Once per read: the review arms the checksum, the install re-reads to verify it.
            axiosGetMock.mockImplementationOnce(withSidecars).mockImplementationOnce(withSidecars);
            const appService = AppService.getInstance();
            await appService.init();

            await appService.getInstallInfo(app1._hid.toString());
            await appService.installApp(app1._hid.toString());

            const values = appService.getAppById(app1._hid.toString()).values;
            expect(values.installed).toBe(true);
            expect(values.sidecars).toBeUndefined();
            expect(values.volumes).toBeUndefined();
            expect(values.sidecarsEnabled).toBeUndefined();
        });

        it('should fail install an app because of missing registration', async () => {
            const appService = AppService.getInstance();
            await appService.init();
            const promise = appService.installApp('App.222222222222222222222222');

            expect(promise).rejects.toThrow('This app is not yet registered.');
        });

        it('should fail install an app because of changed install configuration', async () => {
            const appConfiguration = _.cloneDeep(mockResponse);
            appConfiguration.permissions = [ContentGenerator.users.permission("Changed", ["all"]), ];
            axiosGetMock.mockImplementationOnce(async () => ({
                data: appConfiguration,
            }));
            const appService = AppService.getInstance();
            await appService.init();
            // Act
            await appService.getInstallInfo(app1._hid.toString());
        
            expect.assertions(2);

            try {
                await appService.installApp(app1._hid.toString());
            } catch (e) {
                expect(e).toBeInstanceOf(AppError);
                expect(e.message).toBe('The installation configuration is not the same transmitted via getInstallInfo');
            }
        });

        // A stray copy of a config file ships the same object twice. Applied, the later one wins by
        // parse order; reviewed, the object shows up twice — the validation names the mistake.
        it('refuses a delivery that ships the same object twice', async () => {
            const duplicated = {
                type: 'field', _hid: 'Field__string.dddddddddddddddddddddddd',
                name: 'dup', fieldType: 'string', bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            };
            const doubled = async () => ({
                data: { configurations: [duplicated, { ...duplicated }], permissions: [] },
            });
            // Once per read: the review arms the checksum, the install re-reads to verify it.
            axiosGetMock.mockImplementationOnce(doubled).mockImplementationOnce(doubled);
            // The reference check also consults what is on disk — nothing, here.
            test.spy(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async () => []);
            const appService = AppService.getInstance();
            await appService.init();
            await appService.getInstallInfo(app1._hid.toString());

            // The whole message, line for line: a package without features names no unit.
            const invalidLabel = 'field "dup": "Label" is required for field [] in schema Field__string -- Wrong value: [object Object]';
            await expect(appService.installApp(app1._hid.toString())).rejects.toMatchObject({
                message: [
                    'The app delivers 3 invalid configuration(s):',
                    '- field "dup" is delivered twice (Field__string.dddddddddddddddddddddddd) — one of its files is a stray copy',
                    `- ${invalidLabel}`,
                    `- ${invalidLabel}`,
                ].join('\n'),
            });
        });

        // A name becomes part of the path its document is filed under, a bundle's its folder: a
        // delivery naming them to walk out of their folders is refused by the validation, before the
        // app user, the installation's first write, and before any configuration is applied.
        it('refuses a delivery naming a bundle or a document by something that is no config name, before the first write', async () => {
            const steered = async () => ({
                data: {
                    configurations: [
                        { type: 'bundle', _hid: 'Bundle.60225c7f7b6d3248e45a5f00', name: '../../escaped', label: 'Escaped' },
                        {
                            type: 'menu', _hid: 'Menu.dddddddddddddddddddddddd', bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                            name: 'sub/probe', label: 'Probe', action: { custom: 'probe' },
                        },
                    ],
                    permissions: [],
                },
            });
            // Once per read: the review arms the checksum, the install re-reads to verify it.
            axiosGetMock.mockImplementationOnce(steered).mockImplementationOnce(steered);
            test.spy(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async () => []);
            const applied = test.spy(MigrationService.getInstance(), 'applyConfigurationOperations');
            const appService = AppService.getInstance();
            await appService.init();
            await appService.getInstallInfo(app1._hid.toString());

            const refused = appService.installApp(app1._hid.toString());
            await expect(refused).rejects.toThrow('bundle "../../escaped": name "../../escaped" is no config name');
            await expect(refused).rejects.toThrow('menu "sub/probe": name "sub/probe" is no config name');
            expect(test.mocks.UserService.createUser).not.toHaveBeenCalled();
            expect(applied).not.toHaveBeenCalled();
        });

        // One writer per app: a double-click or a second administrator racing the first run
        // would double the user step and interleave the migration sequence. The second request is
        // refused — the live install document is how the second admin watches instead.
        it('refuses a second install while one is running', async () => {
            const appService = AppService.getInstance();
            await appService.init();
            await appService.getInstallInfo(app1._hid.toString());

            const first = appService.installApp(app1._hid.toString());
            await expect(appService.installApp(app1._hid.toString()))
                .rejects.toThrow('An installation or update of this app is already running.');
            await first;
        });
    });
});
