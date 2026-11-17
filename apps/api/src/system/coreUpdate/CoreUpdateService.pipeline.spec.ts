import { jest } from '@jest/globals';
import nconf from 'nconf';
import type { ISystemLogMessage } from 'herp-types';
import TestSetup from '../../../test/TestSetup.js';
import CoreUpdateService from './CoreUpdateService.js';
import CoreUpdateJournal from './CoreUpdateJournal.js';
import CoreIdentityService from './CoreIdentityService.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import ContainerRuntimeService from '../apps/runtime/ContainerRuntimeService.js';
import FakeContainerRuntime from '../../../test/FakeContainerRuntime.js';
import { ContainerState } from '../apps/runtime/ContainerRuntime.js';
import AppError from '../apps/AppError.js';

/**
 * @file Spec of the core update from the review to the swap, over the fake container runtime: the
 * consent, the candidate and its report, the updater, the journal across the restart, and what the
 * boot cleans up. With `containerRuntime.namespace` the candidate and the updater carry the prefix
 * and the label of the instance, and containers of another instance are never removed.
 */

const CORE_IMAGE = 'herpapp/herp-app:latest';

const CORE_MANIFEST = (version: string): string => [
    'name: herp',
    'label: herp',
    'hid: App.6b0000000000000000000001',
    'bundle: Bundle.60225c7f7b6d3248e45a5f00',
    `version: ${version}`,
].join('\n');

const MIGRATION = (version: string, label: string): string => [
    'bundle: system',
    `version: ${version}`,
    `label: ${label}`,
    'operations:',
    '  - action: ensureEntity',
    '    params:',
    '      name: example',
].join('\n');

/** Poll a condition with real timers — the run is fire-and-forget on purpose. */
const until = async (condition: () => boolean | Promise<boolean>, timeoutMs = 5_000): Promise<void> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (await condition()) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error('condition not reached in time');
};

describe('CoreUpdateService pipeline', () => {
    const test = new TestSetup();
    let runtime: FakeContainerRuntime;
    let identity: CoreIdentityService;
    let ownContainerId: string;
    let logSpy: ReturnType<typeof jest.spyOn>;

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        CoreUpdateJournal.getInstance().init();
    });

    beforeEach(async () => {
        await test.beforeEach();
        logSpy = jest.spyOn(SystemLogMessageService.getInstance(), 'log').mockImplementation((options): ISystemLogMessage => ({
            id: 'test-log',
            message: options.message,
            category: options.category ?? 'administration',
            variant: options.variant,
            readableOnUi: true,
            source: options.source,
            timestamp: new Date().toISOString(),
        }));

        // The swap watch polls until this process is stopped — which never happens in a test, so
        // keep its window short instead of letting it idle for its production minute.
        nconf.set('containerRuntime', { core: { swapWatchMs: 50 } });
        runtime = new FakeContainerRuntime();
        ContainerRuntimeService.getInstance().setRuntime(runtime);
        const own = await runtime.run({ image: CORE_IMAGE, name: 'herp-app', network: 'herp' });
        ownContainerId = own.containerId;

        identity = new CoreIdentityService();
        jest.spyOn(CoreIdentityService, 'getInstance').mockReturnValue(identity);
        jest.spyOn(identity, 'getVersionInfo').mockReturnValue({ version: '1.0.0', managed: true, image: CORE_IMAGE });
        jest.spyOn(identity, 'detectContainer').mockResolvedValue({
            containerId: ownContainerId,
            state: ContainerState.Running,
            address: 'herp-app',
            image: CORE_IMAGE,
        });
    });

    afterEach(async () => {
        logSpy.mockRestore();
        jest.restoreAllMocks();
        ContainerRuntimeService.getInstance().setRuntime(undefined);
        nconf.set('containerRuntime', undefined);
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    /** Put a package for `version` into the (fake) local image. */
    const packaged = (version: string, options?: { migrationLabel?: string }) => {
        runtime.workingDirectories.set(CORE_IMAGE, '/usr/src/app');
        runtime.imageFiles.set(CORE_IMAGE, new Map([
            ['/usr/src/app/manifest.yml', [{ name: 'manifest.yml', content: CORE_MANIFEST(version) }]],
            ['/usr/src/app/releases', [
                { name: '1.0.0.md', content: '---\ntitle: First\n---\nWas already here.' },
                { name: `${version}.md`, content: `---\ntitle: The jump\n---\nWhat ${version} brings.` },
            ]],
            ['/usr/src/app/migrations', [
                { name: '0001__step.migration.yml', content: MIGRATION(version, options?.migrationLabel ?? 'step') },
            ]],
        ]));
    };

    const candidateToken = async (): Promise<string> => {
        const info = await runtime.inspect('herp-core-next');
        return String(runtime.getContainer(info.containerId)?.spec.env?.HERP_UPDATE_TOKEN ?? '');
    };

    it('review arms the consent and answers the jump (notes + migrations of the range)', async () => {
        packaged('1.1.0');
        const app = new CoreUpdateService();

        const review = await app.getReview();

        expect(review.version).toBe('1.1.0');
        expect(review.installedVersion).toBe('1.0.0');
        // Only the jump's note, not the whole history — and the shipped migration of the range.
        expect(review.releaseNotes.map((note) => note.version)).toEqual(['1.1.0']);
        expect(review.migrations.map((migration) => migration.version)).toEqual(['1.1.0']);

        const run = await CoreUpdateJournal.getInstance().getLast();
        expect(run).toMatchObject({ state: 'reviewed', fromVersion: '1.0.0', toVersion: '1.1.0' });
    });

    it('refuses to apply without a review, and when the package changed since the review', async () => {
        packaged('1.1.0');
        const app = new CoreUpdateService();

        await expect(app.performUpdate()).rejects.toMatchObject({ status: 'noPreinstallCheck' });

        await app.getReview();
        // Same version, different content — the checksum is what notices.
        packaged('1.1.0', { migrationLabel: 'edited-after-review' });
        await expect(app.performUpdate()).rejects.toMatchObject({ status: 'invalidChecksum' });
    });

    it('runs the whole road: candidate proves, updater swaps, the journal crosses the gap', async () => {
        packaged('1.1.0');
        const app = new CoreUpdateService();
        await app.getReview();

        const started = await app.performUpdate();
        expect(started).toEqual({ updating: true, version: '1.1.0' });
        expect(app.isUpdateRunning()).toBe(true);

        // The candidate: the new image, derived from the own container, no identity assumed.
        await until(() => runtime.calls.some((call) => call.op === 'runFrom' && call.arg.endsWith('->herp-core-next')));
        expect((await CoreUpdateJournal.getInstance().getLast())?.state).toBe('migrating');
        const token = await candidateToken();
        expect(token).not.toBe('');

        // A wrong token is nobody's report.
        expect(() => app.handleCandidateReport({ token: 'wrong', version: '1.1.0' })).toThrow(AppError);

        app.handleCandidateReport({ token, version: '1.1.0' });

        // The swap: the updater rides the new image with the socket, aimed at the own container.
        await until(() => runtime.calls.some((call) => call.op === 'runFrom' && call.arg.endsWith('->herp-updater')));
        await until(async () => (await CoreUpdateJournal.getInstance().getLast())?.state === 'swapping');

        const updaterInfo = await runtime.inspect('herp-updater');
        // The entry point as it lies in the image — a bare 'updater.js' is not there, and a
        // container that dies on MODULE_NOT_FOUND swaps nothing.
        expect(runtime.getContainer(updaterInfo.containerId)?.command).toEqual(['node', 'build/updater.js']);
        const updaterEnv = runtime.getContainer(updaterInfo.containerId)?.spec.env ?? {};
        expect(updaterEnv.HERP_UPDATER_TARGET).toBe(ownContainerId);
        expect(updaterEnv.HERP_UPDATER_IMAGE).toBe(CORE_IMAGE);
        expect(updaterEnv.HERP_UPDATER_HEALTH).toContain('http://herp-app:');

        // The candidate is gone; the run flag stays up — this process is about to be replaced.
        await expect(runtime.inspect('herp-core-next')).rejects.toThrow();
        expect(app.isUpdateRunning()).toBe(true);

        // The boot side of the gap: the NEW core (identity now 1.1.0) closes the journal.
        jest.spyOn(identity, 'version', 'get').mockReturnValue('1.1.0');
        const nextLife = new CoreUpdateService();
        await nextLife.init();
        expect((await CoreUpdateJournal.getInstance().getLast())?.state).toBe('done');
    });

    it('a candidate that never reports fails the update with the core untouched, retryable', async () => {
        nconf.set('containerRuntime', { provider: 'docker', core: { updateConfirmTimeoutMs: 250 } });
        packaged('1.1.0');
        const app = new CoreUpdateService();
        await app.getReview();
        await app.performUpdate();

        await until(async () => (await CoreUpdateJournal.getInstance().getLast())?.state === 'failed');

        const run = await CoreUpdateJournal.getInstance().getLast();
        expect(run?.error).toContain('never reported');
        expect(app.isUpdateRunning()).toBe(false);
        await expect(runtime.inspect('herp-core-next')).rejects.toThrow();
        // No updater was ever started.
        expect(runtime.calls.some((call) => call.arg.endsWith('->herp-updater'))).toBe(false);
    });

    it('an updater that exits without swapping fails the run instead of leaving it hanging', async () => {
        nconf.set('containerRuntime', { core: { swapWatchMs: 1_000 } });
        packaged('1.1.0');
        const app = new CoreUpdateService();
        await app.getReview();
        await app.performUpdate();
        await until(() => runtime.calls.some((call) => call.arg.endsWith('->herp-core-next')));
        app.handleCandidateReport({ token: await candidateToken(), version: '1.1.0' });
        await until(() => runtime.calls.some((call) => call.arg.endsWith('->herp-updater')));

        // It started and died — this process still runs, so the swap it was for did not happen.
        await runtime.stop('herp-updater');

        await until(async () => (await CoreUpdateJournal.getInstance().getLast())?.state === 'failed');
        const run = await CoreUpdateJournal.getInstance().getLast();
        expect(run?.error).toContain('stopped without replacing the core');
        expect(app.isUpdateRunning()).toBe(false);
        // Kept, not swept: its logs are the only place the reason is written.
        expect((await runtime.inspect('herp-updater')).state).toBe(ContainerState.Exited);
    });

    it('the boot side calls an interrupted swap what it is: failed, the old version answered', async () => {
        packaged('1.1.0');
        const app = new CoreUpdateService();
        await app.getReview();
        await app.performUpdate();
        await until(() => runtime.calls.some((call) => call.arg.endsWith('->herp-core-next')));
        app.handleCandidateReport({ token: await candidateToken(), version: '1.1.0' });
        await until(async () => (await CoreUpdateJournal.getInstance().getLast())?.state === 'swapping');

        // The next boot still reports 1.0.0 — the updater restored the old version.
        const nextLife = new CoreUpdateService();
        await nextLife.init();

        const run = await CoreUpdateJournal.getInstance().getLast();
        expect(run?.state).toBe('failed');
        expect(run?.error).toContain('did not complete its swap');
    });

    // What a core that died in an update leaves behind goes at the next boot: the candidate in any
    // state, the updater only when it no longer runs.
    it('the boot removes the candidate and the stopped updater a died update left behind', async () => {
        const candidate = await runtime.run({ image: CORE_IMAGE, name: 'herp-core-next' });
        const updater = await runtime.run({ image: CORE_IMAGE, name: 'herp-updater' });
        await runtime.stop(updater.containerId);

        await new CoreUpdateService().init();

        expect(runtime.getContainer(candidate.containerId)).toBeUndefined();
        expect(runtime.getContainer(updater.containerId)).toBeUndefined();
    });

    describe('with a container namespace', () => {
        const OWN = { 'herp.instance': 'acme' };

        beforeEach(() => {
            nconf.set('containerRuntime', { namespace: 'acme', core: { swapWatchMs: 50 } });
        });

        it('runs the candidate and the updater under the prefix, with the label of the instance', async () => {
            packaged('1.1.0');
            const app = new CoreUpdateService();
            await app.getReview();
            await app.performUpdate();

            await until(() => runtime.calls.some((call) => call.op === 'runFrom' && call.arg.endsWith('->acme-herp-core-next')));
            const candidate = await runtime.inspect('acme-herp-core-next');
            expect(candidate.labels).toEqual(OWN);
            const token = String(runtime.getContainer(candidate.containerId)?.spec.env?.HERP_UPDATE_TOKEN ?? '');
            app.handleCandidateReport({ token, version: '1.1.0' });

            await until(() => runtime.calls.some((call) => call.op === 'runFrom' && call.arg.endsWith('->acme-herp-updater')));
            expect((await runtime.inspect('acme-herp-updater')).labels).toEqual(OWN);
            // Its own candidate is gone after the report, and nothing ran under the plain names.
            await expect(runtime.inspect('acme-herp-core-next')).rejects.toThrow();
            expect(runtime.calls.some((call) => call.arg.endsWith('->herp-core-next') || call.arg.endsWith('->herp-updater'))).toBe(false);
        });

        it('the boot removes its own leftovers', async () => {
            const candidate = await runtime.run({ image: CORE_IMAGE, name: 'acme-herp-core-next', labels: OWN });
            const updater = await runtime.run({ image: CORE_IMAGE, name: 'acme-herp-updater', labels: OWN });
            await runtime.stop(updater.containerId);

            await new CoreUpdateService().init();

            expect(runtime.getContainer(candidate.containerId)).toBeUndefined();
            expect(runtime.getContainer(updater.containerId)).toBeUndefined();
        });

        // Another herp instance on the same docker daemon may be in the middle of its own update.
        it('the boot leaves the update containers of another instance alone', async () => {
            const plainCandidate = await runtime.run({ image: CORE_IMAGE, name: 'herp-core-next' });
            const plainUpdater = await runtime.run({ image: CORE_IMAGE, name: 'herp-updater' });
            await runtime.stop(plainUpdater.containerId);
            const otherCandidate = await runtime.run({ image: CORE_IMAGE, name: 'acme-herp-core-next', labels: { 'herp.instance': 'other' } });
            const unlabelledUpdater = await runtime.run({ image: CORE_IMAGE, name: 'acme-herp-updater' });
            await runtime.stop(unlabelledUpdater.containerId);

            await new CoreUpdateService().init();

            for (const container of [plainCandidate, plainUpdater, otherCandidate, unlabelledUpdater]) {
                expect(runtime.getContainer(container.containerId)).toBeDefined();
            }
        });

        it('a candidate of another instance under its name is not removed, and the update fails with the name conflict', async () => {
            const other = await runtime.run({ image: CORE_IMAGE, name: 'acme-herp-core-next', labels: { 'herp.instance': 'other' } });
            packaged('1.1.0');
            const app = new CoreUpdateService();
            await app.getReview();
            await app.performUpdate();

            await until(async () => (await CoreUpdateJournal.getInstance().getLast())?.state === 'failed');

            expect((await CoreUpdateJournal.getInstance().getLast())?.error).toContain('already in use');
            expect(runtime.getContainer(other.containerId)).toBeDefined();
        });
    });
});
