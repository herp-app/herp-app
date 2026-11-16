import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import nconf from 'nconf';
import Axios from 'axios';
import * as yaml from 'js-yaml';
import type { IAppFile } from 'herp-types/app';
import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import {
    APP_HID, IMAGE, WORKDIR, addApp, deployedRecord, installedApp, isolateAppService, packageImage,
    registerOnCandidate, registration, setupApps, trackerStub, useAppDataPath, useFakeRuntime,
    stubInstallUsers, watchAppStates, writeCredentialsFile,
} from '../../../../test/appsHarness.js';
import type { IApp } from '../model/App.js';
import FakeContainerRuntime from '../runtime/FakeContainerRuntime.js';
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
import type { IValues } from '../../fields/BaseCollection.js';
import { appOwnedHid } from '../model/appOwnedHid.js';

/**
 * @file The installation backwards: the access goes — the grant to act as the user with it —
 * everything describing or holding data stays. And removing, which is the separate second decision
 * that the app is not wanted at all. Through all of an app's life its instance document is looked
 * up as the last step left it. A finished uninstall tells the browser with `app:state`, and so does
 * one that failed after its container was removed.
 */
describe('uninstalling an app', () => {

    isolateAppService();
    const test = setupApps();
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
        const revokeAccess = test.spy(UserService.getInstance(), 'revokeAppUserAccess').mockImplementation(async () => 1);

        await expect(app.uninstallService(id)).resolves.toEqual({ uninstalled: true });

        expect(runtime.getContainer(containerId)).toBeUndefined();
        expect(revokeAccess).toHaveBeenCalledWith('shipping-svc@herp.app');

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

    it('announces the finished uninstall with app:state', async () => {
        const { app, id } = await install();
        test.spy(UserService.getInstance(), 'revokeAppUserAccess').mockImplementation(async () => 1);
        const before = appStates().length;

        await app.uninstallService(id);

        expect(appStates().slice(before)).toEqual([id]);
    });

    // The container is already gone when a later step fails, so open pages must hear of it.
    it('announces an uninstall that failed after the container step', async () => {
        const { app, id } = await install();
        test.spy(UserService.getInstance(), 'revokeAppUserAccess').mockImplementation(async () => {
            throw new Error('the user store is down');
        });
        const before = appStates().length;

        await expect(app.uninstallService(id)).rejects.toThrow('the user store is down');

        expect(appStates().slice(before)).toEqual([id]);
    });

    // The grant to act as the user is access like the api keys: it goes with the installation,
    // and a reinstall asks the operator again.
    it('takes the grant to act as the user with the installation', async () => {
        packaged({ actAsUser: true });
        const { app, id } = await install();
        expect(app.getAppById(id).values.actAsUser).toBe(true);
        test.spy(UserService.getInstance(), 'revokeAppUserAccess').mockImplementation(async () => 1);

        await expect(app.uninstallService(id)).resolves.toEqual({ uninstalled: true });

        expect(app.getAppById(id).values).toMatchObject({ installed: false });
        expect(app.getAppById(id).values.actAsUser).toBeUndefined();
    });

    it('takes the public api with the installation', async () => {
        packaged({ publicApi: { prefix: 'shop' } });
        const { app, id } = await install();
        expect(app.getAppById(id).values.publicApiPrefix).toBe('shop');
        test.spy(UserService.getInstance(), 'revokeAppUserAccess').mockImplementation(async () => 1);

        await expect(app.uninstallService(id)).resolves.toEqual({ uninstalled: true });

        expect(app.getAppById(id).values.publicApiPrefix).toBeUndefined();
    });

    // A failed uninstall is retried by running it again: every step treats "already gone"
    // as done, and the record stays installed until everything fallible ran.
    it('retries a failed uninstall from where it stopped', async () => {
        const { app, id } = await install();
        test.spy(UserService.getInstance(), 'revokeAppUserAccess')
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
        test.spy(UserService.getInstance(), 'revokeAppUserAccess').mockImplementation(async () => 1);
        await app.uninstallService(id);

        // The full circle: uninstall → reinstall — the record still carries image and alias.
        await app.getInstallInfo(id);
        await app.installApp(id);
        expect(app.getAppById(id).values.installed).toBe(true);

        await app.uninstallService(id);
        await app.removeService(id);
        expect(app.getAppById(id)).toBeUndefined();
    });

    // The instance document is looked up by its hid, derived from the app's, over the apps as they
    // are now. There is no map that a step could leave behind. After every step it is what that
    // step wrote, and a removed app has none.
    it('answers the app\'s instance as each step left it: add, install, update, uninstall, remove', async () => {
        const instanceHid = appOwnedHid('AppInstance', APP_HID);
        const lastWritten = (): IValues | undefined => test.mocks.ConfigurationDAO.set.mock.calls
            .map(([data]) => data as IValues)
            .filter((data) => data.type === 'appInstance')
            .at(-1);

        const { app, id } = await addApp(runtime, { package: false });
        const instanceOf = () => app.getAppInstanceByHid(instanceHid)?.values;
        expect(id).toBe(APP_HID);
        expect(instanceOf()).toMatchObject({ _hid: instanceHid, type: 'appInstance', name: 'shipping-svc', app: APP_HID, managed: true, alias: 'shipping-svc', image: IMAGE });
        expect(instanceOf()).toStrictEqual(lastWritten());

        await app.getInstallInfo(id);
        await app.installApp(id);
        const installedContainer = String(app.getAppById(id).values.containerId);
        expect(instanceOf()?.containerId).toBe(installedContainer);
        expect(instanceOf()).toStrictEqual(lastWritten());

        packaged({ version: '1.4.0' });
        await app.getUpdateInfo(id);
        registerOnCandidate(runtime, app, '1.4.0');
        await expect(app.updateApp(id)).resolves.toMatchObject({ updated: true, version: '1.4.0' });
        const updatedContainer = String(app.getAppById(id).values.containerId);
        expect(updatedContainer).not.toBe(installedContainer);
        expect(instanceOf()?.containerId).toBe(updatedContainer);
        expect(instanceOf()).toStrictEqual(lastWritten());

        test.spy(UserService.getInstance(), 'revokeAppUserAccess').mockImplementation(async () => 1);
        await app.uninstallService(id);
        expect(instanceOf()).toBeDefined();
        expect(instanceOf()?.containerId).toBeUndefined();
        expect(instanceOf()).toStrictEqual(lastWritten());

        await app.removeService(id);
        expect(lastWritten()).toMatchObject({ _hid: instanceHid, deleted: true });
        expect(app.getAppInstanceByHid(instanceHid)).toBeUndefined();
    });
});
