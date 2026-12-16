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

/**
 * @file Adding a managed app: what the core reads out of an image, what it writes down, and
 * everything it refuses — an id or a name another app already holds among them. Nothing of the
 * app runs in any of these — that is what the step exists for. The images of its sidecars are
 * pulled too, for the review, and a sidecar container name must not meet the alias of another app,
 * in neither direction. An alias must not take the short name of a sidecar of another app either,
 * and an app must not bring a sidecar named like its own alias, chosen or derived: that is refused
 * while the package is read, before a sidecar image is pulled. Only the image of a required
 * sidecar must be pulled. An optional one that cannot be pulled is only named in the log. When a
 * pull fails but the image is already on this host, that image is used and the log says so.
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

    it('pulls the images of the sidecars too, for the review, and starts none of them', async () => {
        packaged({ sidecars: [{ name: 'gotenberg', label: 'Gotenberg', image: 'gotenberg/gotenberg:8.12.0' }] });
        const app = AppService.getInstance();

        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
        await app.awaitProvisioning(provisioningId);

        expect(runtime.pulled).toEqual([IMAGE, 'gotenberg/gotenberg:8.12.0']);
        expect(runtime.calls.map((call) => call.op)).not.toContain('run');
        expect((await app.getProvisioning(provisioningId))?.overall).toBe('registered');
    });

    // An optional sidecar may fail without failing the app. Its image is tried again at the deploy.
    it('adds the app when the image of an optional sidecar cannot be pulled, and says so in its log', async () => {
        packaged({ sidecars: [{ name: 'samba', label: 'File share', image: 'ghcr.io/servercontainers/samba:a3.20.2-s4.20.6-r0', required: false }] });
        const originalPull = runtime.pull.bind(runtime);
        runtime.pull = async (image: string) => {
            if (image !== IMAGE) {
                throw new AppError('runtimeError', `Could not pull ${image}`);
            }
            return originalPull(image);
        };
        const app = AppService.getInstance();

        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
        await app.awaitProvisioning(provisioningId);

        const provisioning = await app.getProvisioning(provisioningId);
        expect(provisioning?.overall).toBe('registered');
        expect(provisioning?.logs).toContainEqual(expect.stringMatching(/File share.*Could not pull/));
    });

    it('does not add the app when the image of a required sidecar cannot be pulled', async () => {
        packaged({ sidecars: [{ name: 'gotenberg', label: 'Gotenberg', image: 'gotenberg/gotenberg:8.12.0' }] });
        const originalPull = runtime.pull.bind(runtime);
        runtime.pull = async (image: string) => {
            if (image !== IMAGE) {
                throw new AppError('runtimeError', `Could not pull ${image}`);
            }
            return originalPull(image);
        };
        const app = AppService.getInstance();

        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
        await app.awaitProvisioning(provisioningId);

        expect((await app.getProvisioning(provisioningId))?.overall).not.toBe('registered');
    });

    // `<alias>-<sidecar>` is a container name like an alias. The two must never meet.
    it('refuses an alias that is the sidecar container of an installed app, and a sidecar that would take an alias', async () => {
        packaged({ sidecars: [{ name: 'gotenberg', label: 'Gotenberg', image: 'gotenberg/gotenberg:8.12.0' }] });
        const app = AppService.getInstance();
        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'pdf' });
        await app.awaitProvisioning(provisioningId);
        const pdf = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;
        pdf.values.sidecars = [{ name: 'gotenberg', label: 'Gotenberg', image: 'gotenberg/gotenberg:8.12.0' }];

        expect(() => app.addManagedApp({ image: 'ghcr.io/acme/other:1.0.0', name: 'pdf-gotenberg' })).toThrow(/already in use/);
        expect(() => app.addManagedApp({ image: 'ghcr.io/acme/other:1.0.0', name: 'pdf-gotenberg-next' })).toThrow(/-next/);

        // The other way round: an app whose sidecar would take the alias "pdf-cache" of an app.
        const other = 'ghcr.io/acme/other:1.0.0';
        packageImage(runtime, {
            name: 'other-svc', label: 'Other', hid: 'App.5e464570b8bb5fe826746666',
            sidecars: [{ name: 'gotenberg', label: 'Gotenberg', image: 'gotenberg/gotenberg:8.12.0' }],
        }, {}, other);
        const cache = 'ghcr.io/acme/cache:1.0.0';
        packageImage(runtime, { name: 'cache-svc', label: 'Cache', hid: 'App.5e464570b8bb5fe826747777' }, {}, cache);
        const added = app.addManagedApp({ image: cache, name: 'office-gotenberg' });
        await app.awaitProvisioning(added.provisioningId);

        const refused = app.addManagedApp({ image: other, name: 'office' });
        await app.awaitProvisioning(refused.provisioningId);
        const provisioning = await app.getProvisioning(refused.provisioningId);
        expect(provisioning?.overall).toBe('failed');
        expect(provisioning?.logs.some((line) => line.includes('office-gotenberg'))).toBe(true);
    });

    // The app is in its own network and in the shared one. A sidecar answers to its short name in
    // the network of its app, so an app alias with that name would answer there twice.
    it('refuses an alias that is the short name of a sidecar of another app, and does not derive one', async () => {
        packaged({ sidecars: [{ name: 'gotenberg', label: 'Gotenberg', image: 'gotenberg/gotenberg:8.12.0' }] });
        const app = AppService.getInstance();
        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'pdf' });
        await app.awaitProvisioning(provisioningId);
        const pdf = app.getApps().data.find((entry) => entry.name === 'shipping-svc')!;
        pdf.values.sidecars = [{ name: 'gotenberg', label: 'Gotenberg', image: 'gotenberg/gotenberg:8.12.0' }];

        expect(() => app.addManagedApp({ image: 'ghcr.io/acme/other:1.0.0', name: 'gotenberg' })).toThrow(/already in use/);

        const image = 'ghcr.io/acme/gotenberg:1.0.0';
        packageImage(runtime, { name: 'gotenberg-svc', label: 'Gotenberg', hid: 'App.5e464570b8bb5fe826748888' }, {}, image);
        const derived = app.addManagedApp({ image });
        await app.awaitProvisioning(derived.provisioningId);
        expect(app.getApps().data.find((entry) => entry.name === 'gotenberg-svc')?.values.alias).toBe('gotenberg-2');
    });

    // In the network of its app a sidecar answers to its short name and the app to its alias. With
    // the same name both would answer to it, so the add is refused before any sidecar image is pulled.
    it('refuses an app with a sidecar named like its alias, chosen or derived', async () => {
        packaged({ sidecars: [{ name: 'gotenberg', label: 'Gotenberg', image: 'gotenberg/gotenberg:8.12.0' }] });
        const app = AppService.getInstance();

        const chosen = app.addManagedApp({ image: IMAGE, name: 'gotenberg' });
        await app.awaitProvisioning(chosen.provisioningId);

        const refused = await app.getProvisioning(chosen.provisioningId);
        expect(refused?.overall).toBe('failed');
        expect(refused?.logs).toContainEqual(expect.stringMatching(/sidecar "gotenberg" has the same name as the alias/));
        expect(runtime.pulled).toEqual([IMAGE]);
        expect(app.getApps().data.find((entry) => entry.name === 'shipping-svc')).toBeUndefined();

        // The alias derived from the image meets the sidecar too.
        const image = 'ghcr.io/acme/office:1.0.0';
        packageImage(runtime, {
            name: 'office-svc', label: 'Office', hid: 'App.5e464570b8bb5fe826748888',
            sidecars: [{ name: 'office', label: 'Office converter', image: 'example/office:1.0.0' }],
        }, {}, image);
        const derived = app.addManagedApp({ image });
        expect(derived.alias).toBe('office');
        await app.awaitProvisioning(derived.provisioningId);

        const refusedDerived = await app.getProvisioning(derived.provisioningId);
        expect(refusedDerived?.overall).toBe('failed');
        // Refused for this reason, in the read, before the sidecar image is pulled.
        expect(refusedDerived?.logs).toContainEqual(expect.stringMatching(/sidecar "office" has the same name as the alias "office".*Add the app under another alias/));
        expect(refusedDerived?.steps.find((step) => step.key === 'read')?.status).toBe('error');
        expect(runtime.pulled).not.toContain('example/office:1.0.0');
        expect(app.getApps().data.find((entry) => entry.name === 'office-svc')).toBeUndefined();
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

    // An image built on this host, or a registry that is down, should not stop the add: the image
    // that is already here is read instead, and the log says so.
    it('adds the app from the image on this host when the pull fails, and says so in its log', async () => {
        packaged();
        runtime.pull = async () => { throw new AppError('runtimeError', 'connection refused'); };
        const app = AppService.getInstance();

        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
        await app.awaitProvisioning(provisioningId);

        const provisioning = await app.getProvisioning(provisioningId);
        expect(provisioning?.overall).toBe('registered');
        expect(provisioning?.steps.find((step) => step.key === 'pull')?.status).toBe('done');
        expect(provisioning?.logs).toContainEqual(expect.stringMatching(/connection refused.*already on this host/));
        expect(provisioning?.logs).not.toContain('Image pulled.');
    });

    it('adds the app when the image of a required sidecar cannot be pulled but is on this host', async () => {
        packaged({ sidecars: [{ name: 'gotenberg', label: 'Gotenberg', image: 'gotenberg/gotenberg:8.12.0' }] });
        runtime.imageIds.set('gotenberg/gotenberg:8.12.0', 'sha256:gotenberg');
        const originalPull = runtime.pull.bind(runtime);
        runtime.pull = async (image: string) => {
            if (image !== IMAGE) {
                throw new AppError('runtimeError', `Could not pull ${image}`);
            }
            return originalPull(image);
        };
        const app = AppService.getInstance();

        const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });
        await app.awaitProvisioning(provisioningId);

        const provisioning = await app.getProvisioning(provisioningId);
        expect(provisioning?.overall).toBe('registered');
        expect(provisioning?.logs).toContainEqual(expect.stringMatching(/Gotenberg.*Could not pull.*already on this host/));
    });

    it('records a pull failure as an error step with a log', async () => {
        const failing = new FakeContainerRuntime();
        failing.pull = async () => { throw new AppError('runtimeError', 'pull boom'); };
        ContainerRuntimeService.getInstance().setRuntime(failing);
        const app = AppService.getInstance();

        const { provisioningId } = app.addManagedApp({ image: 'registry.example.com/herp/shipping:dev', name: 'shipping-svc' });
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
