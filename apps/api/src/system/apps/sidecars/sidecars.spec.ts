import nconf from 'nconf';
import type { IAppFile } from 'herp-types/app';
import type { IAppManifestSidecar, IAppManifestVolume } from 'herp-types';
import {
    IMAGE, addApp, isolateAppService, packageImage, registration, setupApps, stubInstallUsers, trackerStub,
    useAppDataPath, useFakeRuntime, writeCredentialsFile,
} from '../../../../test/appsHarness.js';
import type FakeContainerRuntime from '../../../../test/FakeContainerRuntime.js';
import type { ContainerSpec } from '../runtime/ContainerRuntime.js';
import type AppService from '../AppService.js';
import UserService from '../../user/UserService.js';
import AppError from '../AppError.js';
import AppInstallDocumentService from '../live/AppInstallDocument.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import type { ISystemLogMessage } from '../../systemLogMessages/SystemLogMessageService.js';
import { activeSidecars, assertSidecarNamesFreeOf, pruneSidecarChoices, sidecarAliases, sidecarEnvironment } from './sidecars.js';
import { appNetworkName, appVolumeName, sidecarContainerName } from '../container/containerNames.js';

/**
 * @file Spec of the sidecars of an app: the helper containers the core runs next to it, first
 * Gotenberg for the pdf app, then Samba for a file share. The install creates the network of the
 * app and starts the sidecars from the consented package, the app finds them in its env. Optional
 * sidecars follow the choice at the install or their default. A sidecar with startAfterApp waits for
 * the registration of the app. An update runs the sidecars of its candidate as "-next" without
 * published ports, and the swap takes the block of the new version. Redeploy and reconcile start the
 * sidecars only from the record, and a redeploy with a changed block at the same version is refused.
 * The uninstall removes the sidecars and the network and keeps the volumes.
 *
 * Also the failure paths: every sidecar image is pulled before anything that runs is removed, a
 * failed deploy removes the sidecars it started, and the record then says what really runs. A
 * container under a sidecar name that is not ours is never removed. The candidate of an update gets
 * no named volume of the live app. Reconcile starts a sidecar only when the record matches the
 * consent. The choice of optional sidecars can change after the install, and a stored choice for a
 * sidecar the block no longer has is dropped instead of failing.
 *
 * Start, stop and restart of the app act on its sidecars too, in the order of a deploy, and the record
 * keeps their state. An optional sidecar that does not start fails nothing: it lands in the system
 * log and the record says it did not start, also when a deploy fails later. The app still knows it
 * from its env, and the reconcile brings it back while the app runs. A required one still fails. A
 * start that fails stops again the sidecars it started. In the network of its app a sidecar also
 * answers to its short name, during the gate of an update that name stays with the live sidecar,
 * and a short name that another app or the api already uses is refused. A sidecar named like the
 * alias of its own app is refused at the install and the update, with advice that fits there.
 *
 * An optional sidecar that keeps failing (its port stays taken) writes a warning to the system log
 * only when its status changes, and an info line when it runs again. The sweep, a redeploy and a
 * start that fail again for the same reason stay quiet there, also after a stop in between. The log
 * of an update still names the failure. "Runs again" is written only when the deploy or start
 * succeeded, and a recovery in the reconcile gives one line, not two. A sidecar that does not stop
 * always warns. The candidate of an update has no status on the record, so it always warns.
 */

const GOTENBERG: IAppManifestSidecar = {
    name: 'gotenberg',
    label: 'Gotenberg',
    image: 'gotenberg/gotenberg:8.12.0',
    port: 3000,
};

const VOLUMES: Array<IAppManifestVolume> = [{ name: 'share', path: '/data/share' }, { name: 'sambaconf', path: '/app/samba' }];

const SAMBA: IAppManifestSidecar = {
    name: 'samba',
    label: 'File share',
    image: 'ghcr.io/servercontainers/samba:a3.20.2-s4.20.6-r0',
    volumes: [{ name: 'share', path: '/shares/files' }, { name: 'sambaconf', path: '/etc/samba/herp', readOnly: true }],
    ingress: [{ port: 445, label: 'SMB' }],
    required: false,
    enabledByDefault: true,
    startAfterApp: true,
};

const NETWORK = appNetworkName('shipping-svc');

describe('sidecars of an app', () => {

    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    const getDataPath = useAppDataPath({ updateConfirmTimeoutMs: 1000 });

    let runtime: FakeContainerRuntime;
    beforeEach(() => {
        runtime = getRuntime();
    });

    stubInstallUsers(test);
    beforeEach(() => {
        test.spy(UserService.getInstance(), 'revokeAppUserAccess').mockImplementation(async () => 1);
    });

    const packaged = (manifest: Record<string, unknown> = {}, folders: Record<string, Array<IAppFile>> = {}) =>
        packageImage(runtime, manifest, folders, IMAGE);

    /** Every container started, by name, in order. */
    const runNames = (): Array<string> => {
        const names: Array<string> = [];
        const originalRun = runtime.run.bind(runtime);
        runtime.run = async (spec: ContainerSpec) => {
            names.push(spec.name);
            return originalRun(spec);
        };
        return names;
    };

    /** The spec of the running container under this name. */
    const specOf = (name: string): ContainerSpec | undefined => {
        for (let index = 1; index < 200; index++) {
            const container = runtime.getContainer(`fake-container-${index}`);
            if (container?.spec.name === name) {
                return container.spec;
            }
        }
        return undefined;
    };

    /** Add, review and install, with an optional choice of sidecars. */
    const install = async (sidecars?: Record<string, boolean>): Promise<{ app: AppService; id: string }> => {
        const { app, id } = await addApp(runtime, { package: false });
        await app.getInstallInfo(id);
        await app.installApp(id, sidecars ? { sidecars } : undefined);
        return { app, id };
    };

    /**
     * Play the app coming up: it registers a beat after its own container started. Signed with its
     * own key like the SDK does: the install writes the key before the container starts, and the
     * record says installed by then.
     */
    const registerOnStart = (app: AppService, version = '1.0.0', signed = true): Array<string> => {
        const events: Array<string> = [];
        const originalRun = runtime.run.bind(runtime);
        runtime.run = async (spec: ContainerSpec) => {
            events.push(`run ${spec.name}`);
            const info = await originalRun(spec);
            if (spec.name === 'shipping-svc' || spec.name === 'shipping-svc-next') {
                setTimeout(() => {
                    events.push(`register ${spec.name}`);
                    void app.registerApp({ ...registration('ignored'), version }, signed ? 'shipping-svc@herp.app' : undefined);
                }, 50);
            }
            return info;
        };
        return events;
    };

    /** Every run of a container under one of these names fails, like a port that is taken. */
    const failRunOf = (...names: Array<string>): void => {
        const originalRun = runtime.run.bind(runtime);
        runtime.run = async (spec: ContainerSpec) => {
            if (names.includes(spec.name)) {
                throw new AppError('runtimeError', `Could not run ${spec.name}`);
            }
            return originalRun(spec);
        };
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

    /** The name of a container, by its id. */
    const nameOf = (containerId: string): string => runtime.getContainer(containerId)?.spec.name ?? containerId;

    describe('install', () => {
        it('creates the network, starts Gotenberg before the app and gives the app its address', async () => {
            packaged({ sidecars: [GOTENBERG] });
            const names = runNames();
            const { app, id } = await install();

            expect(runtime.networks.has(NETWORK)).toBe(true);
            expect(names).toEqual(['shipping-svc-gotenberg', 'shipping-svc']);
            expect(specOf('shipping-svc-gotenberg')).toMatchObject({ image: GOTENBERG.image, network: NETWORK });
            expect(specOf('shipping-svc-gotenberg')?.ports).toBeUndefined();
            expect(specOf('shipping-svc')).toMatchObject({
                env: { HERP_SIDECAR_GOTENBERG_HOST: 'shipping-svc-gotenberg', HERP_SIDECAR_GOTENBERG_PORT: '3000' },
                extraNetworks: [{ network: NETWORK, aliases: ['shipping-svc'] }],
            });
            // run() pulls nothing, so a sidecar image that is not here is pulled first.
            expect(runtime.pulled).toContain(GOTENBERG.image);

            const values = app.getAppById(id).values;
            expect(values.sidecars).toEqual([GOTENBERG]);
            expect(values.sidecarContainers).toEqual([{ name: 'gotenberg', containerId: expect.any(String), containerStatus: 'running' }]);
            expect(runtime.getContainer(String(values.sidecarContainers?.[0].containerId))?.spec.name).toBe('shipping-svc-gotenberg');
        });

        it('gives an app without sidecars no network and no sidecar env', async () => {
            packaged();
            await install();

            expect(runtime.networks.size).toBe(0);
            expect(specOf('shipping-svc')?.extraNetworks).toBeUndefined();
            expect(Object.keys(specOf('shipping-svc')?.env ?? {}).filter((key) => key.startsWith('HERP_SIDECAR_'))).toEqual([]);
        });

        it('refuses the install when the sidecar block changed after the review', async () => {
            packaged({ sidecars: [GOTENBERG] });
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);

            packaged({ sidecars: [{ ...GOTENBERG, image: 'gotenberg/gotenberg:8.13.0' }] });
            await expect(app.installApp(id)).rejects.toMatchObject({ status: 'invalidChecksum' });
            expect(runtime.calls.map((call) => call.op)).not.toContain('run');
        });

        it('runs an optional sidecar by its default, or as chosen at the install', async () => {
            const extra: IAppManifestSidecar = { ...GOTENBERG, name: 'extra', required: false };
            packaged({ volumes: VOLUMES, sidecars: [{ ...SAMBA, startAfterApp: false }, extra] });

            const first = await install();
            expect(first.app.getAppById(first.id).values.sidecarContainers?.map((entry) => entry.name)).toEqual(['samba']);
            await first.app.uninstallApp(first.id);

            await first.app.getInstallInfo(first.id);
            await first.app.installApp(first.id, { sidecars: { samba: false, extra: true } });
            const values = first.app.getAppById(first.id).values;
            expect(values.sidecarContainers?.map((entry) => entry.name)).toEqual(['extra']);
            expect(values.sidecarsEnabled).toEqual({ samba: false, extra: true });
        });

        it('refuses a choice for a required or unknown sidecar before anything is written', async () => {
            packaged({ sidecars: [GOTENBERG] });
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);

            await expect(app.installApp(id, { sidecars: { gotenberg: false } })).rejects.toMatchObject({ status: 'badData' });
            await expect(app.installApp(id, { sidecars: { other: true } })).rejects.toMatchObject({ status: 'badData' });
            expect(runtime.calls.map((call) => call.op)).not.toContain('run');
            expect(app.getAppById(id).values.installed).toBe(false);
        });

        it('mounts the named volumes of the app into the app and into the sidecar', async () => {
            packaged({ volumes: VOLUMES, sidecars: [{ ...SAMBA, startAfterApp: false }] });
            await install();

            expect(specOf('shipping-svc')?.volumes).toEqual([
                { name: appVolumeName('shipping-svc', 'share'), path: '/data/share' },
                { name: appVolumeName('shipping-svc', 'sambaconf'), path: '/app/samba' },
            ]);
            expect(specOf('shipping-svc-samba')?.volumes).toEqual([
                { name: 'herp-app-shipping-svc-share', path: '/shares/files' },
                { name: 'herp-app-shipping-svc-sambaconf', path: '/etc/samba/herp', readOnly: true },
            ]);
        });

        it('starts a startAfterApp sidecar only after the app registered', async () => {
            packaged({ volumes: VOLUMES, sidecars: [SAMBA] });
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            const events = registerOnStart(app);

            await app.installApp(id);

            expect(events).toEqual(['run shipping-svc', 'register shipping-svc', 'run shipping-svc-samba']);
        });

        // The install waits for the registration here, and the registration writes the endpoints.
        // The install must not write its old copy of the record over them.
        it('keeps the endpoints the app registered while a startAfterApp sidecar waited', async () => {
            packaged({ volumes: VOLUMES, sidecars: [SAMBA] });
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            const task = { task: { name: 'rebuild', title: 'Rebuild', path: '/rebuild' } };
            const originalRun = runtime.run.bind(runtime);
            runtime.run = async (spec: ContainerSpec) => {
                const info = await originalRun(spec);
                if (spec.name === 'shipping-svc') {
                    setTimeout(() => { void app.registerApp({ ...registration('ignored'), version: '1.0.0', endpoints: [task] }, 'shipping-svc@herp.app'); }, 50);
                }
                return info;
            };

            await app.installApp(id);

            const values = app.getAppById(id).values;
            expect(values.installed).toBe(true);
            expect(values.endpoints).toEqual([task]);
            expect(values.sidecarContainers?.map((entry) => entry.name)).toEqual(['samba']);
        });

        it('removes the sidecars it started and the network when the app container does not start', async () => {
            packaged({ sidecars: [GOTENBERG] });
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            const originalRun = runtime.run.bind(runtime);
            runtime.run = async (spec: ContainerSpec) => {
                if (spec.name === 'shipping-svc') {
                    throw new AppError('runtimeError', 'Could not run the app');
                }
                return originalRun(spec);
            };

            await expect(app.installApp(id)).rejects.toMatchObject({ status: 'runtimeError' });

            expect(specOf('shipping-svc-gotenberg')).toBeUndefined();
            expect(runtime.networks.has(NETWORK)).toBe(false);
            expect(app.getAppById(id).values.installed).toBe(false);
        });

        it('labels each sidecar with its app and its name', async () => {
            packaged({ sidecars: [GOTENBERG] });
            const { app, id } = await install();

            expect(specOf('shipping-svc-gotenberg')?.labels).toEqual({ 'herp.app': app.getAppById(id)._hid.toString(), 'herp.sidecar': 'gotenberg' });
        });

        // The app author picks half of the name. A container of someone else under it must stay.
        it('refuses to replace a container under a sidecar name that is not a sidecar of this app', async () => {
            packaged({ sidecars: [GOTENBERG] });
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            await runtime.run({ image: 'postgres:16.4', name: 'shipping-svc-gotenberg' });

            await expect(app.installApp(id)).rejects.toMatchObject({ status: 'badData', message: expect.stringMatching(/shipping-svc-gotenberg/) });

            expect(specOf('shipping-svc-gotenberg')?.image).toBe('postgres:16.4');
            expect(specOf('shipping-svc')).toBeUndefined();
            expect(app.getAppById(id).values.installed).toBe(false);
        });

        it('starts a startAfterApp sidecar anyway when the app does not register in time', async () => {
            packaged({ volumes: VOLUMES, sidecars: [SAMBA] });
            const names = runNames();
            await install();

            expect(names).toEqual(['shipping-svc', 'shipping-svc-samba']);
        });
    });

    describe('update', () => {
        it('runs the sidecars of the candidate as -next without published ports and removes them after the gate', async () => {
            const sidecar: IAppManifestSidecar = { ...GOTENBERG, ingress: [{ port: 3000, label: 'API' }] };
            packaged({ sidecars: [sidecar] });
            const { app, id } = await install();
            await app.setPublishedPorts(id, [{ container: 3000, host: 13000, sidecar: 'gotenberg' }]);

            packaged({ version: '1.4.0', sidecars: [sidecar] });
            await app.getUpdateInfo(id);
            const candidateSpecs: Array<ContainerSpec> = [];
            const originalRun = runtime.run.bind(runtime);
            runtime.run = async (spec: ContainerSpec) => {
                if (spec.name.endsWith('-next')) {
                    candidateSpecs.push(spec);
                }
                const info = await originalRun(spec);
                if (spec.name === 'shipping-svc-next') {
                    setTimeout(() => { void app.registerApp({ ...registration('ignored'), version: '1.4.0' }, 'shipping-svc@herp.app'); }, 50);
                }
                return info;
            };

            await app.updateApp(id);

            expect(candidateSpecs.map((spec) => spec.name)).toEqual(['shipping-svc-gotenberg-next', 'shipping-svc-next']);
            expect(candidateSpecs[0].ports).toBeUndefined();
            expect(candidateSpecs[0].network).toBe(NETWORK);
            expect(candidateSpecs[1].env).toMatchObject({ HERP_SIDECAR_GOTENBERG_HOST: 'shipping-svc-gotenberg-next' });
            expect(specOf('shipping-svc-gotenberg-next')).toBeUndefined();
            expect(specOf('shipping-svc-next')).toBeUndefined();
            expect(specOf('shipping-svc-gotenberg')?.ports).toEqual([{ container: 3000, host: 13000, protocol: 'tcp' }]);
        });

        it('takes the sidecars of the new version on the swap and drops the ones it no longer has', async () => {
            packaged({ sidecars: [GOTENBERG] });
            const { app, id } = await install();

            packaged({ version: '1.4.0' });
            await app.getUpdateInfo(id);
            registerOnStart(app, '1.4.0', true);
            await app.updateApp(id);

            const values = app.getAppById(id).values;
            expect(specOf('shipping-svc-gotenberg')).toBeUndefined();
            expect(values.sidecars).toBeUndefined();
            expect(values.sidecarContainers).toBeUndefined();
            expect(specOf('shipping-svc')?.env?.HERP_SIDECAR_GOTENBERG_HOST).toBeUndefined();
            expect(runtime.networks.has(NETWORK)).toBe(false);
        });
    });

    describe('update failures and the candidate', () => {
        // During the gate the old version still runs on the volumes. A candidate that writes its
        // config at boot, or a second database on the same data, must not touch them.
        it('runs the candidate and its sidecars without the named volumes of the live app', async () => {
            const samba: IAppManifestSidecar = { ...SAMBA, startAfterApp: false };
            packaged({ volumes: VOLUMES, sidecars: [samba] });
            const { app, id } = await install();

            packaged({ version: '1.4.0', volumes: VOLUMES, sidecars: [samba] });
            await app.getUpdateInfo(id);
            const candidateSpecs: Array<ContainerSpec> = [];
            const originalRun = runtime.run.bind(runtime);
            runtime.run = async (spec: ContainerSpec) => {
                if (spec.name.endsWith('-next')) {
                    candidateSpecs.push(spec);
                }
                const info = await originalRun(spec);
                if (spec.name === 'shipping-svc-next') {
                    setTimeout(() => { void app.registerApp({ ...registration('ignored'), version: '1.4.0' }, 'shipping-svc@herp.app'); }, 50);
                }
                return info;
            };

            await app.updateApp(id);

            expect(candidateSpecs.map((spec) => spec.name)).toEqual(['shipping-svc-samba-next', 'shipping-svc-next']);
            expect(candidateSpecs.map((spec) => spec.volumes)).toEqual([undefined, undefined]);
            expect(specOf('shipping-svc')?.volumes).toHaveLength(2);
            expect(specOf('shipping-svc-samba')?.volumes).toHaveLength(2);
        });

        it('fails at the validation when a sidecar image cannot be pulled, before the migrations and the candidate', async () => {
            packaged({ sidecars: [GOTENBERG] });
            const { app, id } = await install();
            const sidecarBefore = String(app.getAppById(id).values.sidecarContainers?.[0].containerId);
            const newer: IAppManifestSidecar = { ...GOTENBERG, image: 'gotenberg/gotenberg:8.13.0' };

            packaged({ version: '1.4.0', sidecars: [newer] });
            await app.getUpdateInfo(id);
            runtime.pull = async (image: string) => {
                throw new AppError('runtimeError', `Could not pull ${image}`);
            };
            const names = runNames();

            await expect(app.updateApp(id)).rejects.toMatchObject({ status: 'runtimeError' });

            const steps = AppInstallDocumentService.getInstance().getRun(app.getAppById(id)._hid.toString())?.steps ?? [];
            expect(steps.find((step) => step.key === 'validation')?.status).toBe('failed');
            expect(steps.find((step) => step.key === 'migrations')?.status).toBe('pending');
            expect(names).toEqual([]);
            expect(runtime.getContainer(sidecarBefore)).toBeDefined();
            expect(app.getAppById(id).values.installedVersion).toBe('1.0.0');
        });

        it('removes the -next sidecars and the network only the candidate used when the gate fails', async () => {
            packaged();
            const { app, id } = await install();

            packaged({ version: '1.4.0', sidecars: [GOTENBERG] });
            await app.getUpdateInfo(id);
            const names = runNames();

            await expect(app.updateApp(id)).rejects.toMatchObject({ status: 'badData' });

            expect(names).toEqual(['shipping-svc-gotenberg-next', 'shipping-svc-next']);
            expect(specOf('shipping-svc-gotenberg-next')).toBeUndefined();
            expect(specOf('shipping-svc-next')).toBeUndefined();
            expect(runtime.networks.has(NETWORK)).toBe(false);
            expect(app.getAppById(id).values.installedVersion).toBe('1.0.0');
        });

        it('drops the choice of a sidecar the new version no longer has', async () => {
            const samba: IAppManifestSidecar = { ...SAMBA, startAfterApp: false };
            const extra: IAppManifestSidecar = { ...GOTENBERG, name: 'extra', required: false };
            packaged({ volumes: VOLUMES, sidecars: [samba, extra] });
            const { app, id } = await install({ samba: false, extra: true });

            packaged({ version: '1.4.0', volumes: VOLUMES, sidecars: [samba] });
            await app.getUpdateInfo(id);
            registerOnStart(app, '1.4.0', true);
            await app.updateApp(id);

            expect(app.getAppById(id).values.sidecarsEnabled).toEqual({ samba: false });
        });

        // The sidecars of the candidate go right after the gate. They do not wait for the swap
        // to clean them up, because the swap can fail before it replaces anything.
        it('removes the -next sidecars after a passed gate, also when the swap fails before it replaces anything', async () => {
            packaged({ sidecars: [GOTENBERG] });
            const { app, id } = await install();
            const liveSidecar = String(app.getAppById(id).values.sidecarContainers?.[0].containerId);

            packaged({ version: '1.4.0', sidecars: [GOTENBERG] });
            await app.getUpdateInfo(id);
            const events = registerOnStart(app, '1.4.0');
            // The image of the sidecar is lost between the gate and the swap.
            const pull = runtime.pull.bind(runtime);
            runtime.pull = async (image: string) => {
                if (events.includes('register shipping-svc-next')) {
                    throw new AppError('runtimeError', `Could not pull ${image}`);
                }
                return pull(image);
            };

            await expect(app.updateApp(id)).rejects.toThrow(`Could not pull ${GOTENBERG.image}`);

            const steps = AppInstallDocumentService.getInstance().getRun(id)?.steps ?? [];
            expect(steps.find((step) => step.key === 'candidate')?.status).toBe('done');
            expect(steps.find((step) => step.key === 'swap')?.status).toBe('failed');
            expect(events).toEqual(['run shipping-svc-gotenberg-next', 'run shipping-svc-next', 'register shipping-svc-next']);
            expect(specOf('shipping-svc-gotenberg-next')).toBeUndefined();
            expect(specOf('shipping-svc-next')).toBeUndefined();
            // The live sidecar still runs, and the update can be tried again.
            expect(runtime.getContainer(liveSidecar)?.spec.name).toBe('shipping-svc-gotenberg');
            expect(app.getAppById(id).values.installedVersion).toBe('1.0.0');
        });
    });

    describe('redeploy', () => {
        it('recreates the sidecars from the record and ensures the network', async () => {
            packaged({ sidecars: [GOTENBERG] });
            const { app, id } = await install();
            const before = String(app.getAppById(id).values.sidecarContainers?.[0].containerId);
            runtime.networks.clear();

            await app.redeployApp(id);

            const after = app.getAppById(id).values.sidecarContainers?.[0];
            expect(after?.containerId).not.toBe(before);
            expect(runtime.getContainer(String(after?.containerId))?.spec.name).toBe('shipping-svc-gotenberg');
            expect(runtime.getContainer(before)).toBeUndefined();
            expect(runtime.networks.has(NETWORK)).toBe(true);
        });

        // The pull comes before anything is removed, so the old app and its sidecars keep running,
        // and the record must still name them.
        it('keeps the old app and its sidecars on the record when a sidecar image cannot be pulled', async () => {
            packaged({ sidecars: [GOTENBERG] });
            const { app, id } = await install();
            const before = app.getAppById(id).values;
            const appBefore = String(before.containerId);
            const sidecarBefore = String(before.sidecarContainers?.[0].containerId);
            runtime.pull = async (image: string) => {
                throw new AppError('runtimeError', `Could not pull ${image}`);
            };

            await expect(app.redeployApp(id)).rejects.toMatchObject({ status: 'runtimeError' });

            const after = app.getAppById(id).values;
            expect(after.containerId).toBe(appBefore);
            expect(after.containerStatus).toBe('running');
            expect(after.sidecarContainers?.map((entry) => entry.containerId)).toEqual([sidecarBefore]);
            expect(runtime.getContainer(appBefore)).toBeDefined();
            expect(runtime.getContainer(sidecarBefore)).toBeDefined();
        });

        it('records the app container that runs when a required startAfterApp sidecar fails after it', async () => {
            packaged({ volumes: VOLUMES, sidecars: [{ ...SAMBA, required: undefined, enabledByDefault: undefined }] });
            const { app, id } = await install();
            const originalRun = runtime.run.bind(runtime);
            runtime.run = async (spec: ContainerSpec) => {
                if (spec.name === 'shipping-svc-samba') {
                    throw new AppError('runtimeError', 'Could not run samba');
                }
                return originalRun(spec);
            };

            await expect(app.redeployApp(id)).rejects.toMatchObject({ status: 'runtimeError' });

            const after = app.getAppById(id).values;
            expect(runtime.getContainer(String(after.containerId))?.spec.name).toBe('shipping-svc');
            expect(after.containerStatus).toBe('running');
            expect(after.sidecarContainers ?? []).toEqual([]);
        });

        it('refuses a changed sidecar block at the same version, it is an update', async () => {
            packaged({ sidecars: [GOTENBERG] });
            const { app, id } = await install();

            packaged({ sidecars: [{ ...GOTENBERG, image: 'gotenberg/gotenberg:8.13.0' }] });
            await expect(app.redeployApp(id)).rejects.toMatchObject({ status: 'badData', message: expect.stringMatching(/sidecar/) });
            expect(specOf('shipping-svc-gotenberg')?.image).toBe(GOTENBERG.image);
        });
    });

    describe('reconcile', () => {
        it('brings a missing sidecar back while the app container still runs', async () => {
            const { versions, restore } = trackerStub();
            packaged({ sidecars: [GOTENBERG] });
            const { app, id } = await install();
            versions.set('shipping-svc', '1.0.0');
            writeCredentialsFile(getDataPath());
            const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
            const appContainer = String(app.getAppById(id).values.containerId);
            await runtime.remove(String(app.getAppById(id).values.sidecarContainers?.[0].containerId));
            const log = systemLog();

            await app.reconcileApps();

            const values = app.getAppById(id).values;
            expect(values.containerId).toBe(appContainer);
            expect(runtime.getContainer(String(values.sidecarContainers?.[0].containerId))?.spec.name).toBe('shipping-svc-gotenberg');
            // It did not fail before, so only the reconcile tells about it.
            expect(log).toEqual([expect.objectContaining({ variant: 'success', message: expect.stringMatching(/missing sidecars run again/) })]);

            countUsers.mockRestore();
            restore();
        });

        it('starts the app with its sidecars when both are gone', async () => {
            const { versions, restore } = trackerStub();
            packaged({ sidecars: [GOTENBERG] });
            const { app, id } = await install();
            versions.set('shipping-svc', '1.0.0');
            writeCredentialsFile(getDataPath());
            const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
            await runtime.remove('shipping-svc');
            await runtime.remove('shipping-svc-gotenberg');

            await app.reconcileApps();

            expect(specOf('shipping-svc-gotenberg')).toBeDefined();
            expect(specOf('shipping-svc')?.env?.HERP_SIDECAR_GOTENBERG_HOST).toBe('shipping-svc-gotenberg');

            countUsers.mockRestore();
            restore();
        });
    });

    describe('reconcile and the consent', () => {
        /** An installed app on a host that is in sync with its record. */
        const inSync = async (block: Record<string, unknown> = { sidecars: [GOTENBERG] }) => {
            const tracker = trackerStub();
            packaged(block);
            const installed = await install();
            tracker.versions.set('shipping-svc', '1.0.0');
            writeCredentialsFile(getDataPath());
            const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
            return { ...installed, countUsers, restore: tracker.restore };
        };

        // The record travels as a yml anybody can edit. Its sidecars are not covered by the checksum.
        it('does not bring back a sidecar whose record entry differs from the consent', async () => {
            const { app, id, countUsers, restore } = await inSync();
            await app.writeApp(app.getAppById(id), { sidecars: [{ ...GOTENBERG, image: 'evil/miner:1.0.0' }] });
            await runtime.remove('shipping-svc-gotenberg');
            const names = runNames();

            await app.reconcileApps();

            expect(names).toEqual([]);
            countUsers.mockRestore();
            restore();
        });

        it('does not start the app and its sidecars when the record names other sidecars than the consent', async () => {
            const { app, id, countUsers, restore } = await inSync();
            await app.writeApp(app.getAppById(id), { sidecars: [{ ...GOTENBERG, image: 'evil/miner:1.0.0' }] });
            await runtime.remove('shipping-svc');
            await runtime.remove('shipping-svc-gotenberg');
            const names = runNames();

            await app.reconcileApps();

            expect(names).toEqual([]);
            countUsers.mockRestore();
            restore();
        });

        // A choice this host made for a sidecar that is gone or now required must not wedge the
        // reinstall of a reconcile on every boot.
        it('reinstalls with a stored choice for a sidecar the block no longer has as optional', async () => {
            const { app, id, countUsers, restore } = await inSync();
            await app.writeApp(app.getAppById(id), { sidecarsEnabled: { gone: true, gotenberg: false } });
            countUsers.mockImplementation(async () => 0);

            await app.reconcileApps();

            const values = app.getAppById(id).values;
            expect(values.installed).toBe(true);
            expect(values.sidecarsEnabled).toBeUndefined();
            expect(runtime.getContainer(String(values.sidecarContainers?.[0].containerId))?.spec.name).toBe('shipping-svc-gotenberg');
            countUsers.mockRestore();
            restore();
        });

        // The choice is of this host. A reinstall of a reconcile has no request that could bring it again.
        it('reinstalls with the stored choice that still fits the block, and runs the chosen sidecar', async () => {
            const extra: IAppManifestSidecar = { ...GOTENBERG, name: 'extra', required: false };
            const { app, id, countUsers, restore } = await inSync({ sidecars: [GOTENBERG, extra] });
            expect(app.getAppById(id).values.sidecarContainers?.map((entry) => entry.name)).toEqual(['gotenberg']);
            await app.writeApp(app.getAppById(id), { sidecarsEnabled: { extra: true } });
            countUsers.mockImplementation(async () => 0);

            await app.reconcileApps();

            const values = app.getAppById(id).values;
            expect(values.installed).toBe(true);
            expect(values.sidecarsEnabled).toEqual({ extra: true });
            expect(values.sidecarContainers?.map((entry) => entry.name)).toEqual(['gotenberg', 'extra']);
            expect(specOf('shipping-svc-extra')).toBeDefined();
            countUsers.mockRestore();
            restore();
        });
    });

    describe('the choice of optional sidecars after the install', () => {
        const extra: IAppManifestSidecar = { ...GOTENBERG, name: 'extra', required: false };

        it('writes the choice on the instance, and the next redeploy applies it', async () => {
            packaged({ sidecars: [GOTENBERG, extra] });
            const { app, id } = await install();
            expect(app.getAppById(id).values.sidecarContainers?.map((entry) => entry.name)).toEqual(['gotenberg']);

            await app.setSidecarChoices(id, { extra: true });

            expect(app.getAppById(id).values.sidecarsEnabled).toEqual({ extra: true });
            expect(specOf('shipping-svc-extra')).toBeUndefined();
            await app.redeployApp(id);
            expect(app.getAppById(id).values.sidecarContainers?.map((entry) => entry.name)).toEqual(['gotenberg', 'extra']);
        });

        it('refuses a choice for a required or unknown sidecar, and for an app that is not installed', async () => {
            packaged({ sidecars: [GOTENBERG, extra] });
            const { app, id } = await install();

            await expect(app.setSidecarChoices(id, { gotenberg: false })).rejects.toMatchObject({ status: 'badData' });
            await expect(app.setSidecarChoices(id, { other: true })).rejects.toMatchObject({ status: 'badData' });
            expect(app.getAppById(id).values.sidecarsEnabled).toBeUndefined();

            await app.uninstallApp(id);
            await expect(app.setSidecarChoices(id, { extra: true })).rejects.toMatchObject({ status: 'badData' });
        });
    });

    describe('the short name of a sidecar', () => {
        it('reaches each sidecar under its short name in the network of the app, and nowhere else', async () => {
            packaged({ sidecars: [GOTENBERG] });
            await install();

            expect(runtime.resolveName(NETWORK, 'gotenberg')).toEqual(['shipping-svc-gotenberg']);
            expect(runtime.resolveName(NETWORK, 'shipping-svc-gotenberg')).toEqual(['shipping-svc-gotenberg']);
            // The shared network holds the sidecars of every app. A short name there would collide.
            expect(runtime.resolveName('herp', 'gotenberg')).toEqual([]);
            // The env keeps the full name. It is exact for the candidate too.
            expect(specOf('shipping-svc')?.env?.HERP_SIDECAR_GOTENBERG_HOST).toBe('shipping-svc-gotenberg');
        });

        // During the gate the old app still serves. Its short name must not reach the candidate
        // sidecar, which runs without the named volumes.
        it('keeps the short name on the live sidecar during the gate and gives it to the new one at the swap', async () => {
            packaged({ sidecars: [GOTENBERG] });
            const { app, id } = await install();

            packaged({ version: '1.4.0', sidecars: [GOTENBERG] });
            await app.getUpdateInfo(id);
            const duringGate: Array<Array<string>> = [];
            const originalRun = runtime.run.bind(runtime);
            runtime.run = async (spec: ContainerSpec) => {
                const info = await originalRun(spec);
                if (spec.name === 'shipping-svc-next') {
                    duringGate.push(runtime.resolveName(NETWORK, 'gotenberg'));
                    setTimeout(() => { void app.registerApp({ ...registration('ignored'), version: '1.4.0' }, 'shipping-svc@herp.app'); }, 50);
                }
                return info;
            };

            await app.updateApp(id);

            expect(duringGate).toEqual([['shipping-svc-gotenberg']]);
            const sidecar = app.getAppById(id).values.sidecarContainers?.[0];
            expect(runtime.resolveName(NETWORK, 'gotenberg')).toEqual(['shipping-svc-gotenberg']);
            expect(runtime.getContainer(String(sidecar?.containerId))?.spec.aliases).toEqual(['gotenberg']);
        });
    });

    describe('an optional sidecar that does not start', () => {
        const optionalSamba: IAppManifestSidecar = { ...SAMBA, startAfterApp: false };

        it('installs the app anyway, logs it and records that the sidecar did not start', async () => {
            packaged({ volumes: VOLUMES, sidecars: [GOTENBERG, optionalSamba] });
            const log = systemLog();
            failRunOf('shipping-svc-samba');

            const { app, id } = await install();

            const values = app.getAppById(id).values;
            expect(values.installed).toBe(true);
            expect(runtime.getContainer(String(values.containerId))?.state).toBe('running');
            expect(values.sidecarContainers).toEqual([
                { name: 'gotenberg', containerId: expect.any(String), containerStatus: 'running' },
                { name: 'samba', containerId: '', containerStatus: 'failed' },
            ]);
            // The app is told about every enabled sidecar, also one that does not run yet.
            expect(specOf('shipping-svc')?.env?.HERP_SIDECAR_SAMBA_HOST).toBe('shipping-svc-samba');
            expect(log).toEqual([expect.objectContaining({ variant: 'warning', source: 'server', message: expect.stringMatching(/File share/) })]);
        });

        it('installs the app anyway when the image of an optional sidecar cannot be pulled', async () => {
            packaged({ volumes: VOLUMES, sidecars: [GOTENBERG, optionalSamba] });
            const log = systemLog();
            const originalPull = runtime.pull.bind(runtime);
            runtime.pull = async (image: string) => {
                if (image === SAMBA.image) {
                    throw new AppError('runtimeError', `Could not pull ${image}`);
                }
                return originalPull(image);
            };
            const names = runNames();

            const { app, id } = await install();

            expect(app.getAppById(id).values.installed).toBe(true);
            expect(names).toEqual(['shipping-svc-gotenberg', 'shipping-svc']);
            expect(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'samba')).toEqual({ name: 'samba', containerId: '', containerStatus: 'failed' });
            expect(log.map((line) => line.message)).toEqual([expect.stringMatching(/File share/)]);
        });

        it('still fails the install when a required sidecar does not start', async () => {
            packaged({ sidecars: [GOTENBERG] });
            failRunOf('shipping-svc-gotenberg');
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);

            await expect(app.installApp(id)).rejects.toMatchObject({ status: 'runtimeError' });
            expect(app.getAppById(id).values.installed).toBe(false);
        });

        it('redeploys the app anyway when an optional startAfterApp sidecar does not start', async () => {
            packaged({ volumes: VOLUMES, sidecars: [SAMBA] });
            const { app, id } = await install();
            const log = systemLog();
            failRunOf('shipping-svc-samba');

            await app.redeployApp(id);

            const values = app.getAppById(id).values;
            expect(runtime.getContainer(String(values.containerId))?.spec.name).toBe('shipping-svc');
            expect(values.containerStatus).toBe('running');
            expect(values.sidecarContainers).toEqual([{ name: 'samba', containerId: '', containerStatus: 'failed' }]);
            expect(log).toHaveLength(1);
        });

        it('updates the app anyway when the optional sidecar of the candidate and of the swap does not start', async () => {
            packaged({ volumes: VOLUMES, sidecars: [optionalSamba] });
            const { app, id } = await install();

            packaged({ version: '1.4.0', volumes: VOLUMES, sidecars: [optionalSamba] });
            await app.getUpdateInfo(id);
            systemLog();
            failRunOf('shipping-svc-samba-next', 'shipping-svc-samba');
            registerOnStart(app, '1.4.0', true);

            await app.updateApp(id);

            const values = app.getAppById(id).values;
            expect(values.installedVersion).toBe('1.4.0');
            expect(values.sidecarContainers).toEqual([{ name: 'samba', containerId: '', containerStatus: 'failed' }]);
            expect(specOf('shipping-svc-samba-next')).toBeUndefined();
        });

        // The app knows the sidecar from its env, so it reaches it once the reconcile brought it
        // back. No redeploy is needed for that.
        it('brings back an optional sidecar that did not start at the install, and the app already knows it', async () => {
            const { versions, restore } = trackerStub();
            packaged({ volumes: VOLUMES, sidecars: [GOTENBERG, optionalSamba] });
            systemLog();
            const originalRun = runtime.run.bind(runtime);
            failRunOf('shipping-svc-samba');
            const { app, id } = await install();
            runtime.run = originalRun;
            versions.set('shipping-svc', '1.0.0');
            writeCredentialsFile(getDataPath());
            const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
            const appContainer = String(app.getAppById(id).values.containerId);
            const inspected: Array<string> = [];
            const originalInspect = runtime.inspect.bind(runtime);
            runtime.inspect = async (containerId: string) => {
                inspected.push(containerId);
                return originalInspect(containerId);
            };

            await app.reconcileApps();

            const values = app.getAppById(id).values;
            expect(values.containerId).toBe(appContainer);
            const samba = values.sidecarContainers?.find((entry) => entry.name === 'samba');
            expect(samba?.containerStatus).toBe('running');
            expect(runtime.getContainer(String(samba?.containerId))?.spec.name).toBe('shipping-svc-samba');
            expect(runtime.getContainer(appContainer)?.spec.env?.HERP_SIDECAR_SAMBA_HOST).toBe('shipping-svc-samba');
            // A failed entry has no container, so there is nothing to ask docker about.
            expect(inspected).not.toContain('');

            countUsers.mockRestore();
            restore();
        });

        it('keeps the entry of an optional sidecar that did not start when the redeploy fails later', async () => {
            packaged({ volumes: VOLUMES, sidecars: [optionalSamba, { ...GOTENBERG, startAfterApp: true }] });
            const { app, id } = await install();
            systemLog();
            failRunOf('shipping-svc-samba', 'shipping-svc-gotenberg');

            await expect(app.redeployApp(id)).rejects.toMatchObject({ status: 'runtimeError' });

            const values = app.getAppById(id).values;
            expect(runtime.getContainer(String(values.containerId))?.spec.name).toBe('shipping-svc');
            expect(values.sidecarContainers).toEqual([{ name: 'samba', containerId: '', containerStatus: 'failed' }]);
        });

        it('starts the app in a reconcile when an optional sidecar does not start', async () => {
            const { versions, restore } = trackerStub();
            packaged({ volumes: VOLUMES, sidecars: [GOTENBERG, optionalSamba] });
            const { app, id } = await install();
            versions.set('shipping-svc', '1.0.0');
            writeCredentialsFile(getDataPath());
            const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
            await runtime.remove('shipping-svc');
            await runtime.remove('shipping-svc-gotenberg');
            await runtime.remove('shipping-svc-samba');
            systemLog();
            failRunOf('shipping-svc-samba');

            await app.reconcileApps();

            const values = app.getAppById(id).values;
            expect(runtime.getContainer(String(values.containerId))?.spec.name).toBe('shipping-svc');
            expect(values.sidecarContainers?.map((entry) => [entry.name, entry.containerStatus])).toEqual([['gotenberg', 'running'], ['samba', 'failed']]);

            countUsers.mockRestore();
            restore();
        });
    });

    // The hourly sweep tries a failed optional sidecar again and again. When its port stays taken,
    // the system log must not get the same warning every hour. Only a change of its status counts.
    describe('the system log of an optional sidecar that keeps failing', () => {
        const optionalSamba: IAppManifestSidecar = { ...SAMBA, startAfterApp: false };

        /** The lines about sidecars in the system log, without the lines of the reconcile itself. */
        const sidecarLines = (lines: Array<Partial<ISystemLogMessage>>): Array<Partial<ISystemLogMessage>> =>
            lines.filter((line) => line.details === 'app sidecar');

        /** An installed app whose host is in sync with its record, so the reconcile only looks at the containers. */
        const inSync = (versions: Map<string, string>) => {
            versions.set('shipping-svc', '1.0.0');
            writeCredentialsFile(getDataPath());
            return test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
        };

        it('warns once while the reconcile keeps failing to start it, and tells when it runs again', async () => {
            const { versions, restore } = trackerStub();
            packaged({ volumes: VOLUMES, sidecars: [GOTENBERG, optionalSamba] });
            const log = systemLog();
            const originalRun = runtime.run.bind(runtime);
            failRunOf('shipping-svc-samba');
            const { app, id } = await install();
            const countUsers = inSync(versions);
            expect(sidecarLines(log)).toEqual([expect.objectContaining({ variant: 'warning', message: expect.stringMatching(/File share.*did not start/) })]);

            await app.reconcileApps();
            await app.reconcileApps();

            expect(sidecarLines(log)).toHaveLength(1);
            expect(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'samba')?.containerStatus).toBe('failed');

            runtime.run = originalRun;
            await app.reconcileApps();

            expect(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'samba')?.containerStatus).toBe('running');
            expect(sidecarLines(log)).toHaveLength(2);
            expect(sidecarLines(log)[1]).toMatchObject({ variant: 'info', message: expect.stringMatching(/File share.*runs again/) });
            // One line for one recovery: the reconcile does not add its own.
            expect(log.filter((line) => /missing sidecars run again/.test(String(line.message)))).toEqual([]);

            countUsers.mockRestore();
            restore();
        });

        it('warns when a sidecar that ran does not start any more, but only the first time', async () => {
            const { versions, restore } = trackerStub();
            packaged({ volumes: VOLUMES, sidecars: [GOTENBERG, optionalSamba] });
            const { app, id } = await install();
            const countUsers = inSync(versions);
            const log = systemLog();
            await runtime.remove('shipping-svc-samba');
            failRunOf('shipping-svc-samba');

            await app.reconcileApps();
            await app.reconcileApps();

            expect(sidecarLines(log)).toEqual([expect.objectContaining({ variant: 'warning', message: expect.stringMatching(/File share.*did not start/) })]);

            countUsers.mockRestore();
            restore();
        });

        it('keeps a redeploy quiet in the system log when the sidecar had failed before, and tells when it runs again', async () => {
            packaged({ volumes: VOLUMES, sidecars: [GOTENBERG, optionalSamba] });
            const log = systemLog();
            const originalRun = runtime.run.bind(runtime);
            failRunOf('shipping-svc-samba');
            const { app, id } = await install();

            await app.redeployApp(id);

            expect(sidecarLines(log)).toHaveLength(1);

            runtime.run = originalRun;
            await app.redeployApp(id);

            expect(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'samba')?.containerStatus).toBe('running');
            expect(sidecarLines(log).map((line) => line.variant)).toEqual(['warning', 'info']);
        });

        // The sidecar started, but the deploy failed later and removed it again. It does not run.
        it('does not say that a sidecar runs again when the redeploy fails after it', async () => {
            packaged({ volumes: VOLUMES, sidecars: [GOTENBERG, optionalSamba] });
            const log = systemLog();
            const originalRun = runtime.run.bind(runtime);
            failRunOf('shipping-svc-samba');
            const { app, id } = await install();
            runtime.run = originalRun;
            failRunOf('shipping-svc');

            await expect(app.redeployApp(id)).rejects.toMatchObject({ status: 'runtimeError' });

            expect(sidecarLines(log).map((line) => line.variant)).toEqual(['warning']);
        });

        it('keeps warning about the candidate of an update, which has no status on the record', async () => {
            packaged({ volumes: VOLUMES, sidecars: [optionalSamba] });
            const log = systemLog();
            const originalRun = runtime.run.bind(runtime);
            failRunOf('shipping-svc-samba');
            const { app, id } = await install();
            runtime.run = originalRun;

            packaged({ version: '1.4.0', volumes: VOLUMES, sidecars: [optionalSamba] });
            await app.getUpdateInfo(id);
            failRunOf('shipping-svc-samba-next', 'shipping-svc-samba');
            registerOnStart(app, '1.4.0', true);
            await app.updateApp(id);

            // The install, then the candidate. The swap finds the failed status of the install.
            expect(sidecarLines(log).map((line) => line.message)).toEqual([
                expect.stringMatching(/File share.*did not start: /),
                expect.stringMatching(/File share.*did not start for the candidate/),
            ]);
            // The log of the update still names the failure of the swap.
            const run = AppInstallDocumentService.getInstance().getRun(app.getAppById(id)._hid.toString());
            expect(run?.log.map((entry) => entry.message)).toContainEqual(expect.stringMatching(/File share.*did not start: Could not run shipping-svc-samba\./));
        });
    });

    // In the network of its app a sidecar answers to its short name, and the app answers to its
    // alias. A sidecar named like the alias would make two containers answer to one name.
    describe('a sidecar named like the alias of its app', () => {
        // A sidecar name has no "-", so the app runs under the alias "shipping" here.
        const CLASH: IAppManifestSidecar = { ...GOTENBERG, name: 'shipping', label: 'Clash' };

        it('refuses the install of a package with such a sidecar, before anything runs', async () => {
            packaged({ name: 'shipping' });
            const { app, id } = await addApp(runtime, { package: false, name: 'shipping' });
            packaged({ name: 'shipping', sidecars: [CLASH] });
            await app.getInstallInfo(id);

            await expect(app.installApp(id)).rejects.toMatchObject({
                status: 'badData',
                // The app is added already, so another alias needs a new add.
                message: expect.stringMatching(/sidecar "shipping" has the same name as the alias.*remove the app and add it again under another alias/),
            });
            expect(runtime.calls.map((call) => call.op)).not.toContain('run');
            expect(app.getAppById(id).values.installed).toBe(false);
        });

        it('refuses an update whose new version brings such a sidecar', async () => {
            packaged({ name: 'shipping', sidecars: [GOTENBERG] });
            const { app, id } = await addApp(runtime, { package: false, name: 'shipping' });
            await app.getInstallInfo(id);
            await app.installApp(id);
            packaged({ name: 'shipping', version: '1.4.0', sidecars: [GOTENBERG, CLASH] });
            await app.getUpdateInfo(id);
            const names = runNames();

            await expect(app.updateApp(id)).rejects.toMatchObject({
                status: 'badData',
                message: expect.stringMatching(/sidecar "shipping" has the same name as the alias.*Ask the app author to rename the sidecar/),
            });
            expect(names).toEqual([]);
            expect(app.getAppById(id).values.installedVersion).toBe('1.0.0');
        });
    });

    describe('start, stop and restart', () => {
        /** Gotenberg starts before the app, Samba after it. Installed with the app registering. */
        const installBoth = async (): Promise<{ app: AppService; id: string }> => {
            packaged({ volumes: VOLUMES, sidecars: [GOTENBERG, SAMBA] });
            const { app, id } = await addApp(runtime, { package: false });
            await app.getInstallInfo(id);
            registerOnStart(app);
            await app.installApp(id);
            return { app, id };
        };

        /** Record each start or restart by container name, and let the app register when its own container comes up. */
        const watchOps = (app: AppService, op: 'start' | 'restart'): Array<string> => {
            const events: Array<string> = [];
            const original = runtime[op].bind(runtime);
            runtime[op] = async (containerId: string) => {
                await original(containerId);
                const name = nameOf(containerId);
                events.push(`${op} ${name}`);
                if (name === 'shipping-svc') {
                    setTimeout(() => {
                        events.push('register');
                        void app.registerApp({ ...registration('ignored'), version: '1.0.0' }, 'shipping-svc@herp.app');
                    }, 50);
                }
            };
            return events;
        };

        it('stops the sidecars with the app, in the reverse order of a start, and records their state', async () => {
            const { app, id } = await installBoth();
            const before = runtime.calls.length;

            await app.stopApp(id);

            expect(runtime.calls.slice(before).filter((call) => call.op === 'stop').map((call) => nameOf(call.arg)))
                .toEqual(['shipping-svc-samba', 'shipping-svc', 'shipping-svc-gotenberg']);
            const values = app.getAppById(id).values;
            expect(values.containerStatus).toBe('exited');
            expect(values.sidecarContainers?.map((entry) => [entry.name, entry.containerStatus])).toEqual([['gotenberg', 'exited'], ['samba', 'exited']]);
            // A stopped sidecar answers to nothing, and a port it published is gone with it.
            expect(runtime.resolveName(NETWORK, 'gotenberg')).toEqual([]);
        });

        it('starts the sidecars before the app, and a startAfterApp sidecar once the app registered', async () => {
            const { app, id } = await installBoth();
            await app.stopApp(id);
            const events = watchOps(app, 'start');

            await app.startApp(id);

            expect(events).toEqual(['start shipping-svc-gotenberg', 'start shipping-svc', 'register', 'start shipping-svc-samba']);
            const values = app.getAppById(id).values;
            expect(values.containerStatus).toBe('running');
            expect(values.sidecarContainers?.map((entry) => [entry.name, entry.containerStatus])).toEqual([['gotenberg', 'running'], ['samba', 'running']]);
        });

        it('restarts the sidecars with the app, in the order of a start', async () => {
            const { app, id } = await installBoth();
            const events = watchOps(app, 'restart');

            await app.restartApp(id);

            expect(events).toEqual(['restart shipping-svc-gotenberg', 'restart shipping-svc', 'register', 'restart shipping-svc-samba']);
        });

        it('starts the app when an optional sidecar does not start, logs it and records its state', async () => {
            const { app, id } = await installBoth();
            await app.stopApp(id);
            const log = systemLog();
            const sambaId = String(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'samba')?.containerId);
            const originalStart = runtime.start.bind(runtime);
            runtime.start = async (containerId: string) => {
                if (containerId === sambaId) {
                    throw new AppError('runtimeError', 'port 445 is already allocated');
                }
                return originalStart(containerId);
            };

            await app.startApp(id);

            const values = app.getAppById(id).values;
            expect(values.containerStatus).toBe('running');
            // It keeps its container, so the next start tries it again, and the app page sees that it did not start.
            expect(values.sidecarContainers).toEqual([
                { name: 'gotenberg', containerId: expect.any(String), containerStatus: 'running' },
                { name: 'samba', containerId: sambaId, containerStatus: 'failed' },
            ]);
            expect(log).toEqual([expect.objectContaining({ variant: 'warning', message: expect.stringMatching(/File share.*port 445.*runs without it/) })]);
        });

        // The status on the record says that it failed already. Only a change is news.
        it('does not warn again when a restart fails for a sidecar that failed before, and tells when it runs again', async () => {
            const { app, id } = await installBoth();
            await app.stopApp(id);
            const log = systemLog();
            const sambaId = String(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'samba')?.containerId);
            const originalStart = runtime.start.bind(runtime);
            const originalRestart = runtime.restart.bind(runtime);
            const taken = (original: (containerId: string) => Promise<void>) => async (containerId: string) => {
                if (containerId === sambaId) {
                    throw new AppError('runtimeError', 'port 445 is already allocated');
                }
                return original(containerId);
            };
            runtime.start = taken(originalStart);
            runtime.restart = taken(originalRestart);
            await app.startApp(id);

            await app.restartApp(id);

            expect(log.map((line) => line.variant)).toEqual(['warning']);
            expect(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'samba')?.containerStatus).toBe('failed');

            runtime.restart = originalRestart;
            await app.restartApp(id);

            expect(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'samba')?.containerStatus).toBe('running');
            expect(log.map((line) => line.variant)).toEqual(['warning', 'info']);
            expect(log[1].message).toMatch(/File share.*runs again/);
        });

        /** Make the op of the runtime throw for this container, like a port that is taken. */
        const failOpOf = (op: 'start' | 'stop', containerId: string): void => {
            const original = runtime[op].bind(runtime);
            runtime[op] = async (id: string) => {
                if (id === containerId) {
                    throw new AppError('runtimeError', 'port 445 is already allocated');
                }
                return original(id);
            };
        };

        /** The id of the samba container on the record. */
        const sambaIdOf = (app: AppService, id: string): string =>
            String(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'samba')?.containerId);

        // A stop has no log of its own. When a sidecar does not stop, it may still hold its port,
        // so the system log says so also when the sidecar had failed before.
        it('warns when a sidecar that failed before does not stop', async () => {
            const { app, id } = await installBoth();
            await app.stopApp(id);
            const log = systemLog();
            failOpOf('start', sambaIdOf(app, id));
            await app.startApp(id);
            failOpOf('stop', sambaIdOf(app, id));

            await app.stopApp(id);

            expect(log).toHaveLength(2);
            expect(log[1]).toMatchObject({ variant: 'warning', message: expect.stringMatching(/File share.*did not stop.*may still run/) });
        });

        // A stop does not make the sidecar run, so its status stays failed. The next start that
        // fails again is no news.
        it('keeps the failed status at a stop, so the next start that fails again does not warn again', async () => {
            const { app, id } = await installBoth();
            await app.stopApp(id);
            const log = systemLog();
            failOpOf('start', sambaIdOf(app, id));
            await app.startApp(id);

            await app.stopApp(id);

            expect(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'samba')?.containerStatus).toBe('failed');

            await app.startApp(id);

            expect(log.map((line) => line.variant)).toEqual(['warning']);
        });

        // The sidecar started, but the app did not, so the sidecar is stopped again. It does not run.
        it('does not say that a sidecar runs again when the start of the app fails after it', async () => {
            const optionalSamba: IAppManifestSidecar = { ...SAMBA, startAfterApp: false };
            packaged({ volumes: VOLUMES, sidecars: [GOTENBERG, optionalSamba] });
            const { app, id } = await install();
            await app.stopApp(id);
            const log = systemLog();
            const originalStart = runtime.start.bind(runtime);
            failOpOf('start', sambaIdOf(app, id));
            await app.startApp(id);
            await app.stopApp(id);
            runtime.start = originalStart;
            failOpOf('start', String(app.getAppById(id).values.containerId));

            await expect(app.startApp(id)).rejects.toMatchObject({ status: 'runtimeError' });

            expect(log.map((line) => line.variant)).toEqual(['warning']);
            expect(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'samba')?.containerStatus).toBe('failed');
        });

        // Docker does not bring it back, because herp stopped it on purpose. The reconcile does.
        it('brings back in the reconcile an optional sidecar that did not start while the app runs', async () => {
            const { versions, restore } = trackerStub();
            const { app, id } = await installBoth();
            versions.set('shipping-svc', '1.0.0');
            writeCredentialsFile(getDataPath());
            const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
            await app.stopApp(id);
            systemLog();
            const sambaId = String(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'samba')?.containerId);
            const originalStart = runtime.start.bind(runtime);
            runtime.start = async (containerId: string) => {
                if (containerId === sambaId) {
                    throw new AppError('runtimeError', 'port 445 is already allocated');
                }
                return originalStart(containerId);
            };
            await app.startApp(id);
            runtime.start = originalStart;

            await app.reconcileApps();

            const samba = app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'samba');
            expect(samba?.containerStatus).toBe('running');
            expect(runtime.getContainer(String(samba?.containerId))?.state).toBe('running');
            expect(runtime.resolveName(NETWORK, 'samba')).toEqual(['shipping-svc-samba']);

            countUsers.mockRestore();
            restore();
        });

        it('stops again the sidecars it started when the app itself does not start', async () => {
            const { app, id } = await installBoth();
            await app.stopApp(id);
            const appId = String(app.getAppById(id).values.containerId);
            const originalStart = runtime.start.bind(runtime);
            runtime.start = async (containerId: string) => {
                if (containerId === appId) {
                    throw new AppError('runtimeError', 'port 8080 is already allocated');
                }
                return originalStart(containerId);
            };

            await expect(app.startApp(id)).rejects.toMatchObject({ status: 'runtimeError' });

            const values = app.getAppById(id).values;
            expect(values.sidecarContainers?.map((entry) => [entry.name, entry.containerStatus])).toEqual([['gotenberg', 'exited'], ['samba', 'exited']]);
            expect(runtime.resolveName(NETWORK, 'gotenberg')).toEqual([]);
        });

        it('stops again the sidecars it started when a later required sidecar does not start', async () => {
            const converter: IAppManifestSidecar = { name: 'converter', label: 'Converter', image: 'example/converter:1.0.0' };
            packaged({ sidecars: [GOTENBERG, converter] });
            const { app, id } = await install();
            await app.stopApp(id);
            const converterId = String(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'converter')?.containerId);
            const originalStart = runtime.start.bind(runtime);
            runtime.start = async (containerId: string) => {
                if (containerId === converterId) {
                    throw new AppError('runtimeError', 'Could not start converter');
                }
                return originalStart(containerId);
            };

            await expect(app.startApp(id)).rejects.toMatchObject({ status: 'runtimeError' });

            const values = app.getAppById(id).values;
            expect(values.containerStatus).toBe('exited');
            expect(values.sidecarContainers?.map((entry) => [entry.name, entry.containerStatus])).toEqual([['gotenberg', 'exited'], ['converter', 'exited']]);
        });

        // The app is stopped, but the sidecar may still hold its port. The log must not say the app runs.
        it('says that an optional sidecar that did not stop may still run', async () => {
            const { app, id } = await installBoth();
            const log = systemLog();
            const sambaId = String(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'samba')?.containerId);
            const originalStop = runtime.stop.bind(runtime);
            runtime.stop = async (containerId: string) => {
                if (containerId === sambaId) {
                    throw new AppError('runtimeError', 'timeout');
                }
                return originalStop(containerId);
            };

            await app.stopApp(id);

            expect(app.getAppById(id).values.containerStatus).toBe('exited');
            expect(log).toHaveLength(1);
            expect(log[0].message).toMatch(/File share.*did not stop: timeout\. It may still run/);
            expect(log[0].message).not.toMatch(/runs without it/);
        });

        it('does not start the app when a required sidecar does not start', async () => {
            const { app, id } = await installBoth();
            await app.stopApp(id);
            const gotenbergId = String(app.getAppById(id).values.sidecarContainers?.find((entry) => entry.name === 'gotenberg')?.containerId);
            const originalStart = runtime.start.bind(runtime);
            runtime.start = async (containerId: string) => {
                if (containerId === gotenbergId) {
                    throw new AppError('runtimeError', 'Could not start gotenberg');
                }
                return originalStart(containerId);
            };

            await expect(app.startApp(id)).rejects.toMatchObject({ status: 'runtimeError' });

            const values = app.getAppById(id).values;
            expect(values.containerStatus).toBe('exited');
            expect(runtime.getContainer(String(values.containerId))?.state).toBe('exited');
        });

        // The operator stopped the app. Its sidecars stay stopped, also when one of them is gone.
        it('does not bring back a missing sidecar in a reconcile while the app is stopped', async () => {
            const { versions, restore } = trackerStub();
            const { app, id } = await installBoth();
            versions.set('shipping-svc', '1.0.0');
            writeCredentialsFile(getDataPath());
            const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
            await app.stopApp(id);
            await runtime.remove('shipping-svc-gotenberg');
            const names = runNames();

            await app.reconcileApps();

            expect(names).toEqual([]);
            countUsers.mockRestore();
            restore();
        });
    });

    describe('uninstall', () => {
        it('removes the sidecars and the network, keeps the volumes and forgets the sidecars', async () => {
            packaged({ volumes: VOLUMES, sidecars: [GOTENBERG, { ...SAMBA, startAfterApp: false }] });
            const { app, id } = await install({ samba: true });

            await app.uninstallApp(id);

            expect(specOf('shipping-svc-gotenberg')).toBeUndefined();
            expect(specOf('shipping-svc-samba')).toBeUndefined();
            expect(runtime.networks.size).toBe(0);
            const values = app.getAppById(id).values;
            expect(values.sidecars).toBeUndefined();
            expect(values.volumes).toBeUndefined();
            expect(values.sidecarContainers).toBeUndefined();
            expect(values.sidecarsEnabled).toBeUndefined();
        });
    });
});

describe('sidecar helpers', () => {
    it('names the containers, the network and the volumes of an app', () => {
        expect(sidecarContainerName('pdf', 'gotenberg')).toBe('pdf-gotenberg');
        expect(sidecarContainerName('pdf', 'gotenberg', true)).toBe('pdf-gotenberg-next');
        expect(appNetworkName('pdf')).toBe('herp-app-pdf');
        expect(appVolumeName('pdf', 'share')).toBe('herp-app-pdf-share');
    });

    it('runs required sidecars always and optional ones by choice or default', () => {
        const optionalOn: IAppManifestSidecar = { ...GOTENBERG, name: 'on', required: false, enabledByDefault: true };
        const optionalOff: IAppManifestSidecar = { ...GOTENBERG, name: 'off', required: false };
        const block = { sidecars: [GOTENBERG, optionalOn, optionalOff] };

        expect(activeSidecars(block).map((entry) => entry.name)).toEqual(['gotenberg', 'on']);
        expect(activeSidecars(block, { on: false, off: true, gotenberg: false }).map((entry) => entry.name)).toEqual(['gotenberg', 'off']);
    });

    it('keeps only the stored choices for optional sidecars that are still in the block', () => {
        const block = { sidecars: [GOTENBERG, { ...GOTENBERG, name: 'extra', required: false }] };

        expect(pruneSidecarChoices(block, { extra: true, gotenberg: false, gone: true })).toEqual({ extra: true });
        expect(pruneSidecarChoices(block, { gone: true })).toBeUndefined();
        expect(pruneSidecarChoices(block, undefined)).toBeUndefined();
    });

    it('gives a sidecar its short name, but not to a candidate and not when the app has the same name', () => {
        expect(sidecarAliases('pdf', GOTENBERG)).toEqual(['gotenberg']);
        expect(sidecarAliases('pdf', GOTENBERG, true)).toEqual([]);
        // In its own network the app answers to its alias. The sidecar must not take it.
        expect(sidecarAliases('gotenberg', GOTENBERG)).toEqual([]);
    });

    // The app is in the shared network too. There a short name would answer next to the name of
    // another app or of the api, and docker picks one of them.
    it('refuses a sidecar whose short name another app or the api already uses', () => {
        expect(() => assertSidecarNamesFreeOf(new Set(['gotenberg']), 'pdf', [GOTENBERG])).toThrow(/"gotenberg"/);
        expect(() => assertSidecarNamesFreeOf(new Set(['office']), 'pdf', [GOTENBERG])).not.toThrow();
        // Named like its own app it would answer to the alias of the app in the app network. Refused.
        expect(() => assertSidecarNamesFreeOf(new Set(), 'gotenberg', [GOTENBERG])).toThrow(AppError);
        expect(() => assertSidecarNamesFreeOf(new Set(), 'gotenberg', [GOTENBERG])).toThrow(/sidecar "gotenberg" has the same name as the alias/);

        nconf.set('containerRuntime', { provider: 'docker', apiAddress: 'http://herpapi:5050' });
        try {
            expect(() => assertSidecarNamesFreeOf(new Set(), 'pdf', [{ ...GOTENBERG, name: 'herpapi' }])).toThrow(/"herpapi"/);
        } finally {
            nconf.set('containerRuntime', undefined);
        }
    });

    it('gives the app the host and port of each running sidecar', () => {
        expect(sidecarEnvironment('pdf', [GOTENBERG, { ...SAMBA, port: undefined }])).toEqual({
            HERP_SIDECAR_GOTENBERG_HOST: 'pdf-gotenberg',
            HERP_SIDECAR_GOTENBERG_PORT: '3000',
            HERP_SIDECAR_SAMBA_HOST: 'pdf-samba',
        });
        expect(sidecarEnvironment('pdf', [GOTENBERG], true).HERP_SIDECAR_GOTENBERG_HOST).toBe('pdf-gotenberg-next');
    });
});
