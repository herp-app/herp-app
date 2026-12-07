import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import nconf from 'nconf';
import Axios from 'axios';
import * as yaml from 'js-yaml';
import type { IAppFile } from 'herp-types/app';
import {
    APP_HID, IMAGE, WORKDIR, addApp, deployedRecord as makeDeployedRecord, installedApp,
    isolateAppService, packageImage, registerOnCandidate as candidateReports, registration, setupApps,
    stubInstallUsers, trackerStub, useAppDataPath, useFakeRuntime, watchAppStates, writeCredentialsFile as writeCredentials,
} from '../../../../test/appsHarness.js';
import type { IApp } from '../model/App.js';
import FakeContainerRuntime from '../../../../test/FakeContainerRuntime.js';
import AppService from '../AppService.js';
import type App from '../model/App.js';
import AppSchema from '../model/AppSchema.js';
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
import type User from '../../user/User.js';

import { reconcileApp } from './reconcile.js';

/**
 * @file Spec of converging what a deployed yml claims with what this environment actually has.
 *
 * The records travel; the credentials, the container and the applied migrations do not. These hold
 * what the reconcile is allowed to do about that — always under the consent that travelled with the
 * record, never beyond it. Each convergence that changed an app tells the browser with `app:state`;
 * an app that is already in sync sends nothing. An app another run holds is skipped with a line of
 * information. Before the reconcile the boot brings back an icon whose recorded asset is not on
 * this instance.
 */
describe('boot reconcile', () => {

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

    stubInstallUsers(test);
    const appStates = watchAppStates();

    /** The nested helpers the tests below were written against, bound to this block's runtime. */
    const deployedRecord = () => makeDeployedRecord(runtime);
    const registerOnCandidate = (app: AppService, version: string) => candidateReports(runtime, app, version);
    const writeCredentialsFile = () => writeCredentials(dataPath);

    // A record that came by git can name an icon asset of another instance. The boot brings the
    // icon of this instance back before it reconciles (see `package/ensureAppIcon.ts`).
    it('gives an app its icon back at boot when the recorded asset is not on this instance', async () => {
        const { restore } = trackerStub();
        const { app, id } = await installed();
        const avatarHid = 'Content__system__assets.5e46457051e6aab371ec0301';
        const userHid = 'Content__system__users.5e46457051e6aab371ec0302';
        app.getAppById(id).values.icon = 'Content__system__assets.5e46457051e6aab371ec0303';
        const readUser = test.spy(UserService.getInstance(), 'getUserByEmail').mockImplementation(
            async () => ({ _hid: new HerpId(userHid), values: { userType: ['app'], avatar: avatarHid } } as unknown as User),
        );
        const readAsset = test.spy(ContentService.getInstance(), 'getByHerpId').mockImplementation(async (hid) => {
            if (hid.toString() !== avatarHid) {
                throw new Error('not found');
            }
            return { values: { createdBy: userHid } } as unknown as Awaited<ReturnType<ContentService['getByHerpId']>>;
        });

        app.reconcileInBackground();
        await app.awaitReconcile();

        expect(String(app.getAppById(id).values.icon)).toBe(avatarHid);

        readUser.mockRestore();
        readAsset.mockRestore();
        restore();
    });

    it('installs into a fresh environment under the consent the record carries', async () => {
        const { versions, restore } = trackerStub();
        const { app, id } = await deployedRecord();
        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 0);
        const createUser = test.spy(UserService.getInstance(), 'createUser').mockImplementation(async () => null as never);

        await app.reconcileApps();

        expect(createUser).toHaveBeenCalledTimes(1);
        const values = app.getAppById(id).values;
        expect(values.installed).toBe(true);
        expect(runtime.getContainer(String(values.containerId))?.spec.name).toBe('shipping-svc');
        expect(Fs.existsSync(Path.join(dataPath, 'shipping-svc', 'configuration', 'config.json'))).toBe(true);
        expect(versions.get('shipping-svc')).toBe('1.0.0');

        countUsers.mockRestore();
        createUser.mockRestore();
        restore();
    });

    it('updates a behind environment to what the record prescribes, under the travelled consent', async () => {
        const { versions, restore } = trackerStub();
        const { app, id } = await installed();
        packaged({ version: '1.4.0' }, {
            // The migrations' target entity travels in the same delivery — the
            // validation gate accepts targets that exist or arrive with the package.
            config: [
                {
                    name: 'shipping.bundle.yml',
                    content: yaml.dump({ type: 'bundle', _hid: 'Bundle.60225c7f7b6d3248e45a5f00', name: 'shipping', label: 'Shipping' }),
                },
                {
                    name: 'parcel.entity.yml',
                    content: yaml.dump({
                        type: 'entity', _hid: 'Entity.5e46457051e6aab371ec7777',
                        bundle: 'Bundle.60225c7f7b6d3248e45a5f00', name: 'parcel', label: 'Parcel', fields: {},
                    }),
                },
            ],
            migrations: [
                {
                    name: '0001__old.migration.yml',
                    content: 'bundle: shipping\nversion: 1.0.0\nlabel: Already part of this environment\noperations:\n  - action: ensureField\n    params: { entity: parcel, name: weight, bundle: shipping }\n',
                },
                {
                    name: '0002__new.migration.yml',
                    content: 'bundle: shipping\nversion: 1.4.0\nlabel: The step this environment is missing\noperations:\n  - action: ensureField\n    params: { entity: parcel, name: grossWeight, bundle: shipping }\n',
                },
            ],
        });
        // The test environment reviewed and completed the update; its yml travelled.
        await app.getUpdateInfo(id);
        const values = app.getAppById(id).values;
        const consent = String(values.updateChecksum);
        values.installationChecksum = consent;
        values.updateChecksum = undefined;
        values.installedVersion = '1.4.0';
        values.version = '1.4.0';
        // This environment: complete at 1.0.0, user and credentials in place.
        versions.set('shipping-svc', '1.0.0');
        writeCredentialsFile();
        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
        const dao = test.spy(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async () => []);

        registerOnCandidate(app, '1.4.0');
        await reconcileApp(app, id);

        const after = app.getAppById(id).values;
        expect(after.installedVersion).toBe('1.4.0');
        // The consent it verified against survives — a reconcile must never blank it.
        expect(after.installationChecksum).toBe(consent);
        expect(runtime.getContainer(String(after.containerId))?.spec.name).toBe('shipping-svc');
        expect(versions.get('shipping-svc')).toBe('1.4.0');
        // Exactly the missing stretch ran: (1.0.0, 1.4.0] — not the 1.0.0 history.
        const applied = test.mocks.MigrationService.createAndApplyMigration.mock.calls
            .map((call) => String(call[2]));
        expect(applied).toEqual(['The step this environment is missing']);

        dao.mockRestore();
        countUsers.mockRestore();
        restore();
    });

    // The gate must not trust the version field alone: a deployed record already
    // carries the target as its version, and only a report that ARRIVED after the
    // candidate started proves the new image actually runs.
    it('fails the reconcile-update when the candidate never reports, old state kept', async () => {
        const { versions, restore } = trackerStub();
        const { app, id } = await installed();
        packaged({ version: '1.4.0' });
        await app.getUpdateInfo(id);
        const values = app.getAppById(id).values;
        values.installationChecksum = String(values.updateChecksum);
        values.updateChecksum = undefined;
        values.installedVersion = '1.4.0';
        values.version = '1.4.0';
        versions.set('shipping-svc', '1.0.0');
        writeCredentialsFile();
        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
        nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, updateConfirmTimeoutMs: 400 });

        // No candidate registration — the broken-image case. The loop swallows the
        // failure; the marker must NOT advance, so the next sweep tries again.
        await app.reconcileApps();

        expect(versions.get('shipping-svc')).toBe('1.0.0');
        expect(String(app.getAppById(id).values.containerId ?? '')).toBe('');

        countUsers.mockRestore();
        restore();
    });

    // `version` is registration-owned — a surviving old container re-registers its
    // own over the deployed value. The consent compare targets what was consented.
    it('installs against the consented target even when an old container re-registered its version', async () => {
        const { versions, restore } = trackerStub();
        const { app, id } = await deployedRecord();
        const record = app.getAppById(id);
        const list = app.getApps().data;
        list[list.findIndex((entry) => entry._hid.toString() === id)] = new AppSchema()
            .build({ ...record.values, version: '0.9.0' }, record.values) as unknown as App;
        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 0);
        const createUser = test.spy(UserService.getInstance(), 'createUser').mockImplementation(async () => null as never);

        await app.reconcileApps();

        expect(createUser).toHaveBeenCalledTimes(1);
        expect(String(app.getAppById(id).values.installedVersion)).toBe('1.0.0');
        expect(versions.get('shipping-svc')).toBe('1.0.0');

        countUsers.mockRestore();
        createUser.mockRestore();
        restore();
    });

    // A behind environment whose credentials file broke must still run its UPDATE —
    // skipping the data migrations over a corrupt file is the one unrecoverable
    // outcome. The credentials repair is the NEXT sweep's install-reuse pass.
    it('runs the update, not a reinstall, when a behind environment lost its credentials file', async () => {
        const { versions, restore } = trackerStub();
        const { app, id } = await installed();
        packaged({ version: '1.4.0' }, {
            config: [
                {
                    name: 'shipping.bundle.yml',
                    content: yaml.dump({ type: 'bundle', _hid: 'Bundle.60225c7f7b6d3248e45a5f00', name: 'shipping', label: 'Shipping' }),
                },
                {
                    name: 'parcel.entity.yml',
                    content: yaml.dump({
                        type: 'entity', _hid: 'Entity.5e46457051e6aab371ec7777',
                        bundle: 'Bundle.60225c7f7b6d3248e45a5f00', name: 'parcel', label: 'Parcel', fields: {},
                    }),
                },
            ],
            migrations: [{
                name: '0002__new.migration.yml',
                content: 'bundle: shipping\nversion: 1.4.0\nlabel: The gap that must not be skipped\noperations:\n  - action: ensureField\n    params: { entity: parcel, name: grossWeight, bundle: shipping }\n',
            }],
        });
        await app.getUpdateInfo(id);
        const values = app.getAppById(id).values;
        values.installationChecksum = String(values.updateChecksum);
        values.updateChecksum = undefined;
        values.installedVersion = '1.4.0';
        values.version = '1.4.0';
        versions.set('shipping-svc', '1.0.0');
        const directory = Path.join(dataPath, 'shipping-svc', 'configuration');
        Fs.mkdirSync(directory, { recursive: true });
        Fs.writeFileSync(Path.join(directory, 'config.json'), 'not json at all');
        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);
        const createUser = test.spy(UserService.getInstance(), 'createUser').mockImplementation(async () => null as never);
        const dao = test.spy(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async () => []);

        registerOnCandidate(app, '1.4.0');
        await reconcileApp(app, id);

        expect(createUser).not.toHaveBeenCalled();
        const applied = test.mocks.MigrationService.createAndApplyMigration.mock.calls.map((call) => String(call[2]));
        expect(applied).toContain('The gap that must not be skipped');
        expect(versions.get('shipping-svc')).toBe('1.4.0');

        dao.mockRestore();
        countUsers.mockRestore();
        createUser.mockRestore();
        restore();
    });

    it('starts a gone container when in sync, but never a different version', async () => {
        const { versions, restore } = trackerStub();
        const { app, id } = await deployedRecord();
        versions.set('shipping-svc', '1.0.0');
        writeCredentialsFile();
        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);

        // In sync, container gone, image still the installed version — brought back.
        await app.reconcileApps();
        const started = app.getAppById(id).values;
        expect(runtime.getContainer(String(started.containerId))?.spec.name).toBe('shipping-svc');

        // The image moved on while the record stays at 1.0.0 — not the reconciler's call.
        await runtime.remove(String(started.containerId));
        started.containerId = '';
        packaged({ version: '1.4.0' });
        await app.reconcileApps();
        expect(String(app.getAppById(id).values.containerId ?? '')).toBe('');

        countUsers.mockRestore();
        restore();
    });

    it('announces a container it brought back, and nothing for an app in sync', async () => {
        const { versions, restore } = trackerStub();
        const { app, id } = await deployedRecord();
        versions.set('shipping-svc', '1.0.0');
        writeCredentialsFile();
        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 1);

        await app.reconcileApps();
        expect(appStates()).toEqual([id]);

        // The container runs now: a second reconcile has nothing to change.
        await app.reconcileApps();
        expect(appStates()).toEqual([id]);

        countUsers.mockRestore();
        restore();
    });

    it('announces an install into a fresh environment', async () => {
        const { versions, restore } = trackerStub();
        const { app, id } = await deployedRecord();

        await app.reconcileApps();

        expect(app.getAppById(id).values.containerId).toBeTruthy();
        expect(appStates()).toEqual([id]);
        expect(versions.get('shipping-svc')).toBe('1.0.0');
        restore();
    });

    it('refuses to act when the image does not hash to the travelled consent', async () => {
        const { restore } = trackerStub();
        const { app, id } = await deployedRecord();
        // Rebuilt, not mutated: the instance copies its checksum at build time, and
        // a deployed yml arrives exactly like this — as a freshly built record.
        const record = app.getAppById(id);
        const list = app.getApps().data;
        list[list.findIndex((entry) => entry._hid.toString() === id)] = new AppSchema()
            .build({ ...record.values, installationChecksum: 'deadbeef'.repeat(8) }, record.values) as unknown as App;
        const countUsers = test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 0);
        const createUser = test.spy(UserService.getInstance(), 'createUser').mockImplementation(async () => null as never);
        const systemLog = test.spy(SystemLogMessageService.getInstance(), 'log').mockImplementation(() => ({} as never));

        await app.reconcileApps();

        expect(createUser).not.toHaveBeenCalled();
        expect(String(app.getAppById(id).values.containerId ?? '')).toBe('');
        // The refused convergence is a named entry in the system log, not a silent skip.
        expect(systemLog).toHaveBeenCalledWith(expect.objectContaining({ variant: 'error' }));

        systemLog.mockRestore();
        countUsers.mockRestore();
        createUser.mockRestore();
        restore();
    });

    // The run of another app can hold this app while it switches on features of it. That run, or a
    // run of the app itself, is the newer truth: the reconcile skips the app and says so.
    it('skips an app another run holds with a line of information, not an error', async () => {
        const { restore } = trackerStub();
        const { app, id } = await deployedRecord();
        const systemLog = test.spy(SystemLogMessageService.getInstance(), 'log').mockImplementation((options) => ({
            id: 'log', message: options.message, category: options.category ?? 'administration', variant: options.variant, readableOnUi: true, source: options.source, timestamp: '',
        }));
        const release = app.holdAlso(id, 'Depot');

        await app.reconcileApps();
        release?.();

        expect(systemLog.mock.calls.map(([options]) => [options.variant, options.message])).toEqual([
            ['info', 'Reconcile of "shipping-svc" skipped: another run holds the app. The next sweep tries again.'],
        ]);
        expect(String(app.getAppById(id).values.containerId ?? '')).toBe('');
        systemLog.mockRestore();
        restore();
    });

    it('does nothing when reconcileOnBoot is off', async () => {
        const { restore } = trackerStub();
        const { app } = await deployedRecord();
        nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, reconcileOnBoot: false });
        const createUser = test.spy(UserService.getInstance(), 'createUser').mockImplementation(async () => null as never);

        await app.reconcileApps();

        expect(createUser).not.toHaveBeenCalled();
        createUser.mockRestore();
        restore();
    });
});
