import * as Fs from 'fs';
import * as Path from 'path';
import nconf from 'nconf';
import type { IAppFile } from 'herp-types/app';
import type { IAppManifestSidecar } from 'herp-types';
import {
    IMAGE, addApp, isolateAppService, packageImage, registerOnCandidate, setupApps, stubInstallUsers, trackerStub,
    useAppDataPath, useFakeRuntime,
} from '../../../../test/appsHarness.js';
import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import type FakeContainerRuntime from '../../../../test/FakeContainerRuntime.js';
import type { ContainerSpec } from '../runtime/ContainerRuntime.js';
import type { IApp } from '../model/App.js';
import AppService from '../AppService.js';
import UserService from '../../user/UserService.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import type { ISystemLogMessage } from '../../systemLogMessages/SystemLogMessageService.js';
import { INSTANCE_LABEL } from './containerNames.js';

/**
 * @file Spec of `containerRuntime.namespace`: several herp instances on one docker daemon.
 *
 * With a namespace everything the core creates on the docker host carries the prefix and the label
 * of the instance: the container of an app, its update candidate, its sidecars, its network and its
 * named volumes. Inside its networks the app still answers to its alias, and its folder lies under
 * the namespace. A container under one of these names that does not carry the label of this
 * instance is never removed: not at an install, not at an uninstall and not at boot. Setting a
 * namespace on an instance that already runs an app moves the app to the new name at its next
 * deploy, and the old container goes through the id on the record.
 *
 * What happens without a namespace is the subject of all the other specs of this folder: the names
 * of before.
 */

const NETWORK = 'acme-apps';
const OWN = { [INSTANCE_LABEL]: 'acme' };

const GOTENBERG: IAppManifestSidecar = {
    name: 'gotenberg',
    label: 'Gotenberg',
    image: 'gotenberg/gotenberg:8.12.0',
    port: 3000,
    volumes: [{ name: 'cache', path: '/tmp/cache' }],
};

/** A managed app the core already knows at boot. */
const BILLING: IApp = {
    ...ConfigurationGenerator.apps.app(),
    name: 'billing',
    host: 'billing',
    managed: true,
    alias: 'billing',
    image: 'ghcr.io/acme/billing:1.0.0',
};

describe('an instance with a container namespace', () => {

    isolateAppService();
    const test = setupApps([BILLING]);
    const getRuntime = useFakeRuntime();
    const getDataPath = useAppDataPath({ namespace: 'acme', network: NETWORK, updateConfirmTimeoutMs: 1000 });

    let runtime: FakeContainerRuntime;
    let dataPath: string;
    beforeEach(() => {
        runtime = getRuntime();
        runtime.sharedNetworks.add(NETWORK);
        dataPath = getDataPath();
    });

    stubInstallUsers(test);
    beforeEach(() => {
        test.spy(UserService.getInstance(), 'revokeAppUserAccess').mockImplementation(async () => 1);
    });

    const packaged = (manifest: Record<string, unknown> = {}, folders: Record<string, Array<IAppFile>> = {}) =>
        packageImage(runtime, manifest, folders, IMAGE);

    /** The spec of the container under this docker name. */
    const specOf = (name: string): ContainerSpec | undefined => {
        for (let index = 1; index < 200; index++) {
            const container = runtime.getContainer(`fake-container-${index}`);
            if (container?.spec.name === name) {
                return container.spec;
            }
        }
        return undefined;
    };

    /** Add, review and install the shipping app. */
    const install = async (): Promise<{ app: AppService; id: string }> => {
        const { app, id } = await addApp(runtime, { package: false });
        await app.getInstallInfo(id);
        await app.installApp(id);
        return { app, id };
    };

    /** The lines written to the system log, without writing them. */
    const systemLog = (): Array<Partial<ISystemLogMessage>> => {
        const lines: Array<Partial<ISystemLogMessage>> = [];
        test.spy(SystemLogMessageService.getInstance(), 'log').mockImplementation((options: Partial<ISystemLogMessage>) => {
            lines.push(options);
            return { id: 'log', category: 'administration', readableOnUi: true, timestamp: '', message: '', variant: 'info', source: 'server', ...options };
        });
        return lines;
    };

    /** A container that is on the docker host already, started by somebody else. */
    const foreign = async (name: string, labels?: Record<string, string>): Promise<string> =>
        (await runtime.run({ image: 'other/image:1', name, ...(labels ? { labels } : {}) })).containerId;


    describe('install', () => {
        it('runs the app under the prefixed name, with its alias as the name in the network, the label and its own folder', async () => {
            packaged();
            const { app, id } = await install();

            const spec = specOf('acme-shipping-svc');
            expect(spec).toMatchObject({ image: IMAGE, name: 'acme-shipping-svc', network: NETWORK, aliases: ['shipping-svc'], labels: OWN });
            // The app tells the core its alias, and the core reaches it under the alias.
            expect(spec?.env?.HERP_APP_HOST).toBe('shipping-svc');
            expect(runtime.resolveName(NETWORK, 'shipping-svc')).toEqual(['acme-shipping-svc']);
            // The folder of the app lies under the namespace, so two instances can share one data path.
            const folder = Path.join(dataPath, 'acme', 'shipping-svc', 'configuration');
            expect(spec?.configMount?.hostPath).toBe(folder);
            expect(Fs.existsSync(Path.join(folder, 'config.json'))).toBe(true);
            expect(Fs.existsSync(Path.join(dataPath, 'shipping-svc'))).toBe(false);

            // The record keeps the alias. The prefix is only on the docker host.
            const values = app.getAppById(id).values;
            expect(values.alias).toBe('shipping-svc');
            expect(runtime.getContainer(String(values.containerId))?.spec.name).toBe('acme-shipping-svc');
        });

        // The collision the namespace is for: another instance without a namespace runs the same app.
        it('leaves the container another instance runs under the plain alias', async () => {
            packaged();
            const other = await foreign('shipping-svc');

            await install();

            expect(runtime.getContainer(other)).toBeDefined();
            expect(specOf('acme-shipping-svc')).toBeDefined();
        });

        it.each([
            ['no label', undefined],
            ['the label of another instance', { [INSTANCE_LABEL]: 'acme-shipping' }],
        ])('does not remove a container under its own name that carries %s, and fails with the name conflict', async (_case, labels) => {
            packaged();
            const log = systemLog();
            const other = await foreign('acme-shipping-svc', labels);
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);

            await expect(app.installApp(id)).rejects.toThrow(/already in use/);

            expect(runtime.getContainer(other)?.spec.image).toBe('other/image:1');
            expect(log.some((line) => line.variant === 'warning' && String(line.message).includes('acme-shipping-svc'))).toBe(true);
        });
    });


    describe('sidecars', () => {
        it('gives the sidecar, the network and the volumes the prefix and the label', async () => {
            packaged({ sidecars: [GOTENBERG], volumes: [{ name: 'cache', path: '/data/cache' }] });
            await install();

            const network = 'acme-herp-app-shipping-svc';
            expect(runtime.networks.has(network)).toBe(true);
            expect(runtime.networkLabels.get(network)).toEqual(OWN);

            const sidecar = specOf('acme-shipping-svc-gotenberg');
            expect(sidecar).toMatchObject({
                network,
                aliases: ['gotenberg'],
                volumes: [{ name: 'acme-herp-app-shipping-svc-cache', path: '/tmp/cache' }],
                labels: { ...OWN, 'herp.sidecar': 'gotenberg' },
            });
            // In the network of the app the sidecar answers to its short name and to its docker name.
            expect(runtime.resolveName(network, 'gotenberg')).toEqual(['acme-shipping-svc-gotenberg']);

            expect(specOf('acme-shipping-svc')).toMatchObject({
                env: { HERP_SIDECAR_GOTENBERG_HOST: 'acme-shipping-svc-gotenberg', HERP_SIDECAR_GOTENBERG_PORT: '3000' },
                extraNetworks: [{ network, aliases: ['shipping-svc'] }],
                volumes: [{ name: 'acme-herp-app-shipping-svc-cache', path: '/data/cache' }],
            });
        });

        // The same app can be installed in two instances. Then both give their sidecars the same app
        // hid in the label, so the label of the instance must decide.
        it('refuses the deploy when the sidecar name is held by the same app of another instance', async () => {
            packaged({ sidecars: [GOTENBERG], volumes: [{ name: 'cache' }] });
            const { app, id } = await addApp(runtime, { package: false });
            const other = await foreign('acme-shipping-svc-gotenberg', { 'herp.app': id, 'herp.sidecar': 'gotenberg', [INSTANCE_LABEL]: 'other' });
            await app.getInstallInfo(id);

            await expect(app.installApp(id)).rejects.toThrow(/not a sidecar of this app/);

            expect(runtime.getContainer(other)).toBeDefined();
        });
    });


    describe('update', () => {
        it('runs the candidate under the prefixed candidate name, without the alias of the live app', async () => {
            const { restore } = trackerStub();
            packaged();
            const { app, id } = await install();
            // The new version brings a sidecar, so the candidate is the one that creates the network.
            packaged({ version: '1.4.0', sidecars: [GOTENBERG], volumes: [{ name: 'cache' }] });
            const candidates: Array<ContainerSpec> = [];
            const originalRun = runtime.run.bind(runtime);
            runtime.run = async (spec: ContainerSpec) => {
                if (spec.name.endsWith('-next')) {
                    candidates.push(spec);
                }
                return originalRun(spec);
            };
            registerOnCandidate(runtime, app, '1.4.0');

            await app.getUpdateInfo(id);
            await expect(app.updateApp(id)).resolves.toMatchObject({ updated: true, version: '1.4.0' });

            expect(candidates.map((spec) => spec.name)).toEqual(['acme-shipping-svc-gotenberg-next', 'acme-shipping-svc-next']);
            expect(candidates[0].labels).toMatchObject(OWN);
            expect(candidates[1].labels).toEqual(OWN);
            expect(candidates[1].aliases ?? []).not.toContain('shipping-svc');
            expect(candidates[1].env?.HERP_SIDECAR_GOTENBERG_HOST).toBe('acme-shipping-svc-gotenberg-next');
            expect(runtime.networkLabels.get('acme-herp-app-shipping-svc')).toEqual(OWN);
            // The swap leaves the app under its prefixed name again, and no candidate behind.
            expect(runtime.getContainer(String(app.getAppById(id).values.containerId))?.spec.name).toBe('acme-shipping-svc');
            await expect(runtime.inspect('acme-shipping-svc-next')).rejects.toThrow();
            restore();
        });

        it('does not remove a container of somebody else under its candidate name, and fails with the name conflict', async () => {
            const { restore } = trackerStub();
            packaged();
            const { app, id } = await install();
            packaged({ version: '1.4.0' });
            const other = await foreign('acme-shipping-svc-next', { [INSTANCE_LABEL]: 'other' });

            await app.getUpdateInfo(id);
            await expect(app.updateApp(id)).rejects.toThrow(/already in use/);

            expect(runtime.getContainer(other)).toBeDefined();
            restore();
        });
    });


    describe('uninstall', () => {
        it('removes its own container and leaves the one of another instance', async () => {
            packaged();
            const { app, id } = await install();
            const own = String(app.getAppById(id).values.containerId);
            const other = await foreign('shipping-svc');
            const otherCandidate = await foreign('acme-shipping-svc-next', { [INSTANCE_LABEL]: 'other' });

            await expect(app.uninstallApp(id)).resolves.toEqual({ uninstalled: true });

            expect(runtime.getContainer(own)).toBeUndefined();
            expect(runtime.getContainer(other)).toBeDefined();
            expect(runtime.getContainer(otherCandidate)).toBeDefined();
        });
    });


    // The id on the record and the container under the name can drift apart. Then the flows look
    // at the name, and there they must only take a container of this instance.
    describe('a container of somebody else under the name of the app', () => {
        /** The app is installed, its own container is gone, and another one holds its name. */
        const drifted = async (): Promise<{ app: AppService; id: string; other: string }> => {
            packaged();
            const { app, id } = await install();
            await runtime.remove(String(app.getAppById(id).values.containerId));
            const other = await foreign('acme-shipping-svc', { [INSTANCE_LABEL]: 'other' });
            return { app, id, other };
        };

        it('stays at an uninstall', async () => {
            const { app, id, other } = await drifted();

            await expect(app.uninstallApp(id)).resolves.toEqual({ uninstalled: true });

            expect(runtime.getContainer(other)).toBeDefined();
        });

        it('stays at a redeploy, and the record does not take it as the container of the app', async () => {
            const { app, id, other } = await drifted();

            await expect(app.redeployApp(id)).rejects.toThrow(/already in use/);

            expect(runtime.getContainer(other)).toBeDefined();
            expect(String(app.getAppById(id).values.containerId ?? '')).not.toBe(other);
        });
    });


    describe('boot', () => {
        it('removes a candidate a died update left behind', async () => {
            const leftover = (await runtime.run({ image: BILLING.image as string, name: 'acme-billing-next', labels: OWN })).containerId;

            await AppService.getInstance().init();

            expect(runtime.getContainer(leftover)).toBeUndefined();
        });

        it('leaves a container under a candidate name that is not its own', async () => {
            const plain = await foreign('billing-next');
            const unlabelled = await foreign('acme-billing-next');

            await AppService.getInstance().init();

            expect(runtime.getContainer(plain)).toBeDefined();
            expect(runtime.getContainer(unlabelled)).toBeDefined();
        });
    });


    describe('names inside the instance', () => {
        // The container of an app answers to its docker name too. So an alias that is the docker
        // name of another app would give two containers one name in the shared network.
        it('refuses an alias that is the docker name of another app', async () => {
            packaged();
            const { app } = await addApp(runtime, { package: false });
            packageImage(runtime, { name: 'second', hid: 'App.5e464570b8bb5fe826749999', label: 'Second' }, {}, 'ghcr.io/acme/second:1.0.0');

            expect(() => app.addManagedApp({ image: 'ghcr.io/acme/second:1.0.0', name: 'acme-shipping-svc' })).toThrow(/already in use/);
        });

        it('refuses an alias that is the docker name of an app the core knows from its records', async () => {
            const app = AppService.getInstance();
            await app.init();
            packageImage(runtime, { name: 'second', hid: 'App.5e464570b8bb5fe826749999', label: 'Second' }, {}, 'ghcr.io/acme/second:1.0.0');

            expect(() => app.addManagedApp({ image: 'ghcr.io/acme/second:1.0.0', name: 'acme-billing' })).toThrow(/already in use/);
        });

        it('refuses an alias that is the docker name of an app that is still being added', async () => {
            packaged();
            const app = AppService.getInstance();
            packageImage(runtime, { name: 'second', hid: 'App.5e464570b8bb5fe826749999', label: 'Second' }, {}, 'ghcr.io/acme/second:1.0.0');
            const { provisioningId } = app.addManagedApp({ image: IMAGE, name: 'shipping-svc' });

            expect(() => app.addManagedApp({ image: 'ghcr.io/acme/second:1.0.0', name: 'acme-shipping-svc' })).toThrow(/already in use/);
            await app.awaitProvisioning(provisioningId);
        });

        // "herp-updater" itself is free as a name inside the instance, but its docker name is the
        // one of the updater of the core.
        it('refuses an alias whose docker name is a container of the core update', async () => {
            const app = AppService.getInstance();
            await app.init();
            packageImage(runtime, { name: 'second', hid: 'App.5e464570b8bb5fe826749999', label: 'Second' }, {}, 'ghcr.io/acme/second:1.0.0');

            expect(() => app.addManagedApp({ image: 'ghcr.io/acme/second:1.0.0', name: 'herp-updater' })).toThrow(/already in use/);
            expect(() => app.addManagedApp({ image: 'ghcr.io/acme/second:1.0.0', name: 'herp-core' })).toThrow(/already in use/);
        });
    });


    describe('setting a namespace on an instance that already runs the app', () => {
        it('moves the app to the prefixed name at the next redeploy and removes the old container through the record', async () => {
            // The instance as it ran before: no namespace, the app under its plain alias.
            nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, network: NETWORK });
            packaged();
            const { app, id } = await install();
            const old = String(app.getAppById(id).values.containerId);
            expect(runtime.getContainer(old)?.spec.name).toBe('shipping-svc');

            nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, network: NETWORK, namespace: 'acme' });
            const { containerId } = await app.redeployApp(id);

            expect(runtime.getContainer(old)).toBeUndefined();
            expect(runtime.getContainer(containerId)?.spec).toMatchObject({ name: 'acme-shipping-svc', aliases: ['shipping-svc'], labels: OWN });
        });
    });
});
