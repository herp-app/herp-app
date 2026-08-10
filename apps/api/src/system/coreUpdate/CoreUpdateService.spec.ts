import { jest } from '@jest/globals';
import nconf from 'nconf';
import CoreUpdateService from './CoreUpdateService.js';
import CoreIdentityService from './CoreIdentityService.js';
import CoreUpdateJournal from './CoreUpdateJournal.js';
import ContainerRuntimeService from '../microservices/runtime/ContainerRuntimeService.js';
import FakeContainerRuntime from '../microservices/runtime/FakeContainerRuntime.js';
import { ContainerState } from '../microservices/runtime/ContainerRuntime.js';
import MicroserviceService from '../microservices/MicroserviceService.js';
import ServiceError from '../microservices/ServiceError.js';

// Fresh instances per call — update state is per-test here.
// @ts-ignore
CoreUpdateService.getInstance = jest.fn().mockImplementation(() => {
    return new CoreUpdateService();
});

const CORE_IMAGE = 'herpapp/herp-app:latest';

const CORE_MANIFEST = (version: string): string => [
    'name: herp',
    'label: herp',
    'hid: Microservice.6b0000000000000000000001',
    'bundle: Bundle.60225c7f7b6d3248e45a5f00',
    `version: ${version}`,
].join('\n');

describe('CoreUpdateService', () => {
    let runtime: FakeContainerRuntime;
    let identity: CoreIdentityService;

    /** An identity that says: version X runs, in a container created from CORE_IMAGE. */
    const identifyAs = (version?: string, options?: { managed?: boolean }) => {
        const managed = options?.managed ?? true;
        jest.spyOn(identity, 'getVersionInfo').mockReturnValue({
            version,
            managed,
            ...(managed ? { image: CORE_IMAGE } : {}),
        });
        jest.spyOn(identity, 'detectContainer').mockResolvedValue(managed
            ? { containerId: 'core-container', state: ContainerState.Running, image: CORE_IMAGE }
            : undefined);
    };

    /** What the image on this host carries as its manifest version. */
    const packagedVersion = (version: string) => {
        runtime.workingDirectories.set(CORE_IMAGE, '/usr/src/app');
        runtime.imageFiles.set(CORE_IMAGE, new Map([
            ['/usr/src/app/manifest.yml', [{ name: 'manifest.yml', content: CORE_MANIFEST(version) }]],
        ]));
    };

    beforeEach(() => {
        runtime = new FakeContainerRuntime();
        ContainerRuntimeService.getInstance().setRuntime(runtime);
        identity = new CoreIdentityService();
        jest.spyOn(CoreIdentityService, 'getInstance').mockReturnValue(identity);
        // This suite runs without Mongo: keep the journal uninitialized so its calls reject fast
        // (getStatus/init tolerate that) instead of mongoose buffering forever.
        jest.spyOn(CoreUpdateJournal.getInstance(), 'init').mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
        ContainerRuntimeService.getInstance().setRuntime(undefined);
        nconf.set('containerRuntime', undefined);
    });

    it('reports a strictly newer packaged version as pending', async () => {
        identifyAs('1.0.0');
        packagedVersion('1.1.0');

        const status = await CoreUpdateService.getInstance().getStatus();

        expect(status).toEqual({ version: '1.0.0', managed: true, image: CORE_IMAGE, pending: { version: '1.1.0' } });
    });

    it('offers neither the same version nor a lower one', async () => {
        identifyAs('1.1.0');

        packagedVersion('1.1.0');
        expect((await CoreUpdateService.getInstance().getStatus()).pending).toBeUndefined();

        packagedVersion('1.0.2');
        expect((await CoreUpdateService.getInstance().getStatus()).pending).toBeUndefined();
    });

    it('answers plain identity when the core is not managed or the image is unreadable', async () => {
        identifyAs('1.0.0', { managed: false });
        expect(await CoreUpdateService.getInstance().getStatus()).toEqual({ version: '1.0.0', managed: false });

        identifyAs('1.0.0');
        // No manifest in the (fake) image → nothing readable → no pending, no error.
        expect((await CoreUpdateService.getInstance().getStatus()).pending).toBeUndefined();
    });

    it('caches the pending answer and drops the cache on an explicit check', async () => {
        identifyAs('1.0.0');
        packagedVersion('1.1.0');
        const service = CoreUpdateService.getInstance();

        await service.getStatus();
        await service.getStatus();
        const readsBeforeCheck = runtime.calls.filter((call) => call.op === 'readFiles').length;
        expect(readsBeforeCheck).toBe(1);

        // The tag moved on: only a check (pull) may bring the new answer inside the cache window.
        packagedVersion('1.2.0');
        expect((await service.getStatus()).pending).toEqual({ version: '1.1.0' });

        const pending = await service.checkForUpdate();
        expect(runtime.pulled).toEqual([CORE_IMAGE]);
        expect(pending).toEqual({ version: '1.2.0' });
    });

    it('refuses to check when the core does not manage its own container', async () => {
        identifyAs('1.0.0', { managed: false });

        await expect(CoreUpdateService.getInstance().checkForUpdate()).rejects.toThrow(ServiceError);
        expect(runtime.pulled).toHaveLength(0);
    });

    it('restarts its own container — after answering, so the caller gets its 200', async () => {
        jest.useFakeTimers();
        try {
            identifyAs('1.0.0');
            const own = await runtime.run({ image: CORE_IMAGE, name: 'herp-app' });
            jest.spyOn(identity, 'detectContainer').mockResolvedValue({
                containerId: own.containerId,
                state: ContainerState.Running,
                image: CORE_IMAGE,
            });

            const result = await CoreUpdateService.getInstance().restartCore();
            expect(result).toEqual({ restarting: true });
            // Not yet — the answer leaves first.
            expect(runtime.calls.some((call) => call.op === 'restart')).toBe(false);

            await jest.advanceTimersByTimeAsync(500);
            expect(runtime.calls).toContainEqual({ op: 'restart', arg: own.containerId });
        } finally {
            jest.useRealTimers();
        }
    });

    it('refuses to restart unmanaged, and while a service run is in flight', async () => {
        identifyAs('1.0.0', { managed: false });
        await expect(CoreUpdateService.getInstance().restartCore()).rejects.toThrow(ServiceError);

        identifyAs('1.0.0');
        jest.spyOn(MicroserviceService.getInstance(), 'hasActiveRuns').mockReturnValue(true);
        await expect(CoreUpdateService.getInstance().restartCore()).rejects.toThrow(ServiceError);
        expect(runtime.calls.some((call) => call.op === 'restart')).toBe(false);
    });

    it('arms the sweep only for a managed core, and the sweep pulls', async () => {
        jest.useFakeTimers();
        try {
            nconf.set('containerRuntime', { provider: 'docker', updateCheckIntervalMs: 1000 });

            // Not managed → no timer, however long we wait.
            identifyAs('1.0.0', { managed: false });
            await CoreUpdateService.getInstance().init();
            await jest.advanceTimersByTimeAsync(5000);
            expect(runtime.pulled).toHaveLength(0);

            identifyAs('1.0.0');
            packagedVersion('1.1.0');
            await CoreUpdateService.getInstance().init();
            await jest.advanceTimersByTimeAsync(1000);
            expect(runtime.pulled).toEqual([CORE_IMAGE]);
        } finally {
            jest.useRealTimers();
        }
    });
});
