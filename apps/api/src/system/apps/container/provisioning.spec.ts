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
    stubInstallUsers, writeCredentialsFile,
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

/**
 * @file Adding a managed app: what the core reads out of an image, what it writes down, and
 * everything it refuses — an id or a name another app already holds among them. Nothing of the
 * app runs in any of these — that is what the step exists for.
 */
describe('adding a managed app', () => {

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

    const packaged = (manifest: Record<string, unknown> = {}, folders: Record<string, Array<IAppFile>> = {}, image = IMAGE) =>
        packageImage(runtime, manifest, folders, image);
    const installed = () => installedApp(runtime);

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

    // The name is an app's identity on disk and of its user: a second record under a taken name
    // would replace the known app's record and instance files and share its user — whatever its
    // hid, and in whatever letters, since on a case-insensitive disk those files are one.
    it('refuses to add an app under a name another app already holds', async () => {
        const app = AppService.getInstance();
        const otherHid = new HerpId('App').toString();
        await app.registerApp({ ...registration('pdf-host'), _hid: otherHid, name: 'Shipping-Svc' } as IApp);
        packaged();

        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-image' });
        await app.awaitProvisioning(provisioningId);

        const provisioning = await app.getProvisioning(provisioningId);
        expect(provisioning?.overall).toBe('failed');
        expect(provisioning?.steps.find((step) => step.key === 'record')?.status).toBe('error');
        expect(provisioning?.logs.some((line) => line.includes('An app named "Shipping-Svc" already exists'))).toBe(true);
        const named = app.getApps().data.filter((entry) => entry.name.toLowerCase() === 'shipping-svc');
        expect(named.map((entry) => entry._hid.toString())).toEqual([otherHid]);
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

    it('refuses to add a managed app when the runtime is unavailable', () => {
        ContainerRuntimeService.getInstance().setRuntime(new NoneContainerRuntime());
        const app = AppService.getInstance();
        expect(() => app.addManagedApp({ image: 'x', name: 'y' })).toThrow(AppError);
    });
});
