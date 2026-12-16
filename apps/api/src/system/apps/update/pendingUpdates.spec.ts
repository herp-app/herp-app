import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import nconf from 'nconf';
import Axios from 'axios';
import * as yaml from 'js-yaml';
import type { IAppFile } from 'herp-types/app';
import {
    APP_HID, IMAGE, WORKDIR, addApp, deployedRecord, installedApp, isolateAppService, packageImage,
    registerOnCandidate, registration, setupApps, stubInstallUsers, trackerStub, useAppDataPath,
    useFakeRuntime, watchAppStates, writeCredentialsFile,
} from '../../../../test/appsHarness.js';
import type { IApp } from '../model/App.js';
import type { RemoteDigest } from '../runtime/ContainerRuntime.js';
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
 * @file Spec of the question "is there a newer version?", asked of one app, of all of them, and of
 * the list badge. The hourly sweep tells the browser with `app:state` about each app whose pulled
 * image changed the pending update, and stays quiet for a pull that brought nothing new.
 *
 * Reading a version commits to nothing, which is what separates these from the review and from the
 * update itself: nothing here arms a consent, and nothing starts.
 */
describe('pending updates', () => {

    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    const getDataPath = useAppDataPath({ updateConfirmTimeoutMs: 3000 });

    let runtime: FakeContainerRuntime;
    let dataPath: string;
    beforeEach(() => {
        runtime = getRuntime();
        dataPath = getDataPath();
    });

    const packaged = (manifest: Record<string, unknown> = {}, folders: Record<string, Array<IAppFile>> = {}, image = IMAGE) =>
        packageImage(runtime, manifest, folders, image);
    const installed = () => installedApp(runtime);
    const appStates = watchAppStates();

    it('says nothing is pending while the image is the installed version', async () => {
        const { app, id } = await installed();

        expect(await app.getPendingUpdate(id)).toBeUndefined();
    });

    // Migrations only run forwards. A lower version offered as an "update" would rewrite
    // the configuration to an older shape while every migration in between stays applied.
    it('does not offer a downgrade as an update', async () => {
        const { app, id } = await installed();
        packaged({ version: '0.9.0' });

        expect(await app.getPendingUpdate(id)).toBeUndefined();
    });

    // The list's badge feed: one aggregate answer, cached until something changes — and
    // the discovery sweep is what changes it: pull, then a fresh look at every image.
    it('aggregates pending updates and refreshes them through the discovery sweep', async () => {
        const { app, id } = await installed();
        packaged({ version: '1.4.0' });

        expect((await app.getPendingUpdates()).updates).toEqual([{ appHid: id, version: '1.4.0' }]);

        // A newer image lands on the host — the cached answer stays put …
        packaged({ version: '1.5.0' });
        expect((await app.getPendingUpdates()).updates).toEqual([{ appHid: id, version: '1.4.0' }]);

        // … until the sweep runs: it pulls every managed image and refreshes.
        runtime.pulled.length = 0;
        await app.checkAllForUpdates();
        expect(runtime.pulled).toEqual([IMAGE]);
        expect((await app.getPendingUpdates()).updates).toEqual([{ appHid: id, version: '1.5.0' }]);
    });

    // What makes an update visible is the package, read without running it — so the newer
    // version is known before a line of the new code has executed.
    it('reports the version the image brings', async () => {
        const { app, id } = await installed();
        packaged({ version: '1.4.0' });

        expect(await app.getPendingUpdate(id)).toEqual({ version: '1.4.0' });
    });

    it('pulls again when asked to check, and starts nothing', async () => {
        const { app, id } = await installed();
        runtime.pulled.length = 0;
        packaged({ version: '1.4.0' });

        expect(await app.checkForUpdate(id)).toEqual({ version: '1.4.0' });
        expect(runtime.pulled).toEqual([IMAGE]);
        expect(runtime.calls.map((call) => call.op)).not.toContain('run');
    });

    // Pointing an app at another tag is a decision about what it should be, so it is
    // recorded — the container keeps running what it runs until the update is performed.
    it('moves the app to another image when one is given', async () => {
        const { app, id } = await installed();
        packaged({ version: '2.0.0' }, {}, 'ghcr.io/acme/shipping:next');

        expect(await app.checkForUpdate(id, 'ghcr.io/acme/shipping:next')).toEqual({ version: '2.0.0' });
        expect(app.getAppById(id).values.image).toBe('ghcr.io/acme/shipping:next');
    });

    // A new reference is recorded only once it has proven to be THIS app — a typo'd tag
    // used to re-point the record at a stranger, with the update flow chasing it from then on.
    it('refuses to move the app to an image that is a different app', async () => {
        const { app, id } = await installed();
        packaged({ version: '2.0.0', hid: 'App.5e464570b8bb5fe826749999' }, {}, 'ghcr.io/acme/other:latest');

        await expect(app.checkForUpdate(id, 'ghcr.io/acme/other:latest'))
            .rejects.toThrow(/different app/);
        expect(app.getAppById(id).values.image).toBe(IMAGE);
    });

    // On an installed app the recorded checksum IS the consent — drift repair verifies
    // against it, and reading the install info must not quietly replace it.
    it('does not re-arm the installation checksum of an installed app', async () => {
        const { app, id } = await installed();
        app.getAppById(id).values.installationChecksum = 'recorded-consent';

        await app.getInstallInfo(id);

        expect(app.getAppById(id).values.installationChecksum).toBe('recorded-consent');
    });

    it('refuses to check an app the core does not run', async () => {
        const app = AppService.getInstance();
        const external = await app.registerApp(registration('127.0.0.1:6100'));

        await expect(app.checkForUpdate(external._hid.toString())).rejects.toBeInstanceOf(AppError);
    });

    // One manifest HEAD per app, which Docker Hub does not count — a pull only for a tag that
    // moved, and the old pull whenever the registry cannot be asked.
    describe('the discovery sweep asks the registry before it pulls', () => {
        const DIGEST_A = `sha256:${'a'.repeat(64)}`;
        const DIGEST_B = `sha256:${'b'.repeat(64)}`;
        const BILLING_IMAGE = 'registry.example.com/acme/billing:latest';
        const BILLING_HID = 'App.6accccb33d7ac8fb45eb0a91';
        const UNREACHABLE: RemoteDigest = { kind: 'unknown', reason: 'getaddrinfo ENOTFOUND ghcr.io' };

        const watchSystemLog = () => jest.spyOn(SystemLogMessageService.getInstance(), 'log').mockImplementation(() => ({} as never));
        let systemLog: ReturnType<typeof watchSystemLog>;
        beforeEach(() => {
            systemLog = watchSystemLog();
        });
        afterEach(() => {
            systemLog.mockRestore();
        });

        /** What the sweep itself wrote — the reconcile it rides on logs its own skips there too. */
        const sweepLines = () => systemLog.mock.calls
            .map(([entry]) => entry)
            .filter((entry) => entry.details === 'app update check');

        /** A second app beside shipping, in the same service. */
        const billing = (app: AppService, image = BILLING_IMAGE) =>
            installedApp(runtime, { service: app, image, name: 'billing-svc', manifest: { hid: BILLING_HID, label: 'Billing' } });

        it('does not pull a tag that still points at what this host holds', async () => {
            // The add's pull leaves A on this host.
            runtime.registry.set(IMAGE, { kind: 'found', digest: DIGEST_A });
            const { app } = await installed();
            runtime.pulled.length = 0;

            await app.checkAllForUpdates();

            expect(runtime.digestChecks).toEqual([IMAGE]);
            expect(runtime.pulled).toEqual([]);
            expect(sweepLines()).toEqual([]);
        });

        it('pulls a tag that moved once, and shows the version it brings', async () => {
            runtime.registry.set(IMAGE, { kind: 'found', digest: DIGEST_A });
            const { app, id } = await installed();
            runtime.pulled.length = 0;

            runtime.registry.set(IMAGE, { kind: 'found', digest: DIGEST_B });
            packaged({ version: '1.4.0' });
            await app.checkAllForUpdates();
            // Quiet: the first pull brought B.
            await app.checkAllForUpdates();

            expect(runtime.pulled).toEqual([IMAGE]);
            expect((await app.getPendingUpdates()).updates).toEqual([{ appHid: id, version: '1.4.0' }]);
        });

        it('announces an app whose pulled image changed the pending update, and nothing for an unchanged tag', async () => {
            runtime.registry.set(IMAGE, { kind: 'found', digest: DIGEST_A });
            const { app, id } = await installed();
            runtime.pulled.length = 0;
            const before = appStates().length;

            await app.checkAllForUpdates();
            expect(appStates().slice(before)).toEqual([]);

            runtime.registry.set(IMAGE, { kind: 'found', digest: DIGEST_B });
            packaged({ version: '1.4.0' });
            await app.checkAllForUpdates();

            expect(appStates().slice(before)).toEqual([id]);
        });

        // A registry that cannot be asked means a pull every hour. Most of these pulls bring
        // nothing new, and an open browser should not reload the app every hour for them.
        it('announces nothing for a pull that leaves the pending update as it was', async () => {
            runtime.registry.set(IMAGE, UNREACHABLE);
            const { app } = await installed();
            runtime.pulled.length = 0;
            const before = appStates().length;

            await app.checkAllForUpdates();
            await app.checkAllForUpdates();

            expect(runtime.pulled).toEqual([IMAGE, IMAGE]);
            expect(appStates().slice(before)).toEqual([]);
        });

        // The daemon may reach what the api cannot — not knowing is never worse than before.
        it('pulls when the registry cannot be asked, says so once, and carries on', async () => {
            const { app } = await installed();
            runtime.registry.set(BILLING_IMAGE, { kind: 'found', digest: DIGEST_A });
            await billing(app);
            runtime.registry.set(BILLING_IMAGE, { kind: 'found', digest: DIGEST_B });
            runtime.registry.set(IMAGE, UNREACHABLE);

            const attempts: Array<string> = [];
            const originalPull = runtime.pull.bind(runtime);
            runtime.pull = async (image: string) => {
                attempts.push(image);
                if (image === IMAGE) {
                    throw new AppError('runtimeError', 'the daemon could not reach ghcr.io either');
                }
                await originalPull(image);
            };
            runtime.pulled.length = 0;

            await expect(app.checkAllForUpdates()).resolves.toBeUndefined();
            await expect(app.checkAllForUpdates()).resolves.toBeUndefined();

            expect(attempts).toEqual([IMAGE, BILLING_IMAGE, IMAGE]);
            expect(runtime.pulled).toEqual([BILLING_IMAGE]);
            expect(sweepLines()).toHaveLength(1);
            expect(sweepLines()[0]).toMatchObject({ variant: 'warning', readableOnUi: false });
            expect(sweepLines()[0].message).toContain('ghcr.io');
        });

        it('notes an unreachable registry once, however many images it holds', async () => {
            const { app } = await installed();
            await billing(app, 'ghcr.io/acme/billing:latest');
            runtime.registry.set(IMAGE, UNREACHABLE);
            runtime.registry.set('ghcr.io/acme/billing:latest', UNREACHABLE);

            await app.checkAllForUpdates();

            expect(sweepLines()).toHaveLength(1);
        });

        it.each<[string, RemoteDigest]>([
            ['is rate-limiting', { kind: 'rateLimited' }],
            ['grants no further pulls for a moved tag', { kind: 'found', digest: DIGEST_B, remaining: 0 }],
            ['no longer has the tag', { kind: 'notFound' }],
            ['refuses to answer', { kind: 'denied', status: 401 }],
        ])('does not pull while the registry %s, and says so once', async (_label, answer) => {
            runtime.registry.set(IMAGE, { kind: 'found', digest: DIGEST_A });
            const { app } = await installed();
            runtime.registry.set(IMAGE, answer);
            runtime.pulled.length = 0;

            await app.checkAllForUpdates();
            await app.checkAllForUpdates();

            expect(runtime.pulled).toEqual([]);
            expect(sweepLines()).toHaveLength(1);
        });

        // A quiet answer ends the condition — so when it comes back, it is worth a line again.
        it('reports a condition again once the registry answered in between', async () => {
            runtime.registry.set(IMAGE, { kind: 'found', digest: DIGEST_A });
            const { app } = await installed();

            runtime.registry.set(IMAGE, UNREACHABLE);
            await app.checkAllForUpdates();
            runtime.registry.set(IMAGE, { kind: 'found', digest: DIGEST_A });
            await app.checkAllForUpdates();
            runtime.registry.set(IMAGE, UNREACHABLE);
            await app.checkAllForUpdates();

            expect(sweepLines()).toHaveLength(2);
        });

        // A 404 is an answer too: the registry was reachable, so its next outage is news again.
        it('reports an unreachable registry again after it answered that the image is gone', async () => {
            runtime.registry.set(IMAGE, { kind: 'found', digest: DIGEST_A });
            const { app } = await installed();

            runtime.registry.set(IMAGE, UNREACHABLE);
            await app.checkAllForUpdates();
            runtime.registry.set(IMAGE, { kind: 'notFound' });
            await app.checkAllForUpdates();
            runtime.registry.set(IMAGE, UNREACHABLE);
            await app.checkAllForUpdates();

            expect(sweepLines()).toHaveLength(3);
        });

        // One image answering does not end what its neighbour on the same registry still runs into.
        it('keeps quiet about a lasting condition while another image of that registry answers', async () => {
            const neighbour = 'ghcr.io/acme/billing:latest';
            const { app } = await installed();
            runtime.registry.set(neighbour, { kind: 'found', digest: DIGEST_A });
            await billing(app, neighbour);
            runtime.registry.set(IMAGE, UNREACHABLE);

            await app.checkAllForUpdates();
            await app.checkAllForUpdates();

            expect(runtime.digestChecks.filter((image) => image === neighbour)).toHaveLength(2);
            expect(sweepLines()).toHaveLength(1);
        });

        // A digest never moves: there is nothing to ask, and nothing to pull while it is here.
        it('never asks about a digest-pinned image', async () => {
            const pinned = `ghcr.io/acme/shipping@${DIGEST_A}`;
            runtime.repoDigests.set(pinned, [pinned]);
            const { app } = await installedApp(runtime, { image: pinned });
            runtime.pulled.length = 0;

            await app.checkAllForUpdates();

            expect(runtime.digestChecks).toEqual([]);
            expect(runtime.pulled).toEqual([]);
        });
    });
});
