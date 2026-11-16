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
 * @file Ingress is the app asking; publishing is the operator answering. These hold the line between
 * the two: the app names the listener, never the host port, and nothing it says opens anything. A
 * sidecar asks for ports the same way, from the consented record and not from the image, and its
 * ports are published on the sidecar container only. A change that arrives while the ports are
 * checked is kept, because the record is read again before it is written.
 */
describe('published ports', () => {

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

    const packaged = (manifest: Record<string, unknown> = {}, folders: Record<string, Array<IAppFile>> = {}, image = IMAGE) =>
        packageImage(runtime, manifest, folders, image);
    const installed = () => installedApp(runtime);

    /** Add and install the app, the way an operator does. */
    const install = async (): Promise<{ app: AppService; id: string }> => {
        const { app, id } = await addApp(runtime, { package: false });
        await app.getInstallInfo(id);
        await app.installApp(id);
        return { app, id };
    };

    /** Re-state the image manifest with an ingress declaration. */
    const withIngress = (ingress: Array<Record<string, unknown>>) => packaged({ ingress });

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

    describe('of sidecars', () => {
        const SAMBA = {
            name: 'samba',
            label: 'File share',
            image: 'ghcr.io/servercontainers/samba:a3.20.2-s4.20.6-r0',
            ingress: [{ port: 445, label: 'SMB' }],
        };

        it('lists the ingress of the app and of its sidecars, the sidecar part from the record', async () => {
            packaged({ ingress: [{ port: 6100, label: 'WebDAV endpoint' }], sidecars: [SAMBA] });
            const { app, id } = await install();

            // The image may say anything now: what counts is what was agreed to.
            packaged({ ingress: [{ port: 6100, label: 'WebDAV endpoint' }], sidecars: [{ ...SAMBA, ingress: [{ port: 139, label: 'NetBIOS' }] }] });

            expect(await app.getIngress(id)).toEqual([
                { port: 6100, label: 'WebDAV endpoint' },
                { port: 445, label: 'SMB', sidecar: 'samba' },
            ]);
        });

        it('publishes a port of a sidecar on the sidecar container only', async () => {
            packaged({ sidecars: [SAMBA] });
            const { app, id } = await install();

            await app.setPublishedPorts(id, [{ container: 445, host: 445, bindAddress: '192.168.0.20', sidecar: 'samba' }]);
            await app.redeployService(id);

            const values = app.getAppById(id).values;
            expect(values.publishedPorts).toEqual([{ container: 445, host: 445, protocol: 'tcp', bindAddress: '192.168.0.20', sidecar: 'samba' }]);
            const samba = runtime.getContainer(String(values.sidecarContainers?.[0].containerId));
            expect(samba?.spec.ports).toEqual([{ container: 445, host: 445, protocol: 'tcp', bindAddress: '192.168.0.20' }]);
            expect(runtime.getContainer(String(values.containerId))?.spec.ports).toBeUndefined();
        });

        it('refuses a sidecar port the sidecar does not serve, and a sidecar the app does not have', async () => {
            packaged({ ingress: [{ port: 445, label: 'Own' }], sidecars: [SAMBA] });
            const { app, id } = await install();

            await expect(app.setPublishedPorts(id, [{ container: 139, host: 139, sidecar: 'samba' }])).rejects.toThrow(/does not serve 139\/tcp/);
            await expect(app.setPublishedPorts(id, [{ container: 445, host: 445, sidecar: 'other' }])).rejects.toThrow(/does not serve 445\/tcp/);
        });

        it('takes the same container port on the app and on a sidecar, but not the same host port twice', async () => {
            packaged({ ingress: [{ port: 445, label: 'Own' }], sidecars: [SAMBA] });
            const { app, id } = await install();

            await expect(app.setPublishedPorts(id, [
                { container: 445, host: 1445 },
                { container: 445, host: 445, sidecar: 'samba' },
            ])).resolves.toBeDefined();
            await expect(app.setPublishedPorts(id, [
                { container: 445, host: 445 },
                { container: 445, host: 445, sidecar: 'samba' },
            ])).rejects.toThrow(/445\/tcp .*twice/);
        });
    });

    // The record is read before the ingress is read out of the image, which takes a while. A change
    // in that time, like a registration, must not be lost by writing the old record back.
    it('keeps a change to the record that arrives while the ingress is read', async () => {
        withIngress([{ port: 6100, label: 'WebDAV endpoint' }]);
        const { app, id } = await install();

        const originalRead = runtime.readFiles.bind(runtime);
        runtime.readFiles = async (...args: Parameters<FakeContainerRuntime['readFiles']>) => {
            const files = await originalRead(...args);
            await app.writeApp(app.getAppById(id), { containerStatus: 'exited' });
            return files;
        };

        await app.setPublishedPorts(id, [{ container: 6100, host: 8443 }]);

        expect(app.getAppById(id).values).toMatchObject({ containerStatus: 'exited', publishedPorts: [{ container: 6100, host: 8443, protocol: 'tcp' }] });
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
