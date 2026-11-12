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
    stubInstallUsers, writeCredentialsFile,
} from '../../../../test/appsHarness.js';
import type { IApp } from '../model/App.js';
import FakeContainerRuntime from '../runtime/FakeContainerRuntime.js';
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

/**
 * @file Installing an app: the operator's consent turning into everything the app is given — the
 * settings schema its package declares among it — and the order that makes it safe. The container
 * is the last step, so an install that fails halfway has never let the app's own code run; a
 * delivery the validation refuses, such as one naming a bundle or a document by something that is
 * no config name, writes nothing at all. The grant to act as the user is recorded only from the
 * package the operator reviewed.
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
