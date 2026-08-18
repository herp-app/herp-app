import { jest } from '@jest/globals';
import Axios from 'axios';
import _ from 'lodash';
import ConfigurationGenerator from '../../../test/ConfigurationGenerator.js';
import TestSetup from '../../../test/TestSetup.js';
import AppError from './AppError.js';
import UserService from '../user/UserService.js';
import App, { type IApp } from './App.js';
import AppSchema from './AppSchema.js';
import AppService, { type IAppInstallation } from './AppService.js';
import type User from '../user/User.js';
import HerpId from '../utils/idProvider/IdProvider.js';
import ConfigurationDAO from '../configurations/ConfigurationDAO.js';
import AssetService from '../assets/AssetService.js';
import AssetTypeService from '../assetTypes/AssetTypeService.js';
import ContentService from '../content/ContentService.js';
import MigrationService from '../migrations/MigrationService.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import type AssetType from '../assetTypes/AssetType.js';
import ContentGenerator from '../../../test/ContentGenerator.js';
import * as yaml from 'js-yaml';
import * as Fs from 'fs';
import * as Os from 'os';
import * as Path from 'path';
import nconf from 'nconf';
import type { IAppFile } from 'herp-types/app';
import ContainerRuntimeService from './runtime/ContainerRuntimeService.js';
import FakeContainerRuntime from './runtime/FakeContainerRuntime.js';
import NoneContainerRuntime from './runtime/NoneContainerRuntime.js';

// @ts-ignore
AppService.getInstance = jest.fn().mockImplementation(() => {
    return new AppService();
});

describe('AppService Tests', () => {
    const test = new TestSetup();

    const app1: IApp = ConfigurationGenerator.apps.app();
    const app2: IApp = {
        ...ConfigurationGenerator.apps.app(),
        host: '127.0.0.1:9002',
        version: 'v2.0.2.1.04.14-Pandemic-Edition',
        installed: true,
    };

    beforeAll(async () => {
        test.addConfiguration(app1);
        test.addConfiguration(app2);
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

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
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(2);
    });

    it('should register a new app', async () => {
        // Arrange
        const appService = AppService.getInstance();
        await appService.init();

        test.mocks.ConfigurationDAO.set.mockClear();

        const mockApp: IApp = {
            _hid: 'App.5e464570b8bb5fe826741111',
            label: 'New App',
            name: 'new App',
            type: 'app',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            host: '127.0.0.1:1111',
            port: 1111,
            version: 'v1',
            endpoints: [
            ]
        };

        // Act
        await appService.registerApp(mockApp);

        // Assert
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(1);
    });

    // An app registers on every start. Answering that with "already exists" — as this did until
    // the update path was built — meant a restarted or updated container could never write its new
    // version, endpoints or address anywhere.
    it('refreshes an existing app instead of refusing the registration', async () => {
        // Arrange
        const appService = AppService.getInstance();
        await appService.init();

        const mockApp: IApp = {
            ...app1,
            label: 'App Foo',
            host: '127.0.0.1:9001',
            port: 9001,
            version: '1.1.0',
        };

        // Act
        const refreshed = await appService.registerApp(mockApp);

        // Assert
        expect(refreshed.values.version).toBe('1.1.0');
        expect(refreshed.values.label).toBe('App Foo');
        expect(refreshed.values.host).toBe('127.0.0.1:9001');
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalled();
    });


    it('keeps what the operator decided when refreshing', async () => {
        // Arrange
        const appService = AppService.getInstance();
        await appService.init();

        const installed = appService.getApps().data
            .find((entry) => entry.name === app1.name)!;
        // Simulate an app that has been through an installation.
        installed.values.installed = true;
        installed.values.installationChecksum = 'checksum-of-the-approved-manifest';

        // Act — the app registers again and, being an app, may not claim either field.
        const refreshed = await appService.registerApp({
            ...app1,
            version: '1.1.0',
            installed: false,
            installationChecksum: 'forged',
        } as IApp);

        // Assert
        expect(refreshed.values.installed).toBe(true);
        expect(refreshed.values.installationChecksum).toBe('checksum-of-the-approved-manifest');
        expect(refreshed.values.version).toBe('1.1.0');
    });


    // The register endpoint takes no authentication, so a *first* registration gets to claim even
    // less than a refresh: everything the core writes after reading an image itself is refused. A
    // fabricated managed record would otherwise hand the operator's start/stop a foreign container.
    it('strips the managed identity off a first registration', async () => {
        const appService = AppService.getInstance();
        await appService.init();

        const registered = await appService.registerApp({
            _hid: 'App.5e464570b8bb5fe826745555',
            label: 'Forged',
            name: 'forged-managed',
            type: 'app',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            host: '127.0.0.1:9005',
            port: 9005,
            version: '1.0.0',
            endpoints: [],
            managed: true,
            image: 'attacker.example.com/evil:latest',
            containerId: 'someone-elses-container',
            containerStatus: 'running',
            alias: 'core',
            updateChecksum: 'armed',
        } as IApp);

        expect(registered.values.managed).toBeUndefined();
        expect(registered.values.image).toBeUndefined();
        expect(registered.values.containerId).toBeUndefined();
        expect(registered.values.containerStatus).toBeUndefined();
        expect(registered.values.alias).toBeUndefined();
        expect(registered.values.updateChecksum).toBeUndefined();
    });


    // The name becomes a file name under configurations/system/apps, and the endpoint is
    // unauthenticated — a path must never pass, whatever else a legacy name may look like.
    it('refuses a registration name that could steer a file path', async () => {
        const appService = AppService.getInstance();
        await appService.init();

        await expect(appService.registerApp({
            _hid: 'App.5e464570b8bb5fe826746666',
            label: 'Evil',
            name: '../../his/evil',
            type: 'app',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            host: '127.0.0.1:9006',
            port: 9006,
            version: '1.0.0',
            endpoints: [],
        })).rejects.toThrow(/cannot be an app name/);
    });


    // Matching is by name+bundle, so a fresh name under an existing hid would create a second
    // record claiming one identity — shadowing lists and blocking the legitimate managed add.
    it('refuses a first registration that claims an existing id', async () => {
        const appService = AppService.getInstance();
        await appService.init();

        await expect(appService.registerApp({
            _hid: String(app1._hid),
            label: 'Squatter',
            name: 'hid-squatter',
            type: 'app',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            host: '127.0.0.1:9007',
            port: 9007,
            version: '1.0.0',
            endpoints: [],
        })).rejects.toThrow(/already exists/);
    });


    // An app installed before `installedVersion` existed carries none, and its record's version
    // is the last evidence of what the configuration is at. The re-registration of new code is the
    // very moment that evidence would be overwritten — it has to be stamped first, or the update is
    // never offered and its migration range would collapse.
    it('backfills the installed version when a legacy app re-registers with new code', async () => {
        const appService = AppService.getInstance();
        await appService.init();

        const legacy = appService.getApps().data
            .find((entry) => entry.name === app1.name)!;
        legacy.values.installed = true;
        delete legacy.values.installedVersion;
        legacy.values.version = '1.0.0';

        const refreshed = await appService.registerApp({
            ...app1,
            version: '1.1.0',
        });

        expect(refreshed.values.installedVersion).toBe('1.0.0');
        expect(refreshed.values.version).toBe('1.1.0');
        expect(await appService.getPendingUpdate(String(app1._hid)))
            .toMatchObject({ version: '1.1.0' });
    });


    // An update is a difference between what the package says and what the configuration is at. For
    // an app the core does not run, the package is whatever registered.
    it('reports a pending update when the running version is ahead of the configuration', async () => {
        // Arrange
        const appService = AppService.getInstance();
        await appService.init();

        const appHid = String(app1._hid);
        const installed = appService.getApps().data
            .find((entry) => entry.name === app1.name)!;
        installed.values.installedVersion = '1.0.0';

        // Nothing pending while the two agree.
        installed.values.version = '1.0.0';
        expect(await appService.getPendingUpdate(appHid)).toBeUndefined();

        // Act — the app came back reporting a newer version.
        installed.values.version = '1.1.0';

        // Assert
        expect(await appService.getPendingUpdate(appHid)).toMatchObject({ version: '1.1.0' });
    });


    // An app installed before `installedVersion` existed carries none. Treating that as "nothing
    // installed" would make the migration range start nowhere, and every migration up to the new
    // version would be skipped while the record claims to be at it.
    it('falls back to the reported version when the configuration never recorded one', async () => {
        // Arrange
        const appService = AppService.getInstance();
        await appService.init();

        const appHid = String(app1._hid);
        const read = () => appService.getApps().data
            .find((entry) => entry.name === app1.name)!.values;
        delete read().installedVersion;
        read().installed = true;
        read().version = '1.0.0';

        // Act & Assert — same version as the record: without the fallback this would look like an update.
        expect(await appService.getPendingUpdate(appHid)).toBeUndefined();
    });


    describe('managed containers', () => {
        let runtime: FakeContainerRuntime;

        beforeEach(() => {
            runtime = new FakeContainerRuntime();
            ContainerRuntimeService.getInstance().setRuntime(runtime);
        });

        afterEach(() => {
            ContainerRuntimeService.getInstance().setRuntime(undefined);
            ContainerRuntimeService.getInstance().setHostReachable(undefined);
        });

        const IMAGE = 'ghcr.io/acme/shipping:1.0.0';
        const WORKDIR = '/repo/apps/apps/shipping';

        /** Fill an image with what an app package holds: a manifest, and whatever folders it names. */
        const packaged = (
            manifest: Record<string, unknown> = {},
            folders: Record<string, Array<IAppFile>> = {},
            image = IMAGE,
        ): void => {
            runtime.workingDirectories.set(image, WORKDIR);

            const contents = new Map<string, Array<IAppFile>>();
            contents.set(`${WORKDIR}/manifest.yml`, [{
                name: 'manifest.yml',
                content: yaml.dump({
                    name: 'shipping-svc',
                    label: 'Shipping',
                    hid: 'App.5e464570b8bb5fe826742222',
                    bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                    version: '1.0.0',
                    ...manifest,
                }),
            }]);
            for (const [folder, files] of Object.entries(folders)) {
                contents.set(`${WORKDIR}/${folder}`, files);
            }
            runtime.imageFiles.set(image, contents);
        };

        const registration = (host: string): IApp => ({
            _hid: 'App.5e464570b8bb5fe826742222',
            label: 'Shipping',
            name: 'shipping-svc',
            type: 'app',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            host,
            port: 6100,
            version: 'v1',
            endpoints: [],
        });


        // The whole point of reading the image instead of running it: adding an app is now a
        // decision the operator gets to make *before* any of its code has executed.
        it('adds an app without starting anything', async () => {
            packaged();
            const app = AppService.getInstance();

            const { provisioningId, alias } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
            await app.awaitProvisioning(provisioningId);

            expect(alias).toBe('shipping-svc');
            expect(runtime.pulled).toEqual([IMAGE]);
            expect(runtime.calls.map((call) => call.op)).not.toContain('run');

            const provisioning = await app.getProvisioning(provisioningId);
            expect(provisioning?.steps.map((step) => [step.key, step.status])).toEqual([
                ['pull', 'done'],
                ['read', 'done'],
                ['record', 'done'],
            ]);
            expect(provisioning?.overall).toBe('registered');
        });


        it('writes the record from what the package declares', async () => {
            packaged({ label: 'Shipping Manager', description: 'Parcels', version: '1.4.0' });
            const app = AppService.getInstance();

            const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc', pullSource: 'ghcr.io' });
            await app.awaitProvisioning(provisioningId);

            const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;
            expect(added.values).toMatchObject({
                label: 'Shipping Manager',
                description: 'Parcels',
                version: '1.4.0',
                bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                // The address is the core's: it will run the container under this alias.
                host: 'shipping-svc',
                port: 6100,
                managed: true,
                image: IMAGE,
                pullSource: 'ghcr.io',
                installed: false,
            });
        });


        it('reads the configuration the package ships', async () => {
            packaged({}, {
                config: [{ name: 'carrier.field.yml', content: 'type: field\n_hid: Field__string.abc\nname: carrier\n' }],
            });
            const app = AppService.getInstance();

            const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
            await app.awaitProvisioning(provisioningId);
            const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;

            const info = await app.getInstallInfo(added._hid.toString());
            expect(info.configurations).toEqual([{ type: 'field', _hid: 'Field__string.abc', name: 'carrier' }]);
        });


        // Without a manifest an image says nothing about what it is, and the core would have to
        // start it to find out — which is the thing being avoided.
        it('refuses an image that says nothing about itself', async () => {
            runtime.workingDirectories.set(IMAGE, WORKDIR);
            const app = AppService.getInstance();

            const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
            await app.awaitProvisioning(provisioningId);

            const provisioning = await app.getProvisioning(provisioningId);
            expect(provisioning?.steps.find((step) => step.key === 'read')?.status).toBe('error');
            expect(provisioning?.overall).toBe('failed');
            expect(provisioning?.logs.some((line) => line.includes('manifest.yml'))).toBe(true);
        });


        it('derives the container alias from the image when no name is given', async () => {
            packaged();
            const app = AppService.getInstance();

            const { provisioningId, alias } = app.addManagedApp({ image: IMAGE });
            await app.awaitProvisioning(provisioningId);

            expect(alias).toBe('shipping');
            const added = app.getApps().data.find((entry) => entry.host === 'shipping');
            expect(added).toBeDefined();
        });


        // An operator-chosen alias serves the same three roles as a manifest name — container name,
        // hostname, folder — and is held to the same rule, at add time, where nothing was written yet.
        it('refuses an alias docker could not run, and one another app already holds', async () => {
            packaged();
            const app = AppService.getInstance();

            expect(() => app.addManagedApp({ image: IMAGE, name: 'My App' }))
                .toThrow(/cannot be an app alias/);

            const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
            await app.awaitProvisioning(provisioningId);

            expect(() => app.addManagedApp({ image: 'ghcr.io/acme/other:1.0.0', name: 'shipping-svc' }))
                .toThrow(/already in use/);
        });


        // A host-run api cannot reach a container by its network alias, so the app is recorded
        // at the address that api will actually be able to call.
        it('records localhost in host-reachable (dev) mode', async () => {
            ContainerRuntimeService.getInstance().setHostReachable(true);
            packaged();
            const app = AppService.getInstance();

            const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
            await app.awaitProvisioning(provisioningId);

            const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;
            expect(added.values).toMatchObject({ host: 'localhost', port: 6100 });
        });


        it('refuses to add an app the instance already has', async () => {
            packaged();
            const app = AppService.getInstance();
            const first = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
            await app.awaitProvisioning(first.provisioningId);

            const second = app.addManagedApp({ image: IMAGE, name: 'shipping-again' });
            await app.awaitProvisioning(second.provisioningId);

            const provisioning = await app.getProvisioning(second.provisioningId);
            expect(provisioning?.overall).toBe('failed');
            expect(provisioning?.logs.some((line) => line.includes('already added'))).toBe(true);
        });


        it('records a pull failure as an error step with a log', async () => {
            const failing = new FakeContainerRuntime();
            failing.pull = async () => { throw new AppError('runtimeError', 'pull boom'); };
            ContainerRuntimeService.getInstance().setRuntime(failing);
            const app = AppService.getInstance();

            const { provisioningId } = app.addManagedApp({ image: 'registry.his/herp/shipping:dev', name: 'shipping-svc' });
            await app.awaitProvisioning(provisioningId);

            const provisioning = await app.getProvisioning(provisioningId);
            expect(provisioning?.steps.find((step) => step.key === 'pull')?.status).toBe('error');
            expect(provisioning?.overall).toBe('failed');
            expect(provisioning?.logs.some((line) => line.includes('pull boom'))).toBe(true);
        });


        it('drops the record of an add that was abandoned', async () => {
            packaged();
            const app = AppService.getInstance();
            const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
            await app.awaitProvisioning(provisioningId);

            await app.removeProvisioning(provisioningId);

            expect(await app.getProvisioning(provisioningId)).toBeUndefined();
            expect(app.getApps().data.find((entry) => entry.name === 'shipping-svc')).toBeUndefined();
        });


        // The core assigned the address and pulled the image. A registration claiming otherwise is
        // either wrong or somebody else's — and the endpoint takes no authentication.
        it('lets a managed app report only its version and endpoints', async () => {
            packaged();
            const app = AppService.getInstance();
            const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
            await app.awaitProvisioning(provisioningId);

            const registered = await app.registerApp({
                ...registration('attacker.example.com'),
                port: 9999,
                label: 'Taken over',
                version: '1.2.0',
            });

            expect(registered.values).toMatchObject({
                host: 'shipping-svc',
                port: 6100,
                label: 'Shipping',
                version: '1.2.0',
            });
        });


        it('leaves an external self-registered app unmanaged', async () => {
            const app = AppService.getInstance();
            const registered = await app.registerApp(registration('127.0.0.1:6100'));

            expect(registered.managed).toBe(false);
            expect(registered.containerId).toBeUndefined();
        });


        it('refuses lifecycle control on a non-managed app', async () => {
            const app = AppService.getInstance();
            const registered = await app.registerApp(registration('127.0.0.1:6100'));
            await expect(app.startService(registered._hid.toString())).rejects.toBeInstanceOf(AppError);
        });


        it('refuses to add a managed app when the runtime is unavailable', () => {
            ContainerRuntimeService.getInstance().setRuntime(new NoneContainerRuntime());
            const app = AppService.getInstance();
            expect(() => app.addManagedApp({ image: 'x', name: 'y' })).toThrow(AppError);
        });


        describe('updates', () => {

            /** An added, installed managed app sitting at 1.0.0. */
            const installed = async (): Promise<{ app: AppService; id: string }> => {
                packaged();
                const app = AppService.getInstance();
                const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
                await app.awaitProvisioning(provisioningId);

                const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;
                added.values.installed = true;
                added.values.installedVersion = '1.0.0';
                return { app, id: added._hid.toString() };
            };

            it('says nothing is pending while the image is the installed version', async () => {
                const { app, id } = await installed();

                expect(await app.getPendingUpdate(id)).toBeUndefined();
            });


            // Migrations only run forwards. A lower version offered as an "update" would rewrite
            // the configuration to an older shape while every migration in between stays applied.
            it('does not offer a downgrade as an update', async () => {
                const { app, id } = await installed();
                packaged({ version: '0.9.0' });

                expect(await app.getPendingUpdate(id)).toBeUndefined();
            });


            // The list's badge feed: one aggregate answer, cached until something changes — and
            // the discovery sweep is what changes it: pull, then a fresh look at every image.
            it('aggregates pending updates and refreshes them through the discovery sweep', async () => {
                const { app, id } = await installed();
                packaged({ version: '1.4.0' });

                expect((await app.getPendingUpdates()).updates).toEqual([{ appHid: id, version: '1.4.0' }]);

                // A newer image lands on the host — the cached answer stays put …
                packaged({ version: '1.5.0' });
                expect((await app.getPendingUpdates()).updates).toEqual([{ appHid: id, version: '1.4.0' }]);

                // … until the sweep runs: it pulls every managed image and refreshes.
                runtime.pulled.length = 0;
                await app.checkAllForUpdates();
                expect(runtime.pulled).toEqual([IMAGE]);
                expect((await app.getPendingUpdates()).updates).toEqual([{ appHid: id, version: '1.5.0' }]);
            });


            // An app ships its whole history; the review lists only the stretch this update
            // will run — the same selection the apply makes. Listing everything made a
            // one-migration update read like a replay of everything since 1.0.
            it('reviews only the migrations this update will run', async () => {
                const { app, id } = await installed();
                packaged({ version: '1.4.0' }, {
                    migrations: [
                        {
                            name: '0001__old.migration.yml',
                            content: 'bundle: shipping\nversion: 1.0.0\nlabel: Already part of the installed state\noperations:\n  - action: ensureField\n    params: { entity: parcel, name: weight, bundle: shipping }\n',
                        },
                        {
                            name: '0002__new.migration.yml',
                            content: 'bundle: shipping\nversion: 1.4.0\nlabel: Rename for 1.4.0\noperations:\n  - action: renameField\n    params: { entity: parcel, from: weight, to: grossWeight, bundle: shipping }\n',
                        },
                    ],
                });

                const info = await app.getUpdateInfo(id);

                expect((info.migrations ?? []).map((migration) => migration.label)).toEqual(['Rename for 1.4.0']);
            });


            // A note may only show what its package ships: relative references come back as bytes
            // with the review — only for the notes this step shows — and externals stay what they
            // are, a link the renderer never fetches.
            it('delivers the package images the shown notes reference', async () => {
                const { app, id } = await installed();
                const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
                packaged({ version: '1.4.0' }, {
                    releases: [
                        { name: '1.4.0.md', content: '# New\n\n![shot](assets/shot.png)\n\n![ext](https://example.com/x.png)' },
                        { name: '1.0.0.md', content: '![old](assets/old.png)' },
                        { name: 'assets/shot.png', content: png.toString('base64'), encoding: 'base64' },
                        { name: 'assets/old.png', content: png.toString('base64'), encoding: 'base64' },
                    ],
                });

                const info = await app.getUpdateInfo(id);

                const images = info.releaseImages ?? [];
                expect(images.map((image) => [image.path, image.mimeType])).toEqual([['assets/shot.png', 'image/png']]);
                expect(Buffer.from(images[0].content, 'base64').equals(png)).toBe(true);
            });


            // Tolerant on purpose, unlike the SDK's author-side gate: a package's whole history
            // rides along, and a ref some years-old note cannot serve must not make the package
            // unreadable — the note renders its alt text instead.
            it('leaves a reference the package cannot serve to the renderer instead of failing', async () => {
                const { app, id } = await installed();
                packaged({ version: '1.4.0' }, {
                    releases: [{ name: '1.4.0.md', content: '![gone](assets/gone.png)' }],
                });

                const info = await app.getUpdateInfo(id);

                expect(info.releaseImages).toEqual([]);
                expect((info.releaseNotes ?? []).map((release) => release.version)).toEqual(['1.4.0']);
            });


            // What makes an update visible is the package, read without running it — so the newer
            // version is known before a line of the new code has executed.
            it('reports the version the image brings', async () => {
                const { app, id } = await installed();
                packaged({ version: '1.4.0' });

                expect(await app.getPendingUpdate(id)).toEqual({ version: '1.4.0' });
            });


            it('pulls again when asked to check, and starts nothing', async () => {
                const { app, id } = await installed();
                runtime.pulled.length = 0;
                packaged({ version: '1.4.0' });

                expect(await app.checkForUpdate(id)).toEqual({ version: '1.4.0' });
                expect(runtime.pulled).toEqual([IMAGE]);
                expect(runtime.calls.map((call) => call.op)).not.toContain('run');
            });


            // Pointing an app at another tag is a decision about what it should be, so it is
            // recorded — the container keeps running what it runs until the update is performed.
            it('moves the app to another image when one is given', async () => {
                const { app, id } = await installed();
                packaged({ version: '2.0.0' }, {}, 'ghcr.io/acme/shipping:next');

                expect(await app.checkForUpdate(id, 'ghcr.io/acme/shipping:next')).toEqual({ version: '2.0.0' });
                expect(app.getAppById(id).values.image).toBe('ghcr.io/acme/shipping:next');
            });


            // A new reference is recorded only once it has proven to be THIS app — a typo'd tag
            // used to re-point the record at a stranger, with the update flow chasing it from then on.
            it('refuses to move the app to an image that is a different app', async () => {
                const { app, id } = await installed();
                packaged({ version: '2.0.0', hid: 'App.5e464570b8bb5fe826749999' }, {}, 'ghcr.io/acme/other:latest');

                await expect(app.checkForUpdate(id, 'ghcr.io/acme/other:latest'))
                    .rejects.toThrow(/different app/);
                expect(app.getAppById(id).values.image).toBe(IMAGE);
            });


            // On an installed app the recorded checksum IS the consent — drift repair verifies
            // against it, and reading the install info must not quietly replace it.
            it('does not re-arm the installation checksum of an installed app', async () => {
                const { app, id } = await installed();
                app.getAppById(id).values.installationChecksum = 'recorded-consent';

                await app.getInstallInfo(id);

                expect(app.getAppById(id).values.installationChecksum).toBe('recorded-consent');
            });


            it('refuses to check an app the core does not run', async () => {
                const app = AppService.getInstance();
                const external = await app.registerApp(registration('127.0.0.1:6100'));

                await expect(app.checkForUpdate(external._hid.toString())).rejects.toBeInstanceOf(AppError);
            });


            describe('applying an update', () => {
                let dataPath: string;

                beforeEach(() => {
                    dataPath = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'herp-update-'));
                    nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, updateConfirmTimeoutMs: 3000 });
                    test.spy(UserService.getInstance(), 'hasUserWithEmail').mockImplementation(async () => true);
                    test.spy(UserService.getInstance(), 'setAppRolePermissions').mockImplementation(async () => false);
                });

                afterEach(() => {
                    nconf.set('containerRuntime', undefined);
                    Fs.rmSync(dataPath, { recursive: true, force: true });
                });


                // The whole update path in one walk: consent armed, candidate up, version reported,
                // old container swapped, and only then the version fields written.
                it('runs candidate, gate and swap, and persists only at the end', async () => {
                    const { app, id } = await installed();
                    packaged({ version: '1.4.0' });

                    await app.getUpdateInfo(id);
                    const armed = String(app.getAppById(id).values.updateChecksum);
                    expect(armed).toBeTruthy();

                    // The registration arrives only after the candidate container actually ran,
                    // and a beat later — so the gate genuinely polls and observes a mid-wait
                    // report, the scenario it exists for.
                    const runNames: Array<string> = [];
                    const originalRun = runtime.run.bind(runtime);
                    runtime.run = async (spec) => {
                        runNames.push(spec.name);
                        const info = await originalRun(spec);
                        if (spec.name.endsWith('-next')) {
                            setTimeout(() => {
                                void app.registerApp({ ...registration('ignored'), version: '1.4.0' });
                            }, 50);
                        }
                        return info;
                    };

                    await expect(app.updateApp(id)).resolves.toMatchObject({ updated: true, version: '1.4.0' });

                    // Candidate first, under its temporary name; the real container after the gate.
                    expect(runNames).toEqual(['shipping-svc-next', 'shipping-svc']);

                    const values = app.getAppById(id).values;
                    expect(values).toMatchObject({
                        version: '1.4.0',
                        installedVersion: '1.4.0',
                        // Consent given for the update is consent recorded for the installation.
                        installationChecksum: armed,
                    });
                    expect(values.updateChecksum).toBeUndefined();
                    expect(runtime.getContainer(String(values.containerId))?.spec.name).toBe('shipping-svc');
                });


                // The gate is what "no rollback" leans on: a new version that starts but never
                // reports itself fails the update with the old container untouched and everything
                // still in place for a retry.
                it('fails and keeps the old container when the new version never reports itself', async () => {
                    const { app, id } = await installed();
                    const old = await runtime.run({ image: IMAGE, name: 'shipping-svc' });
                    app.getAppById(id).values.containerId = old.containerId;

                    packaged({ version: '1.4.0' });
                    await app.getUpdateInfo(id);

                    nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, updateConfirmTimeoutMs: 400 });
                    await expect(app.updateApp(id)).rejects.toThrow(/never reported itself/);

                    const values = app.getAppById(id).values;
                    expect(values.installedVersion).toBe('1.0.0');
                    expect(values.containerId).toBe(old.containerId);
                    expect(runtime.calls.filter((call) => call.op === 'remove' && call.arg === old.containerId)).toHaveLength(0);
                    // Still armed and still pending: the operator can simply try again.
                    expect(values.updateChecksum).toBeTruthy();
                    expect(await app.getPendingUpdate(id)).toEqual({ version: '1.4.0' });

                    // And the retry goes through once the new version actually comes up — reported
                    // AFTER its candidate started, the only report the gate counts.
                    nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, updateConfirmTimeoutMs: 3000 });
                    registerOnCandidate(app, '1.4.0');
                    await expect(app.updateApp(id)).resolves.toMatchObject({ updated: true, version: '1.4.0' });
                });


                /** The candidate registers itself once it ran — the gate the update waits behind. */
                const registerOnCandidate = (app: AppService, version: string): void => {
                    const originalRun = runtime.run.bind(runtime);
                    runtime.run = async (spec) => {
                        const info = await originalRun(spec);
                        if (spec.name.endsWith('-next')) {
                            setTimeout(() => { void app.registerApp({ ...registration('ignored'), version }); }, 50);
                        }
                        return info;
                    };
                };


                // A changed icon replaces the bytes ON the recorded asset: the hid stays stable, so
                // the record and the user avatar keep showing the current face — and no orphan
                // records pile up, because asset records have no garbage collection.
                it('replaces the icon bytes on the recorded asset instead of minting a second one', async () => {
                    const { app, id } = await installed();
                    const iconHid = 'Content__system__assets.5e46457051e6aab371ec0001';
                    app.getAppById(id).values.icon = iconHid;
                    packaged({ version: '1.4.0' }, {
                        'icon.svg': [{ name: 'icon.svg', content: '<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>' }],
                    });

                    const storeBlob = test.spy(AssetService.getInstance(), 'storeBlob').mockImplementation(
                        async () => ({ key: 'blob-key-b', size: 42, mimeType: 'image/svg+xml', checksum: 'blob-key-b' }),
                    );
                    const readUser = test.spy(UserService.getInstance(), 'getUserByEmail').mockImplementation(
                        async () => ({ _hid: new HerpId('Content__system__users'), values: { userType: ['app'], avatar: iconHid } } as unknown as User),
                    );
                    const readRecorded = test.spy(ContentService.getInstance(), 'getByHerpId').mockImplementation(
                        async () => ({ values: { blob: { key: 'blob-key-a' } } } as unknown as Awaited<ReturnType<ContentService['getByHerpId']>>),
                    );
                    const replaceRecord = test.spy(ContentService.getInstance(), 'update').mockImplementation(
                        async (contentId, content) => content,
                    );

                    await app.getUpdateInfo(id);
                    registerOnCandidate(app, '1.4.0');
                    await expect(app.updateApp(id)).resolves.toMatchObject({ updated: true, version: '1.4.0' });

                    expect(replaceRecord).toHaveBeenCalledTimes(1);
                    expect(replaceRecord.mock.calls[0][0]).toBe(iconHid);
                    const assetCreates = test.mocks.MongoAdapter.createDocument.mock.calls
                        .filter((call) => String(call[0]).endsWith('__assets'));
                    expect(assetCreates).toHaveLength(0);
                    expect(String(app.getAppById(id).values.icon)).toBe(iconHid);

                    storeBlob.mockRestore();
                    readUser.mockRestore();
                    readRecorded.mockRestore();
                    replaceRecord.mockRestore();
                });


                // A version that ships no icon takes the recorded one with it: reference cleared,
                // avatar cleared, asset deleted — nothing else would ever collect it.
                it('clears the icon when the new version ships none', async () => {
                    const { app, id } = await installed();
                    const iconHid = 'Content__system__assets.5e46457051e6aab371ec0002';
                    app.getAppById(id).values.icon = iconHid;
                    packaged({ version: '1.4.0' });

                    const readUser = test.spy(UserService.getInstance(), 'getUserByEmail').mockImplementation(
                        async () => ({ _hid: new HerpId('Content__system__users.5e46457051e6aab371ec0044'), values: {
                            email: 'shipping-svc@herp.app',
                            username: 'shipping-svc',
                            realName: 'Shipping',
                            language: 'en',
                            roles: [],
                            userType: ['app'],
                            avatar: iconHid,
                        } } as unknown as User),
                    );
                    const writeUser = test.spy(ContentService.getInstance(), 'update').mockImplementation(
                        async (contentId, content) => content,
                    );
                    const removeAsset = test.spy(ContentService.getInstance(), 'deleteByNameAndId').mockImplementation(
                        async () => ({} as unknown as Awaited<ReturnType<ContentService['deleteByNameAndId']>>),
                    );

                    await app.getUpdateInfo(id);
                    registerOnCandidate(app, '1.4.0');
                    await expect(app.updateApp(id)).resolves.toMatchObject({ updated: true, version: '1.4.0' });

                    expect(app.getAppById(id).values.icon).toBeUndefined();
                    expect(removeAsset).toHaveBeenCalledWith('system', 'assets', iconHid);
                    expect(writeUser).toHaveBeenCalledTimes(1);
                    const rewritten = writeUser.mock.calls[0][1] as { values: { avatar?: string } };
                    expect(rewritten.values.avatar).toBeUndefined();

                    readUser.mockRestore();
                    writeUser.mockRestore();
                    removeAsset.mockRestore();
                });


                describe('boot reconcile', () => {

                    /** Environment-local tracker stub (the marker map, without a Mongo) plus an
                     *  executor that claims every action — the test setup registers no adapters. */
                    const trackerStub = () => {
                        const versions = new Map<string, string>();
                        const trackerSpy = jest.spyOn(MigrationService.getInstance(), 'tracker', 'get').mockReturnValue({
                            getAppVersion: async (name: string) => versions.get(name),
                            setAppVersion: async (name: string, version: string) => { versions.set(name, version); },
                            isApplied: async () => false,
                            markApplied: async () => undefined,
                        } as unknown as MigrationService['tracker']);
                        const executorSpy = jest.spyOn(MigrationService.getInstance(), 'executor', 'get').mockReturnValue({
                            supportsAction: () => true,
                            classifyOperations: async (operations: Array<unknown>) => operations.map(() => 'unchanged'),
                        } as unknown as MigrationService['executor']);
                        return { versions, restore: () => { trackerSpy.mockRestore(); executorSpy.mockRestore(); } };
                    };

                    /** The handed-over credentials file, as an install on THIS host leaves it. */
                    const writeCredentialsFile = () => {
                        const directory = Path.join(dataPath, 'shipping-svc', 'configuration');
                        Fs.mkdirSync(directory, { recursive: true });
                        Fs.writeFileSync(Path.join(directory, 'config.json'), JSON.stringify({ app: { connection: { apiKey: 'k' } } }));
                    };

                    /** A record as a deployed yml leaves it: claims installed, carries the consent. */
                    const deployedRecord = async (): Promise<{ app: AppService; id: string }> => {
                        packaged();
                        const app = AppService.getInstance();
                        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
                        await app.awaitProvisioning(provisioningId);
                        const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;
                        const id = added._hid.toString();
                        // The consent as the test environment armed it — then the yml travelled.
                        // Re-fetched after arming: the arming persists through setConfiguration,
                        // which replaces the list entry — the captured instance is detached.
                        await app.getInstallInfo(id);
                        const record = app.getAppById(id);
                        record.values.installed = true;
                        record.values.installedVersion = '1.0.0';
                        return { app, id };
                    };


                    it('installs into a fresh environment under the consent the record carries', async () => {
                        const { versions, restore } = trackerStub();
                        const { app, id } = await deployedRecord();
                        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 0);
                        const createUser = test.spy(UserService.getInstance(), 'createUser').mockImplementation(async () => null as never);

                        await app.reconcileServices();

                        expect(createUser).toHaveBeenCalledTimes(1);
                        const values = app.getAppById(id).values;
                        expect(values.installed).toBe(true);
                        expect(runtime.getContainer(String(values.containerId))?.spec.name).toBe('shipping-svc');
                        expect(Fs.existsSync(Path.join(dataPath, 'shipping-svc', 'configuration', 'config.json'))).toBe(true);
                        expect(versions.get('shipping-svc')).toBe('1.0.0');

                        countUsers.mockRestore();
                        createUser.mockRestore();
                        restore();
                    });


                    it('updates a behind environment to what the record prescribes, under the travelled consent', async () => {
                        const { versions, restore } = trackerStub();
                        const { app, id } = await installed();
                        packaged({ version: '1.4.0' }, {
                            // The migrations' target entity travels in the same delivery — the
                            // validation gate accepts targets that exist or arrive with the package.
                            config: [
                                {
                                    name: 'shipping.bundle.yml',
                                    content: yaml.dump({ type: 'bundle', _hid: 'Bundle.60225c7f7b6d3248e45a5f00', name: 'shipping', label: 'Shipping' }),
                                },
                                {
                                    name: 'parcel.entity.yml',
                                    content: yaml.dump({
                                        type: 'entity', _hid: 'Entity.5e46457051e6aab371ec7777',
                                        bundle: 'Bundle.60225c7f7b6d3248e45a5f00', name: 'parcel', label: 'Parcel', fields: {},
                                    }),
                                },
                            ],
                            migrations: [
                                {
                                    name: '0001__old.migration.yml',
                                    content: 'bundle: shipping\nversion: 1.0.0\nlabel: Already part of this environment\noperations:\n  - action: ensureField\n    params: { entity: parcel, name: weight, bundle: shipping }\n',
                                },
                                {
                                    name: '0002__new.migration.yml',
                                    content: 'bundle: shipping\nversion: 1.4.0\nlabel: The step this environment is missing\noperations:\n  - action: ensureField\n    params: { entity: parcel, name: grossWeight, bundle: shipping }\n',
                                },
                            ],
                        });
                        // The test environment reviewed and completed the update; its yml travelled.
                        await app.getUpdateInfo(id);
                        const values = app.getAppById(id).values;
                        const consent = String(values.updateChecksum);
                        values.installationChecksum = consent;
                        values.updateChecksum = undefined;
                        values.installedVersion = '1.4.0';
                        values.version = '1.4.0';
                        // This environment: complete at 1.0.0, user and credentials in place.
                        versions.set('shipping-svc', '1.0.0');
                        writeCredentialsFile();
                        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
                        const dao = test.spy(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async () => []);

                        registerOnCandidate(app, '1.4.0');
                        await (app as unknown as { _reconcileService(hid: string): Promise<void> })._reconcileService(id);

                        const after = app.getAppById(id).values;
                        expect(after.installedVersion).toBe('1.4.0');
                        // The consent it verified against survives — a reconcile must never blank it.
                        expect(after.installationChecksum).toBe(consent);
                        expect(runtime.getContainer(String(after.containerId))?.spec.name).toBe('shipping-svc');
                        expect(versions.get('shipping-svc')).toBe('1.4.0');
                        // Exactly the missing stretch ran: (1.0.0, 1.4.0] — not the 1.0.0 history.
                        const applied = test.mocks.MigrationService.createAndApplyMigration.mock.calls
                            .map((call) => String(call[2]));
                        expect(applied).toEqual(['The step this environment is missing']);

                        dao.mockRestore();
                        countUsers.mockRestore();
                        restore();
                    });


                    // The gate must not trust the version field alone: a deployed record already
                    // carries the target as its version, and only a report that ARRIVED after the
                    // candidate started proves the new image actually runs.
                    it('fails the reconcile-update when the candidate never reports, old state kept', async () => {
                        const { versions, restore } = trackerStub();
                        const { app, id } = await installed();
                        packaged({ version: '1.4.0' });
                        await app.getUpdateInfo(id);
                        const values = app.getAppById(id).values;
                        values.installationChecksum = String(values.updateChecksum);
                        values.updateChecksum = undefined;
                        values.installedVersion = '1.4.0';
                        values.version = '1.4.0';
                        versions.set('shipping-svc', '1.0.0');
                        writeCredentialsFile();
                        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
                        nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, updateConfirmTimeoutMs: 400 });

                        // No candidate registration — the broken-image case. The loop swallows the
                        // failure; the marker must NOT advance, so the next sweep tries again.
                        await app.reconcileServices();

                        expect(versions.get('shipping-svc')).toBe('1.0.0');
                        expect(String(app.getAppById(id).values.containerId ?? '')).toBe('');

                        countUsers.mockRestore();
                        restore();
                    });


                    // `version` is registration-owned — a surviving old container re-registers its
                    // own over the deployed value. The consent compare targets what was consented.
                    it('installs against the consented target even when an old container re-registered its version', async () => {
                        const { versions, restore } = trackerStub();
                        const { app, id } = await deployedRecord();
                        const record = app.getAppById(id);
                        const list = app.getApps().data;
                        list[list.findIndex((entry) => entry._hid.toString() === id)] = new AppSchema()
                            .build({ ...record.values, version: '0.9.0' }, record.values) as unknown as App;
                        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 0);
                        const createUser = test.spy(UserService.getInstance(), 'createUser').mockImplementation(async () => null as never);

                        await app.reconcileServices();

                        expect(createUser).toHaveBeenCalledTimes(1);
                        expect(String(app.getAppById(id).values.installedVersion)).toBe('1.0.0');
                        expect(versions.get('shipping-svc')).toBe('1.0.0');

                        countUsers.mockRestore();
                        createUser.mockRestore();
                        restore();
                    });


                    // A behind environment whose credentials file broke must still run its UPDATE —
                    // skipping the data migrations over a corrupt file is the one unrecoverable
                    // outcome. The credentials repair is the NEXT sweep's install-reuse pass.
                    it('runs the update, not a reinstall, when a behind environment lost its credentials file', async () => {
                        const { versions, restore } = trackerStub();
                        const { app, id } = await installed();
                        packaged({ version: '1.4.0' }, {
                            config: [
                                {
                                    name: 'shipping.bundle.yml',
                                    content: yaml.dump({ type: 'bundle', _hid: 'Bundle.60225c7f7b6d3248e45a5f00', name: 'shipping', label: 'Shipping' }),
                                },
                                {
                                    name: 'parcel.entity.yml',
                                    content: yaml.dump({
                                        type: 'entity', _hid: 'Entity.5e46457051e6aab371ec7777',
                                        bundle: 'Bundle.60225c7f7b6d3248e45a5f00', name: 'parcel', label: 'Parcel', fields: {},
                                    }),
                                },
                            ],
                            migrations: [{
                                name: '0002__new.migration.yml',
                                content: 'bundle: shipping\nversion: 1.4.0\nlabel: The gap that must not be skipped\noperations:\n  - action: ensureField\n    params: { entity: parcel, name: grossWeight, bundle: shipping }\n',
                            }],
                        });
                        await app.getUpdateInfo(id);
                        const values = app.getAppById(id).values;
                        values.installationChecksum = String(values.updateChecksum);
                        values.updateChecksum = undefined;
                        values.installedVersion = '1.4.0';
                        values.version = '1.4.0';
                        versions.set('shipping-svc', '1.0.0');
                        const directory = Path.join(dataPath, 'shipping-svc', 'configuration');
                        Fs.mkdirSync(directory, { recursive: true });
                        Fs.writeFileSync(Path.join(directory, 'config.json'), 'not json at all');
                        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
                        const createUser = test.spy(UserService.getInstance(), 'createUser').mockImplementation(async () => null as never);
                        const dao = test.spy(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async () => []);

                        registerOnCandidate(app, '1.4.0');
                        await (app as unknown as { _reconcileService(hid: string): Promise<void> })._reconcileService(id);

                        expect(createUser).not.toHaveBeenCalled();
                        const applied = test.mocks.MigrationService.createAndApplyMigration.mock.calls.map((call) => String(call[2]));
                        expect(applied).toContain('The gap that must not be skipped');
                        expect(versions.get('shipping-svc')).toBe('1.4.0');

                        dao.mockRestore();
                        countUsers.mockRestore();
                        createUser.mockRestore();
                        restore();
                    });


                    it('starts a gone container when in sync, but never a different version', async () => {
                        const { versions, restore } = trackerStub();
                        const { app, id } = await deployedRecord();
                        versions.set('shipping-svc', '1.0.0');
                        writeCredentialsFile();
                        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);

                        // In sync, container gone, image still the installed version — brought back.
                        await app.reconcileServices();
                        const started = app.getAppById(id).values;
                        expect(runtime.getContainer(String(started.containerId))?.spec.name).toBe('shipping-svc');

                        // The image moved on while the record stays at 1.0.0 — not the reconciler's call.
                        await runtime.remove(String(started.containerId));
                        started.containerId = '';
                        packaged({ version: '1.4.0' });
                        await app.reconcileServices();
                        expect(String(app.getAppById(id).values.containerId ?? '')).toBe('');

                        countUsers.mockRestore();
                        restore();
                    });


                    it('refuses to act when the image does not hash to the travelled consent', async () => {
                        const { restore } = trackerStub();
                        const { app, id } = await deployedRecord();
                        // Rebuilt, not mutated: the instance copies its checksum at build time, and
                        // a deployed yml arrives exactly like this — as a freshly built record.
                        const record = app.getAppById(id);
                        const list = app.getApps().data;
                        list[list.findIndex((entry) => entry._hid.toString() === id)] = new AppSchema()
                            .build({ ...record.values, installationChecksum: 'deadbeef'.repeat(8) }, record.values) as unknown as App;
                        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 0);
                        const createUser = test.spy(UserService.getInstance(), 'createUser').mockImplementation(async () => null as never);
                        const systemLog = test.spy(SystemLogMessageService.getInstance(), 'log').mockImplementation(() => ({} as never));

                        await app.reconcileServices();

                        expect(createUser).not.toHaveBeenCalled();
                        expect(String(app.getAppById(id).values.containerId ?? '')).toBe('');
                        // The refused convergence is a named entry in the system log, not a silent skip.
                        expect(systemLog).toHaveBeenCalledWith(expect.objectContaining({ variant: 'error' }));

                        systemLog.mockRestore();
                        countUsers.mockRestore();
                        createUser.mockRestore();
                        restore();
                    });


                    it('does nothing when reconcileOnBoot is off', async () => {
                        const { restore } = trackerStub();
                        const { app } = await deployedRecord();
                        nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, reconcileOnBoot: false });
                        const createUser = test.spy(UserService.getInstance(), 'createUser').mockImplementation(async () => null as never);

                        await app.reconcileServices();

                        expect(createUser).not.toHaveBeenCalled();
                        createUser.mockRestore();
                        restore();
                    });
                });
            });
        });
    });

    describe('install app', () => {
        const mockResponse: IAppInstallation = {
            configurations: [],
            permissions: [],
        };
        const axiosGetMock = jest.spyOn(Axios, 'get').mockImplementation(async (host) => {
            return { data: mockResponse };
        });
        const axiosPostMock = jest.spyOn(Axios, 'post').mockImplementation(async () => null);

        beforeEach(async () => {
            test.spy(UserService.getInstance(), 'createRole').mockImplementation(() => null);
            test.spy(UserService.getInstance(), 'createUser').mockImplementation(() => null);
            // The user step counts existing users under the app address before creating one; a
            // fresh install finds none.
            test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 0);
        });

        afterEach(() => {
            axiosGetMock.mockClear();
            axiosPostMock.mockClear();
        });

        beforeAll(async () => {
            await AppService.getInstance().init();
            const mockApp: IApp = {
                _hid: 'App.5e464570b8bb5fe826741111',
                label: 'New App',
                name: 'new App',
                type: 'app',
                bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                host: '127.0.0.1:1111',
                port: 1111,
                version: 'v1',
                endpoints: [
                ]
            };
            await AppService.getInstance().registerApp(mockApp);
        });

        it('should get install info for an app', async () => {
            // Arrange
            const appService = AppService.getInstance();
            await appService.init();
            // Act
            const installInfo = await appService.getInstallInfo(app1._hid.toString());

            // Assert — the manifest as delivered, plus what only the core can add: the notes for
            // the version being installed (none here), what each delivered object would change,
            // and the migrations that will run — none, a fresh install applies no history.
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

            await expect(appService.installApp(app1._hid.toString()))
                .rejects.toThrow(/delivered twice/);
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


        /**
         * The order the whole rework is for: a managed app's container is created by the
         * installation, at the end of it, and not before. Everything here is downstream of that.
         */
        describe('a managed app', () => {
            const IMAGE = 'ghcr.io/acme/shipping:1.0.0';
            const WORKDIR = '/repo/apps/apps/shipping';

            let runtime: FakeContainerRuntime;
            let dataPath: string;

            beforeEach(async () => {
                runtime = new FakeContainerRuntime();
                ContainerRuntimeService.getInstance().setRuntime(runtime);

                // The install writes the app's credentials to disk, so it needs a disk.
                dataPath = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'herp-apps-'));
                nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath });

                runtime.workingDirectories.set(IMAGE, WORKDIR);
                runtime.imageFiles.set(IMAGE, new Map([[`${WORKDIR}/manifest.yml`, [{
                    name: 'manifest.yml',
                    content: yaml.dump({
                        name: 'shipping-svc',
                        label: 'Shipping',
                        hid: 'App.5e464570b8bb5fe826744444',
                        bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                        version: '1.0.0',
                    }),
                }]]]));
            });

            afterEach(() => {
                ContainerRuntimeService.getInstance().setRuntime(undefined);
                nconf.set('containerRuntime', undefined);
                Fs.rmSync(dataPath, { recursive: true, force: true });
            });

            /** Add the app and install it, the way an operator does. */
            const install = async (): Promise<{ app: AppService; id: string }> => {
                const app = AppService.getInstance();
                const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
                await app.awaitProvisioning(provisioningId);

                const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;
                const id = added._hid.toString();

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


            /** The connection the install left in the folder the container will mount. */
            const writtenConnection = (): Record<string, unknown> => {
                const file = Path.join(dataPath, 'shipping-svc', 'configuration', 'config.json');
                const written = JSON.parse(Fs.readFileSync(file, 'utf8')) as {
                    app: { connection: Record<string, unknown> };
                };
                return written.app.connection;
            };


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


            it('starts, stops and restarts the container and persists the status', async () => {
                const { app, id } = await install();

                expect((await app.stopService(id)).containerStatus).toBe('exited');
                expect((await app.startService(id)).containerStatus).toBe('running');
                expect((await app.restartService(id)).containerStatus).toBe('running');
            });


            // The developer loop: a rebuild under the same tag is invisible to the version-keyed
            // update — redeploy recreates the container from the image as it is on this host,
            // without touching configuration, credentials or consent.
            it('redeploys the container from the current image', async () => {
                const { app, id } = await install();
                const before = String(app.getAppById(id).values.containerId);

                const { containerId } = await app.redeployService(id);

                expect(containerId).not.toBe(before);
                expect(runtime.getContainer(before)).toBeUndefined();
                expect(runtime.getContainer(containerId)?.spec.name).toBe('shipping-svc');
                expect(app.getAppById(id).values).toMatchObject({
                    containerId,
                    containerStatus: 'running',
                    installedVersion: '1.0.0',
                });
            });


            // Redeploy is strictly the same-version loop: an image carrying another version is an
            // update, and running it here would pre-arm the version report the update's candidate
            // gate later relies on.
            it('refuses to redeploy an image that carries a different version', async () => {
                const { app, id } = await install();
                runtime.imageFiles.set(IMAGE, new Map([[`${WORKDIR}/manifest.yml`, [{
                    name: 'manifest.yml',
                    content: yaml.dump({
                        name: 'shipping-svc',
                        label: 'Shipping',
                        hid: 'App.5e464570b8bb5fe826744444',
                        bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                        version: '1.4.0',
                    }),
                }]]]));

                await expect(app.redeployService(id)).rejects.toThrow(/that is an update/);
            });


            // The same failure protocol as the update's swap: the old container is gone once the
            // run fails, and a dead id on the record would make every later call lie.
            it('clears the container reference when a redeploy run fails', async () => {
                const { app, id } = await install();
                const originalRun = runtime.run.bind(runtime);
                runtime.run = async () => { throw new AppError('runtimeError', 'no disk left'); };

                await expect(app.redeployService(id)).rejects.toThrow('no disk left');

                expect(app.getAppById(id).values).toMatchObject({
                    containerId: '',
                    containerStatus: 'removed',
                });
                runtime.run = originalRun;
            });


            // Ingress is the app asking; publishing is the operator answering. The tests below are
            // about who decides what: the app names the listener, never the host port, and nothing
            // it says opens anything by itself.
            describe('published ports', () => {

                /** Re-state the image manifest with an ingress declaration. */
                const withIngress = (ingress: Array<Record<string, unknown>>) => {
                    runtime.imageFiles.set(IMAGE, new Map([[`${WORKDIR}/manifest.yml`, [{
                        name: 'manifest.yml',
                        content: yaml.dump({
                            name: 'shipping-svc',
                            label: 'Shipping',
                            hid: 'App.5e464570b8bb5fe826744444',
                            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                            version: '1.0.0',
                            ingress,
                        }),
                    }]]]));
                };


                it('publishes nothing for an app whose ports nobody mapped', async () => {
                    withIngress([{ port: 6100, label: 'WebDAV endpoint' }]);
                    const { app, id } = await install();

                    const container = runtime.getContainer(String(app.getAppById(id).values.containerId));
                    expect(container?.spec.ports).toBeUndefined();
                });


                // The mapping is the operator's, and it reaches docker exactly as given — including
                // the interface, which is what keeps one app off the outward-facing network.
                it('binds a mapped port on the interface the operator named, at the next container run', async () => {
                    withIngress([{ port: 6100, label: 'WebDAV endpoint' }]);
                    const { app, id } = await install();

                    await app.setPublishedPorts(id, [{ container: 6100, host: 8443, bindAddress: '10.0.0.5' }]);
                    const { containerId } = await app.redeployService(id);

                    expect(runtime.getContainer(containerId)?.spec.ports).toEqual([
                        { container: 6100, host: 8443, protocol: 'tcp', bindAddress: '10.0.0.5' },
                    ]);
                });


                it('refuses a port the app does not serve', async () => {
                    withIngress([{ port: 6100, label: 'WebDAV endpoint' }]);
                    const { app, id } = await install();

                    await expect(app.setPublishedPorts(id, [{ container: 22, host: 22 }]))
                        .rejects.toThrow(/does not serve 22\/tcp/);
                });


                it('refuses a host port that is not one', async () => {
                    withIngress([{ port: 6100, label: 'WebDAV endpoint' }]);
                    const { app, id } = await install();

                    await expect(app.setPublishedPorts(id, [{ container: 6100, host: 70000 }]))
                        .rejects.toThrow(/is not a host port/);
                });


                // Docker would refuse this too — when the container is created, with the old one
                // already gone. Here it is a message in a form instead of a failed deployment.
                it('refuses a host port another app already publishes, unless they bind different interfaces', async () => {
                    withIngress([{ port: 6100, label: 'WebDAV endpoint' }]);
                    const { app, id } = await install();
                    await app.setPublishedPorts(id, [{ container: 6100, host: 8443, bindAddress: '10.0.0.5' }]);

                    const other = 'ghcr.io/acme/backup:1.0.0';
                    runtime.workingDirectories.set(other, WORKDIR);
                    runtime.imageFiles.set(other, new Map([[`${WORKDIR}/manifest.yml`, [{
                        name: 'manifest.yml',
                        content: yaml.dump({
                            name: 'backup-svc',
                            label: 'Backup',
                            hid: 'App.5e464570b8bb5fe826745555',
                            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                            version: '1.0.0',
                            ingress: [{ port: 6100, label: 'Backup client API' }],
                        }),
                    }]]]));
                    const { provisioningId } = app.addManagedApp({ image: other, name: 'backup-svc' });
                    await app.awaitProvisioning(provisioningId);
                    const backupId = app.getApps().data.find((entry) => entry.name === 'backup-svc')!._hid.toString();

                    // Same interface: taken. "All interfaces" overlaps with the bound one, so it is
                    // taken as well — which is exactly why an unbound default collides most.
                    await expect(app.setPublishedPorts(backupId, [{ container: 6100, host: 8443, bindAddress: '10.0.0.5' }]))
                        .rejects.toThrow(/already published by/);
                    await expect(app.setPublishedPorts(backupId, [{ container: 6100, host: 8443 }]))
                        .rejects.toThrow(/already published by/);

                    // A different interface is a different binding — docker allows it, so this does.
                    await expect(app.setPublishedPorts(backupId, [{ container: 6100, host: 8443, bindAddress: '192.168.0.9' }]))
                        .resolves.toBeDefined();
                });
            });


            // A consent recorded under the old integrity format can never verify — the message must
            // say that, not claim the package changed.
            it('names the legacy consent format instead of claiming the package changed', async () => {
                const { app, id } = await install();
                app.getAppById(id).values.installationChecksum = '$2b$10$legacy-bcrypt-hash';

                await expect(app.reapplyConfiguration(id)).rejects.toThrow(/predates the current integrity format/);
            });


            it('refuses to redeploy an app that is not installed', async () => {
                const app = AppService.getInstance();
                const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
                await app.awaitProvisioning(provisioningId);
                const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;

                await expect(app.redeployService(added._hid.toString())).rejects.toThrow(/not installed/);
            });


            // Drift repair works only under the consent on record: the unchanged package re-applies,
            // a changed one is refused towards the update path.
            it('reapplies the delivered configuration only while the package matches the consent', async () => {
                const { app, id } = await install();

                await expect(app.reapplyConfiguration(id)).resolves.toEqual({ reapplied: true });

                // The package changes without a review (a new permission — part of the consented
                // payload) — refused, with the way forward named.
                runtime.imageFiles.set(IMAGE, new Map([[`${WORKDIR}/manifest.yml`, [{
                    name: 'manifest.yml',
                    content: yaml.dump({
                        name: 'shipping-svc',
                        label: 'Shipping',
                        hid: 'App.5e464570b8bb5fe826744444',
                        bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                        version: '1.0.0',
                        permissions: [{ label: 'Everything', type: 'allow', schema: 'Content__shipping', actions: ['all'] }],
                    }),
                }]]]));

                await expect(app.reapplyConfiguration(id)).rejects.toThrow(/no longer matches/);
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
                expect(iconHid).toMatch(/^Content__system__assets\./);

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


            // The installation backwards: container gone, connection taken out of the config file
            // (the operator's other keys survive), access removed, record flipped last — and the
            // node palette follows. Configuration, migrations and data are deliberately not here.
            it('uninstalls: container, credentials and access go, the record stays reinstallable', async () => {
                Fs.mkdirSync(Path.join(dataPath, 'shipping-svc', 'configuration'), { recursive: true });
                Fs.writeFileSync(
                    Path.join(dataPath, 'shipping-svc', 'configuration', 'config.json'),
                    JSON.stringify({ app: { server: { port: 7000 } } }),
                );
                const { app, id } = await install();
                const containerId = String(app.getAppById(id).values.containerId);
                const removeUsers = test.spy(UserService.getInstance(), 'deleteServiceUsers').mockImplementation(async () => 1);

                await expect(app.uninstallService(id)).resolves.toEqual({ uninstalled: true });

                expect(runtime.getContainer(containerId)).toBeUndefined();
                expect(removeUsers).toHaveBeenCalledWith('shipping-svc@herp.app');

                const config = JSON.parse(Fs.readFileSync(Path.join(dataPath, 'shipping-svc', 'configuration', 'config.json'), 'utf8'));
                expect(config.app.connection).toBeUndefined();
                expect(config.app.server.port).toBe(7000);

                expect(app.getAppById(id).values).toMatchObject({ installed: false });
                const values = app.getAppById(id).values;
                expect(values.installedVersion).toBeUndefined();
                expect(values.installationChecksum).toBeUndefined();
                expect(values.containerId).toBeUndefined();
                // Image and alias stay — a reinstall is one review away.
                expect(values.image).toBe(IMAGE);
                expect(values.alias).toBe('shipping-svc');
            });


            // A failed uninstall is retried by running it again: every step treats "already gone"
            // as done, and the record stays installed until everything fallible ran.
            it('retries a failed uninstall from where it stopped', async () => {
                const { app, id } = await install();
                test.spy(UserService.getInstance(), 'deleteServiceUsers')
                    .mockImplementationOnce(async () => { throw new AppError('runtimeError', 'mongo hiccup'); })
                    .mockImplementation(async () => 0);

                await expect(app.uninstallService(id)).rejects.toThrow('mongo hiccup');
                expect(app.getAppById(id).values.installed).toBe(true);

                await expect(app.uninstallService(id)).resolves.toEqual({ uninstalled: true });
                expect(app.getAppById(id).values.installed).toBe(false);
            });


            it('refuses to uninstall what is not installed, and to remove what is', async () => {
                const app = AppService.getInstance();
                const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
                await app.awaitProvisioning(provisioningId);
                const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;

                await expect(app.uninstallService(added._hid.toString())).rejects.toThrow(/not installed/);

                added.values.installed = true;
                await expect(app.removeService(added._hid.toString())).rejects.toThrow(/uninstall it first/);
            });


            it('removes an uninstalled app from the list, and a reinstall works before that', async () => {
                const { app, id } = await install();
                test.spy(UserService.getInstance(), 'deleteServiceUsers').mockImplementation(async () => 1);
                await app.uninstallService(id);

                // The full circle: uninstall → reinstall — the record still carries image and alias.
                await app.getInstallInfo(id);
                await app.installApp(id);
                expect(app.getAppById(id).values.installed).toBe(true);

                await app.uninstallService(id);
                await app.removeService(id);
                expect(app.getAppById(id)).toBeUndefined();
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
        });
    });
});
