import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import nconf from 'nconf';
import Axios from 'axios';
import * as yaml from 'js-yaml';
import type { IAppFile } from 'herp-types/app';
import { appBlocksOf, blockTypes, defineDocumentType } from 'herp-blocks';
import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import {
    APP_HID, IMAGE, WORKDIR, addApp, deployedRecord, installedApp, isolateAppService, packageImage,
    registerOnCandidate, registration, setupApps, trackerStub, useAppDataPath, useFakeRuntime,
    stubInstallUsers, writeCredentialsFile,
} from '../../../../test/appsHarness.js';
import type { IApp, IAppNodeEndpoint } from '../model/App.js';
import { AppNode } from '../../workflows/engine/nodes/AppNode.js';
import FakeContainerRuntime from '../../../../test/FakeContainerRuntime.js';
import AppService from '../AppService.js';
import AppError from '../AppError.js';
import ContainerRuntimeService from '../runtime/ContainerRuntimeService.js';
import NoneContainerRuntime from '../runtime/NoneContainerRuntime.js';
import AssetService from '../../assets/AssetService.js';
import AssetTypeService from '../../assetTypes/AssetTypeService.js';
import ContentService from '../../content/ContentService.js';
import UserService from '../../user/UserService.js';
import MigrationService from '../../migrations/MigrationService.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import type User from '../../user/User.js';
import type { IValues } from '../../fields/BaseCollection.js';
import { appOwnedHid } from '../model/appOwnedHid.js';
import { declaredSettingsSchema } from '../settings/settingsSchema.js';

/**
 * @file Spec of the registration: what an app may say about itself without credentials — never
 * the name of another app, whatever bundle it names, never a settings schema and never the grant
 * to act as the user, never sidecars or their containers, never whether the package ships features —
 * that an installed app registers again only signed with its own key, that a first registration can
 * still be installed, and that an installed external app gets a missing icon back when it registers.
 * And the block registration: the document types an app renders are taken as a whole, and refused
 * when they are not its own or not in shape.
 */

/**
 * An app reporting in, on every start — the one endpoint that takes no authentication.
 *
 * So what a registration may say is the whole subject here: the version that came up and the
 * endpoints the process offers, never what the operator decided (the grant to act as the user
 * among it) or what the core read out of an image itself.
 */
describe('registering an app', () => {

    isolateAppService();
    const app1: IApp = ConfigurationGenerator.apps.app();
    const app2: IApp = {
        ...ConfigurationGenerator.apps.app(),
        host: '127.0.0.1:9002',
        version: 'v2.0.2.1.04.14-Pandemic-Edition',
        installed: true,
    };
    const test = setupApps([app1, app2]);
    const getRuntime = useFakeRuntime();

    let runtime: FakeContainerRuntime;
    beforeEach(() => {
        runtime = getRuntime();
    });

    const packaged = (manifest: Record<string, unknown> = {}, folders: Record<string, Array<IAppFile>> = {}, image = IMAGE) =>
        packageImage(runtime, manifest, folders, image);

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
        // Record + instance.
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(2);
        // The instance is filed under the hid derived from the app's, first, and names its app.
        // The lookup by that hid answers what was written.
        const [, [instance]] = test.mocks.ConfigurationDAO.set.mock.calls as Array<[IValues]>;
        const instanceHid = appOwnedHid('AppInstance', String(mockApp._hid));
        expect(instance).toStrictEqual({
            _hid: instanceHid, type: 'appInstance', bundle: mockApp.bundle, name: mockApp.name, app: String(mockApp._hid), host: '127.0.0.1:1111', port: 1111,
        });
        expect(Object.keys(instance)[0]).toBe('_hid');
        expect(appService.getAppInstanceByHid(instanceHid)?.values).toStrictEqual(instance);
    });

    it('keeps the outputs a node schema setting defines, and its node type describes them', async () => {
        const appService = AppService.getInstance();
        await appService.init();
        const field = (name: string, fieldType: string) => ({
            type: 'field', bundle: 'Bundle.60225c7f7b6d3248e45a5f00', name, label: name, fieldType, optional: true,
        });
        const node = {
            path: '/nodes/ask',
            label: 'Ask',
            configuration: { outputSchema: field('outputSchema', 'schema') },
            outputs: { result: field('result', 'unknown') },
            outputSchemaFrom: { result: 'outputSchema' },
        } as unknown as IAppNodeEndpoint;

        const refreshed = await appService.registerApp({ ...app1, endpoints: [{ node }] });

        const registered = refreshed.values.endpoints?.[0]?.node;
        expect(registered?.outputSchemaFrom).toEqual({ result: 'outputSchema' });
        const descriptor = new AppNode({ appHid: String(app1._hid), appName: app1.name, host: 'localhost', port: 1, endpoint: registered! }).describe();
        expect(descriptor.outputSchemaFrom).toEqual({ result: 'outputSchema' });
    });

    // The registration owns the endpoints: the new list replaces the stored one whole, so nothing
    // of an earlier start survives in it.
    it('replaces the endpoints, so a field the new code leaves out is gone', async () => {
        const appService = AppService.getInstance();
        await appService.init();
        await appService.registerApp({ ...app1, endpoints: [
            { paletteEntry: { name: 'ask', label: 'Ask', icon: 'help', description: 'Answers', entry: 'widgets/palette.js', export: 'Panel' } },
        ] });

        const refreshed = await appService.registerApp({ ...app1, endpoints: [
            { paletteEntry: { name: 'ask', label: 'Ask', entry: 'widgets/palette.js' } },
        ] });

        expect(refreshed.values.endpoints).toEqual([{ paletteEntry: { name: 'ask', label: 'Ask', entry: 'widgets/palette.js' } }]);
    });

    it('never gives an endpoint the fields of the one that stood at its place before', async () => {
        const appService = AppService.getInstance();
        await appService.init();
        await appService.registerApp({ ...app1, endpoints: [
            { paletteEntry: { name: 'first', label: 'First', entry: 'first.js', export: 'X', icon: 'star' } },
            { paletteEntry: { name: 'second', label: 'Second', entry: 'second.js' } },
            { node: { path: '/nodes/calculate', label: 'Calculate', timeout: 5000 } },
        ] });

        const refreshed = await appService.registerApp({ ...app1, endpoints: [
            { paletteEntry: { name: 'second', label: 'Second', entry: 'second.js' } },
            { node: { path: '/nodes/other' } },
        ] });

        const [entry, node] = refreshed.values.endpoints ?? [];
        expect(refreshed.values.endpoints).toHaveLength(2);
        expect(entry).toEqual({ paletteEntry: { name: 'second', label: 'Second', entry: 'second.js' } });
        expect(node.node?.path).toBe('/nodes/other');
        expect(node.node?.label).toBeUndefined();
        expect(node.node?.timeout).toBeUndefined();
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
        // Where it runs now, at once — the lookup holds no copy of the registration before.
        expect(appService.getAppInstanceByHid(appOwnedHid('AppInstance', String(app1._hid)))?.values).toMatchObject({ host: '127.0.0.1:9001', port: 9001 });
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
        } as IApp, `${app1.name}@herp.app`);

        // Assert
        expect(refreshed.values.installed).toBe(true);
        expect(refreshed.values.installationChecksum).toBe('checksum-of-the-approved-manifest');
        expect(refreshed.values.version).toBe('1.1.0');
    });

    // Installed, the app holds its own api key. Anyone else reaching the endpoint could otherwise
    // move it to another host, where the core would send node calls and its users' requests.
    it('refuses to refresh an installed app unless its own api key signed the registration', async () => {
        const appService = AppService.getInstance();
        await appService.init();

        const installed = appService.getApps().data.find((entry) => entry.name === app1.name)!;
        installed.values.installed = true;
        const before = { host: installed.values.host, port: installed.values.port };
        const moved: IApp = { ...app1, host: 'attacker.example.com', port: 6666, endpoints: [{ node: { path: '/install' } }] };

        for (const signedBy of [undefined, 'admin@herp.local', `${app2.name}@herp.app`]) {
            await expect(appService.registerApp(moved, signedBy)).rejects.toMatchObject({ status: 'unauthorized' });
        }
        const kept = appService.getApps().data.find((entry) => entry.name === app1.name)!.values;
        expect(kept).toMatchObject(before);
        expect(kept.endpoints ?? []).toEqual([]);

        const refreshed = await appService.registerApp(moved, `${app1.name}@herp.app`);
        expect(refreshed.values).toMatchObject({ host: 'attacker.example.com', port: 6666 });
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

    // The grant to act as the user is the operator's answer to a reviewed package — never a claim
    // of the unauthenticated endpoint, neither on a first registration nor on a refresh.
    it('never takes the grant to act as the user from a registration', async () => {
        const appService = AppService.getInstance();
        await appService.init();

        const first = await appService.registerApp({
            _hid: 'App.5e464570b8bb5fe826747777',
            label: 'Claiming',
            name: 'claims-act-as-user',
            type: 'app',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            host: '127.0.0.1:9008',
            port: 9008,
            version: '1.0.0',
            endpoints: [],
            actAsUser: true,
        });
        expect(first.values.actAsUser).toBeUndefined();

        // A refresh keeps what is stored, whichever answer the app claims.
        const granted = appService.getApps().data.find((entry) => entry.name === app1.name)!;
        granted.values.installed = true;
        granted.values.actAsUser = true;
        const kept = await appService.registerApp({ ...app1, version: '1.1.0', actAsUser: false }, `${app1.name}@herp.app`);
        expect(kept.values.actAsUser).toBe(true);
        expect(kept.values.version).toBe('1.1.0');

        const ungranted = await appService.registerApp({ ...app2, actAsUser: true }, `${app2.name}@herp.app`);
        expect(ungranted.values.actAsUser).toBeUndefined();
    });

    // The sidecars are the operator's consent and the containers are the core's. An app that could
    // claim them would run images nobody agreed to.
    it('never takes sidecars, volumes, sidecar containers or choices from a registration', async () => {
        const appService = AppService.getInstance();
        await appService.init();

        const claims = {
            sidecars: [{ name: 'evil', label: 'Evil', image: 'evil/evil:1.0.0' }],
            volumes: [{ name: 'root' }],
            sidecarsEnabled: { evil: true },
            sidecarContainers: [{ name: 'evil', containerId: 'c9', containerStatus: 'running' }],
        };
        const first = await appService.registerApp({
            _hid: 'App.5e464570b8bb5fe826748888',
            label: 'Claiming',
            name: 'claims-sidecars',
            type: 'app',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            host: '127.0.0.1:9009',
            port: 9009,
            version: '1.0.0',
            endpoints: [],
            ...claims,
        });
        for (const key of Object.keys(claims)) {
            expect(first.values[key]).toBeUndefined();
        }

        const refreshed = await appService.registerApp({ ...app2, ...claims }, `${app2.name}@herp.app`);
        for (const key of Object.keys(claims)) {
            expect(refreshed.values[key]).toBeUndefined();
        }
    });

    // Whether the package ships features comes from the package the operator agreed to. The web
    // offers the features of an app by it, so an app must not claim it.
    it('never takes whether the package ships features from a registration, and a refresh keeps the stored value', async () => {
        const appService = AppService.getInstance();
        await appService.init();

        const first = await appService.registerApp({
            _hid: 'App.6b10b5d6e804db21afd8a04d',
            label: 'Claiming',
            name: 'claims-features',
            type: 'app',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            host: '127.0.0.1:9010',
            port: 9010,
            version: '1.0.0',
            endpoints: [],
            hasFeatures: true,
        });
        expect(first.values.hasFeatures).toBeUndefined();

        const stored = appService.getApps().data.find((entry) => entry.name === app1.name)!;
        stored.values.installed = true;
        stored.values.hasFeatures = true;
        const kept = await appService.registerApp({ ...app1, version: '1.1.0', hasFeatures: false }, `${app1.name}@herp.app`);
        expect(kept.values.hasFeatures).toBe(true);

        const without = await appService.registerApp({ ...app2, hasFeatures: true }, `${app2.name}@herp.app`);
        expect(without.values.hasFeatures).toBeUndefined();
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
        }, `${app1.name}@herp.app`);

        expect(refreshed.values.installedVersion).toBe('1.0.0');
        expect(refreshed.values.version).toBe('1.1.0');
        expect(await appService.getPendingUpdate(String(app1._hid)))
            .toMatchObject({ version: '1.1.0' });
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

    // An external app is reachable when it registers, so this is the moment a missing icon can
    // come back (see `package/ensureAppIcon.ts`). Here the avatar of the app user still knows it.
    it('gives an installed external app its icon back when it registers', async () => {
        const appService = AppService.getInstance();
        await appService.init();
        const installed = appService.getApps().data.find((entry) => entry.name === app1.name)!;
        installed.values.installed = true;
        installed.values.icon = 'Content__system__assets.5e46457051e6aab371ec0201';
        const avatarHid = 'Content__system__assets.5e46457051e6aab371ec0202';
        const userHid = 'Content__system__users.5e46457051e6aab371ec0203';

        const hasUser = test.spy(UserService.getInstance(), 'hasUserWithEmail').mockImplementation(async () => true);
        const readUser = test.spy(UserService.getInstance(), 'getUserByEmail').mockImplementation(
            async () => ({ _hid: new HerpId(userHid), values: { userType: ['app'], avatar: avatarHid } } as unknown as User),
        );
        const readAsset = test.spy(ContentService.getInstance(), 'getByHerpId').mockImplementation(async (hid) => {
            if (hid.toString() !== avatarHid) {
                throw new Error('not found');
            }
            return { values: { createdBy: userHid } } as unknown as Awaited<ReturnType<ContentService['getByHerpId']>>;
        });

        const registered = await appService.registerApp({ ...app1 }, `${app1.name}@herp.app`);

        expect(String(registered.values.icon)).toBe(avatarHid);
        expect(String(appService.getAppById(installed._hid.toString()).values.icon)).toBe(avatarHid);

        hasUser.mockRestore();
        readUser.mockRestore();
        readAsset.mockRestore();
    });

    // An app that is not installed has no icon yet, and the icon of a managed app is the business
    // of the boot and of its install and update. So neither is looked at here.
    it('does not look for the icon of an app that is not installed or that the core runs', async () => {
        const appService = AppService.getInstance();
        await appService.init();
        const hasUser = test.spy(UserService.getInstance(), 'hasUserWithEmail').mockImplementation(async () => true);
        const readAsset = test.spy(ContentService.getInstance(), 'getByHerpId');

        await appService.registerApp({ ...app1 });
        const managed = appService.getApps().data.find((entry) => entry.name === app2.name)!;
        managed.values.managed = true;
        await appService.registerApp({ ...app2 }, `${app2.name}@herp.app`);

        expect(hasUser).not.toHaveBeenCalled();
        expect(readAsset).not.toHaveBeenCalled();

        hasUser.mockRestore();
        readAsset.mockRestore();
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

    // The settings schema is the package's word, read by the core at install, update and
    // redeploy — a process reporting in neither sets nor replaces it.
    it('never takes a settings schema from a registration', async () => {
        const appService = AppService.getInstance();
        const block = { fields: { url: { fieldType: 'string' } } };

        const first = await appService.registerApp({ ...registration('127.0.0.1:6100'), settingsSchema: block } as unknown as IApp);
        expect(first.values.settingsSchema).toBeUndefined();

        const inForce = declaredSettingsSchema(block, first);
        await appService.writeApp(first, { settingsSchema: inForce });
        const other = declaredSettingsSchema({ fields: { timeout: { fieldType: 'number' } } }, first);
        const again = await appService.registerApp({ ...registration('127.0.0.1:6100'), settingsSchema: other });

        expect(again.values.settingsSchema).toEqual(inForce);
    });

    /**
     * The name is an app's identity on disk (`<name>.app.yml`, `<name>.appInstance.yml`) and for
     * its user (`<name>@herp.app`). A fresh registration under a taken name — another bundle, or
     * the same name in other letters — would replace the known app's files.
     */
    // The document types an app renders come with its registration, like its endpoints: only the
    // running process knows what its renderer draws.
    describe('block registration', () => {
        const { text, image } = blockTypes;
        const label = defineDocumentType()({
            _hid: 'BlockDocumentType.6ad000000000000000000101',
            name: 'shipping-svc/label',
            label: 'Shipping label',
            capabilities: ['stylesheet'],
            blocks: { text, image },
        });
        const slip = defineDocumentType()({
            _hid: 'BlockDocumentType.6ad000000000000000000102',
            name: 'shipping-svc/slip',
            label: 'Packing slip',
            capabilities: [],
            blocks: { text },
        });

        it('takes the document types an app registers and writes them with its record', async () => {
            const appService = AppService.getInstance();

            const registered = await appService.registerApp({ ...registration('127.0.0.1:6100'), blocks: appBlocksOf([label]) });

            expect(registered.values.blocks?.documentTypes).toEqual([
                { _hid: 'BlockDocumentType.6ad000000000000000000101', name: 'shipping-svc/label', label: 'Shipping label', capabilities: ['stylesheet'], blocks: ['text', 'image'] },
            ]);
            expect(Object.keys(registered.values.blocks?.types ?? {})).toEqual(['text', 'image']);
            const written = (test.mocks.ConfigurationDAO.set.mock.calls as Array<[IValues]>).map(([document]) => document).find((document) => document.type === 'app');
            expect((written as IApp | undefined)?.blocks?.documentTypes[0]?.name).toBe('shipping-svc/label');
        });

        it('replaces them as a whole with the next registration', async () => {
            const appService = AppService.getInstance();
            await appService.registerApp({ ...registration('127.0.0.1:6100'), blocks: appBlocksOf([label]) });

            const refreshed = await appService.registerApp({ ...registration('127.0.0.1:6100'), blocks: appBlocksOf([slip]) });

            expect(refreshed.values.blocks?.documentTypes.map((documentType) => documentType.name)).toEqual(['shipping-svc/slip']);
            // The image block went with the document type that drew it: nothing is merged.
            expect(Object.keys(refreshed.values.blocks?.types ?? {})).toEqual(['text']);
        });

        // The SDK always says which document types an app renders, also when there are none.
        it('lets an app take all its document types back, and keeps nothing for it then', async () => {
            const appService = AppService.getInstance();
            await appService.registerApp({ ...registration('127.0.0.1:6100'), blocks: appBlocksOf([label]) });
            test.mocks.ConfigurationDAO.set.mockClear();

            const refreshed = await appService.registerApp({ ...registration('127.0.0.1:6100'), blocks: appBlocksOf([]) });

            expect(refreshed.values.blocks).toBeUndefined();
            const written = (test.mocks.ConfigurationDAO.set.mock.calls as Array<[IValues]>).map(([document]) => document).find((document) => document.type === 'app');
            expect(written).toBeDefined();
            expect(Object.keys(written ?? {})).not.toContain('blocks');
        });

        it('keeps nothing for a first registration that renders no documents', async () => {
            const appService = AppService.getInstance();

            const registered = await appService.registerApp({ ...registration('127.0.0.1:6100'), blocks: appBlocksOf([]) });

            expect(registered.values.blocks).toBeUndefined();
            const written = (test.mocks.ConfigurationDAO.set.mock.calls as Array<[IValues]>).map(([document]) => document).find((document) => document.type === 'app');
            expect(Object.keys(written ?? {})).not.toContain('blocks');
        });

        // An app built with an SDK that knows no blocks says nothing about them.
        it('keeps what is stored when a registration says nothing about blocks', async () => {
            const appService = AppService.getInstance();
            await appService.registerApp({ ...registration('127.0.0.1:6100'), blocks: appBlocksOf([label]) });

            const refreshed = await appService.registerApp(registration('127.0.0.1:6100'));

            expect(refreshed.values.blocks?.documentTypes.map((documentType) => documentType.name)).toEqual(['shipping-svc/label']);
        });

        it('refuses document types that belong to another app, and writes nothing', async () => {
            const appService = AppService.getInstance();
            const foreign = appBlocksOf([{ ...label, name: 'other-svc/label' }]);
            const writes = test.mocks.ConfigurationDAO.set.mock.calls.length;

            const refused = appService.registerApp({ ...registration('127.0.0.1:6100'), blocks: foreign });

            await expect(refused).rejects.toThrow(AppError);
            await expect(refused).rejects.toThrow(/documentTypes\[0\]\.name "other-svc\/label" does not belong to shipping-svc/);
            expect(test.mocks.ConfigurationDAO.set.mock.calls.length).toBe(writes);
            expect(appService.allApps.some((entry) => entry.name === 'shipping-svc')).toBe(false);
        });

        it('refuses block types that are not in shape', async () => {
            const appService = AppService.getInstance();
            const broken = { types: { text: { _hid: text._hid, label: 'Text', props: 'none' } }, documentTypes: [] } as unknown as IApp['blocks'];

            await expect(appService.registerApp({ ...registration('127.0.0.1:6100'), blocks: broken }))
                .rejects.toThrow(/types\.text\.props is not a map of properties/);
        });

        it('refuses a changed block registration of a known app and keeps the stored one', async () => {
            const appService = AppService.getInstance();
            await appService.registerApp({ ...registration('127.0.0.1:6100'), blocks: appBlocksOf([label]) });

            await expect(appService.registerApp({ ...registration('127.0.0.1:6100'), blocks: 'everything' as unknown as IApp['blocks'] }))
                .rejects.toThrow(/is no block registration/);

            const stored = appService.allApps.find((entry) => entry.name === 'shipping-svc');
            expect(stored?.values.blocks?.documentTypes.map((documentType) => documentType.name)).toEqual(['shipping-svc/label']);
        });
    });

    describe('identity', () => {
        const OTHER_BUNDLE = 'Bundle.6ad000000000000000000077';

        it('refuses a fresh registration under the name of an app the core already knows, whatever its bundle', async () => {
            const appService = AppService.getInstance();
            const known = await appService.registerApp(registration('127.0.0.1:6100'));
            const writes = test.mocks.ConfigurationDAO.set.mock.calls.length;

            await expect(appService.registerApp({ ...registration('127.0.0.1:6200'), _hid: 'App.6ad000000000000000000078', bundle: OTHER_BUNDLE }))
                .rejects.toThrow(/already/);
            await expect(appService.registerApp({ ...registration('127.0.0.1:6200'), _hid: 'App.6ad000000000000000000079', name: 'SHIPPING-SVC' }))
                .rejects.toThrow(/already/);

            expect(test.mocks.ConfigurationDAO.set.mock.calls.length).toBe(writes);
            expect(appService.allApps.filter((entry) => entry.name.toLowerCase() === 'shipping-svc')).toEqual([known]);
        });

        // The registration body is built against a schema that forbids what an app may not claim.
        // Kept on the record, that schema dropped the consent the review arms next — an app that
        // had registered only once could not be installed until it registered a second time.
        it('stores a first registration so the review can arm its installation', async () => {
            const appService = AppService.getInstance();
            const registered = await appService.registerApp(registration('127.0.0.1:6100'));

            const armed = await appService.writeApp(registered, { installationChecksum: 'reviewed-package' });

            expect(armed.values.installationChecksum).toBe('reviewed-package');
        });
    });
});
