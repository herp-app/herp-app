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
import type { ContainerSpec } from '../runtime/ContainerRuntime.js';

/**
 * @file Spec of the redeploy: same-version container recreation, its failure protocol, its refusal
 * when the image's manifest cannot be read, and the settings schema that follows the image — in
 * force before the container starts, and refusing the redeploy when this core cannot use it. A
 * redeploy that ran tells the browser with `app:state`, a refused one does not.
 */

/**
 * The developer's loop: rebuild the image under the same tag, redeploy, watch it run. Strictly
 * same-version — an image carrying another version is an update and belongs to the review.
 */
describe('redeploying an app', () => {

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

    it('announces a redeploy with app:state, also when the new container fails to start', async () => {
        const { app, id } = await install();
        const before = appStates().length;

        await app.redeployService(id);
        expect(appStates().slice(before)).toEqual([id]);

        const originalRun = runtime.run.bind(runtime);
        runtime.run = async () => { throw new AppError('runtimeError', 'no disk left'); };
        await expect(app.redeployService(id)).rejects.toThrow('no disk left');
        runtime.run = originalRun;

        // The old container is gone after a failed run, which is a changed state too.
        expect(appStates().slice(before)).toEqual([id, id]);
    });

    it('announces nothing when a redeploy is refused before it starts', async () => {
        const { app, id } = await install();
        runtime.imageFiles.set(IMAGE, new Map([[`${WORKDIR}/manifest.yml`, [{
            name: 'manifest.yml',
            content: yaml.dump({ name: 'shipping-svc', label: 'Shipping', hid: APP_HID, bundle: 'Bundle.60225c7f7b6d3248e45a5f00', version: '1.4.0' }),
        }]]]));
        const before = appStates().length;

        await expect(app.redeployService(id)).rejects.toThrow(/that is an update/);

        expect(appStates().slice(before)).toEqual([]);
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

    // A rebuild under the same version is how a developer changes the settings their app
    // declares. The new container may read its settings as it boots, so the schema it runs
    // under is in force by then — and an image that declares none clears it.
    it('puts the settings schema the rebuilt image declares in force before the container starts', async () => {
        const { app, id } = await install();
        const seen: Array<unknown> = [];
        const run = runtime.run.bind(runtime);
        runtime.run = async (spec: ContainerSpec) => {
            seen.push(app.getAppById(id)?.values.settingsSchema);
            return run(spec);
        };
        packaged({ settings: { fields: { url: { fieldType: 'string', label: 'Gotenberg URL' } } } });

        try {
            await app.redeployService(id);
            packaged();
            await app.redeployService(id);
        } finally {
            runtime.run = run;
        }

        expect(seen).toEqual([
            { fields: { url: expect.objectContaining({ name: 'url', label: 'Gotenberg URL', fieldType: 'string' }) } },
            undefined,
        ]);
        expect(app.getAppById(id).values.settingsSchema).toBeUndefined();
    });

    it('refuses a redeploy whose settings block this core cannot use, before anything is written', async () => {
        const { app, id } = await install();
        const before = String(app.getAppById(id).values.containerId);
        const writes = test.mocks.ConfigurationDAO.set.mock.calls.length;
        packaged({ settings: { fields: { url: { fieldType: 'string' }, token: { fieldType: 'password' } } } });

        await expect(app.redeployService(id)).rejects.toThrow(/settings: token:/);

        expect(test.mocks.ConfigurationDAO.set.mock.calls.length).toBe(writes);
        expect(runtime.getContainer(before)).toBeDefined();
        expect(app.getAppById(id).values.settingsSchema).toBeUndefined();
    });

    // The version gate is the redeploy's whole promise. An image whose manifest cannot be read
    // carries a version nobody checked — redeploying it anyway ran whatever the tag pointed at.
    it('refuses to redeploy when the image\'s manifest cannot be read, and leaves the container running', async () => {
        const { app, id } = await install();
        const before = String(app.getAppById(id).values.containerId);
        runtime.imageFiles.set(IMAGE, new Map());

        await expect(app.redeployService(id)).rejects.toThrow(/manifest/);

        expect(runtime.getContainer(before)).toBeDefined();
        expect(app.getAppById(id).values.containerId).toBe(before);
    });

    it('refuses to redeploy an app that is not installed', async () => {
        const app = AppService.getInstance();
        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
        await app.awaitProvisioning(provisioningId);
        const added = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;

        await expect(app.redeployService(added._hid.toString())).rejects.toThrow(/not installed/);
    });
});
