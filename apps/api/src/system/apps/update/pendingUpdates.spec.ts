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
    useFakeRuntime, writeCredentialsFile,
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
 * Is there a newer version? — asked of one app, of all of them, and of the list badge.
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
});
