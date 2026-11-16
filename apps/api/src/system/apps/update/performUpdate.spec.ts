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
import FakeContainerRuntime from '../runtime/FakeContainerRuntime.js';
import AppService from '../AppService.js';
import AppError from '../AppError.js';
import ContainerRuntimeService from '../runtime/ContainerRuntimeService.js';
import NoneContainerRuntime from '../runtime/NoneContainerRuntime.js';
import AssetService from '../../assets/AssetService.js';
import AssetTypeService from '../../assetTypes/AssetTypeService.js';
import ContentService from '../../content/ContentService.js';
import UserService from '../../user/UserService.js';
import type User from '../../user/User.js';
import MigrationService from '../../migrations/MigrationService.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import type { ContainerSpec } from '../runtime/ContainerRuntime.js';
import type { IValues } from '../../fields/BaseCollection.js';
import { declaredSettingsSchema } from '../settings/settingsSchema.js';

/**
 * @file Spec of applying an update: review selection, candidate gate and swap, the icon and
 * settings schema carried with the new version — the schema in force only once the candidate has
 * proven itself, taken from an external app's endpoint manifest, and refusing the update before
 * any write when this core cannot use it — and the grant to act as the user, which follows the
 * reviewed version. A finished update, a swap that lost the old container and a failure after the
 * swap tell the browser with `app:state`. A candidate that fails changes nothing and sends nothing.
 */

/**
 * Applying a reviewed update: the candidate proves the new version comes up, then it takes the
 * app's place. What these hold is the staging — a failure before the swap leaves the running app
 * untouched, and the version fields are written last — and that the grant to act as the user
 * follows the reviewed version: given when it asks, revoked when it stops asking.
 */
describe('applying an update', () => {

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

    // An app ships its whole history; the review lists only the stretch this update
    // will run — the same selection the apply makes. Listing everything made a
    // one-migration update read like a replay of everything since 1.0.
    it('reviews only the migrations this update will run', async () => {
        const { app, id } = await installed();
        packaged({ version: '1.4.0' }, {
            migrations: [
                {
                    name: '0001__old.migration.yml',
                    content: 'bundle: shipping\nversion: 1.0.0\nlabel: Already part of the installed state\noperations:\n  - action: ensureField\n    params: { entity: parcel, name: weight, bundle: shipping }\n',
                },
                {
                    name: '0002__new.migration.yml',
                    content: 'bundle: shipping\nversion: 1.4.0\nlabel: Rename for 1.4.0\noperations:\n  - action: renameField\n    params: { entity: parcel, from: weight, to: grossWeight, bundle: shipping }\n',
                },
            ],
        });

        const info = await app.getUpdateInfo(id);

        expect((info.migrations ?? []).map((migration) => migration.label)).toEqual(['Rename for 1.4.0']);
    });

    // A note may only show what its package ships: relative references come back as bytes
    // with the review — only for the notes this step shows — and externals stay what they
    // are, a link the renderer never fetches.
    it('delivers the package images the shown notes reference', async () => {
        const { app, id } = await installed();
        const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
        packaged({ version: '1.4.0' }, {
            releases: [
                { name: '1.4.0.md', content: '# New\n\n![shot](assets/shot.png)\n\n![ext](https://example.com/x.png)' },
                { name: '1.0.0.md', content: '![old](assets/old.png)' },
                { name: 'assets/shot.png', content: png.toString('base64'), encoding: 'base64' },
                { name: 'assets/old.png', content: png.toString('base64'), encoding: 'base64' },
            ],
        });

        const info = await app.getUpdateInfo(id);

        const images = info.releaseImages ?? [];
        expect(images.map((image) => [image.path, image.mimeType])).toEqual([['assets/shot.png', 'image/png']]);
        expect(Buffer.from(images[0].content, 'base64').equals(png)).toBe(true);
    });

    // Tolerant on purpose, unlike the SDK's author-side gate: a package's whole history
    // rides along, and a ref some years-old note cannot serve must not make the package
    // unreadable — the note renders its alt text instead.
    it('leaves a reference the package cannot serve to the renderer instead of failing', async () => {
        const { app, id } = await installed();
        packaged({ version: '1.4.0' }, {
            releases: [{ name: '1.4.0.md', content: '![gone](assets/gone.png)' }],
        });

        const info = await app.getUpdateInfo(id);

        expect(info.releaseImages).toEqual([]);
        expect((info.releaseNotes ?? []).map((release) => release.version)).toEqual(['1.4.0']);
    });

    // The whole update path in one walk: consent armed, candidate up, version reported,
    // old container swapped, and only then the version fields written.
    it('runs candidate, gate and swap, and persists only at the end', async () => {
        const { app, id } = await installed();
        packaged({ version: '1.4.0' });

        await app.getUpdateInfo(id);
        const armed = String(app.getAppById(id).values.updateChecksum);
        expect(armed).toBeTruthy();

        // The registration arrives only after the candidate container actually ran,
        // and a beat later — so the gate genuinely polls and observes a mid-wait
        // report, the scenario it exists for.
        const runNames: Array<string> = [];
        const originalRun = runtime.run.bind(runtime);
        runtime.run = async (spec) => {
            runNames.push(spec.name);
            const info = await originalRun(spec);
            if (spec.name.endsWith('-next')) {
                setTimeout(() => {
                    void app.registerApp({ ...registration('ignored'), version: '1.4.0' }, 'shipping-svc@herp.app');
                }, 50);
            }
            return info;
        };

        await expect(app.updateApp(id)).resolves.toMatchObject({ updated: true, version: '1.4.0' });

        // Candidate first, under its temporary name; the real container after the gate.
        expect(runNames).toEqual(['shipping-svc-next', 'shipping-svc']);

        const values = app.getAppById(id).values;
        expect(values).toMatchObject({
            version: '1.4.0',
            installedVersion: '1.4.0',
            // Consent given for the update is consent recorded for the installation.
            installationChecksum: armed,
        });
        expect(values.updateChecksum).toBeUndefined();
        expect(runtime.getContainer(String(values.containerId))?.spec.name).toBe('shipping-svc');
    });

    it('announces the finished update with app:state, after the swap', async () => {
        const { app, id } = await installed();
        packaged({ version: '1.4.0' });
        await app.getUpdateInfo(id);
        registerOnCandidate(app, '1.4.0');

        await app.updateApp(id);

        expect(appStates()).toEqual([id]);
    });

    it('announces a swap that lost the old container, but not a failed candidate', async () => {
        const { app, id } = await installed();
        packaged({ version: '1.4.0' });
        await app.getUpdateInfo(id);

        nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, updateConfirmTimeoutMs: 400 });
        await expect(app.updateApp(id)).rejects.toThrow(/never reported itself/);
        expect(appStates()).toEqual([]);

        nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, updateConfirmTimeoutMs: 3000 });
        registerOnCandidate(app, '1.4.0');
        const candidateRun = runtime.run.bind(runtime);
        runtime.run = async (spec) => {
            if (!spec.name.endsWith('-next')) {
                throw new AppError('runtimeError', 'no disk left');
            }
            return candidateRun(spec);
        };
        await expect(app.updateApp(id)).rejects.toThrow('no disk left');

        expect(appStates()).toEqual([id]);
    });

    // The new container already runs when the record fails, so open pages must hear of it.
    it('announces an update that failed after the swap', async () => {
        const { app, id } = await installed();
        packaged({ version: '1.4.0' });
        await app.getUpdateInfo(id);
        registerOnCandidate(app, '1.4.0');
        test.spy(app, 'recordVersion').mockImplementation(async () => { throw new Error('the disk is full'); });

        await expect(app.updateApp(id)).rejects.toThrow('the disk is full');

        expect(appStates()).toEqual([id]);
    });

    // The ask to act as the user is part of what the operator reviews for the new version, and
    // the record follows that version: granted when it asks, revoked when it no longer does.
    it('grants acting as the user with a reviewed version that asks for it', async () => {
        const { app, id } = await installed();
        packaged({ version: '1.4.0', actAsUser: true });

        const review = await app.getUpdateInfo(id);
        expect(review.actAsUser).toBe(true);
        registerOnCandidate(app, '1.4.0');
        await expect(app.updateApp(id)).resolves.toMatchObject({ updated: true, version: '1.4.0' });

        expect(app.getAppById(id).values.actAsUser).toBe(true);
    });

    it('revokes acting as the user with a version that no longer asks for it', async () => {
        const { app, id } = await installed();
        app.getAppById(id).values.actAsUser = true;
        packaged({ version: '1.4.0' });

        await app.getUpdateInfo(id);
        // Granted until the update applies: reviewing it changes nothing yet.
        expect(app.getAppById(id).values.actAsUser).toBe(true);
        registerOnCandidate(app, '1.4.0');
        await expect(app.updateApp(id)).resolves.toMatchObject({ updated: true, version: '1.4.0' });

        expect(app.getAppById(id).values.actAsUser).toBeUndefined();
    });

    // The prefix the administrator chose stays across an update that still asks for a public api;
    // a version that no longer asks takes the public api away.
    it('keeps the chosen prefix while the new version asks for a public api, and drops it when it does not', async () => {
        const first = await installed();
        first.app.getAppById(first.id).values.publicApiPrefix = 'webshop';
        packaged({ version: '1.4.0', publicApi: { prefix: 'shop' } });
        await first.app.getUpdateInfo(first.id);
        registerOnCandidate(first.app, '1.4.0');
        await expect(first.app.updateApp(first.id)).resolves.toMatchObject({ updated: true });
        expect(first.app.getAppById(first.id).values.publicApiPrefix).toBe('webshop');

        const second = await installed();
        second.app.getAppById(second.id).values.publicApiPrefix = 'shop';
        packaged({ version: '1.4.0' });
        await second.app.getUpdateInfo(second.id);
        registerOnCandidate(second.app, '1.4.0');
        await expect(second.app.updateApp(second.id)).resolves.toMatchObject({ updated: true });
        expect(second.app.getAppById(second.id).values.publicApiPrefix).toBeUndefined();
    });

    it('grants the public api with a reviewed version that asks for it', async () => {
        const { app, id } = await installed();
        packaged({ version: '1.4.0', publicApi: { prefix: 'shop' } });

        expect((await app.getUpdateInfo(id)).publicApi).toEqual({ prefix: 'shop' });
        registerOnCandidate(app, '1.4.0');
        await expect(app.updateApp(id)).resolves.toMatchObject({ updated: true });

        expect(app.getAppById(id).values.publicApiPrefix).toBe('shop');
    });

    it('refuses an update that newly asks for a prefix another installed app holds', async () => {
        const service = AppService.getInstance();
        const holder = await installedApp(runtime, {
            name: 'webshop-svc', image: 'registry.example/webshop-svc:1.0.0', manifest: { hid: 'App.6af31904518a828c47050284' }, service,
        });
        service.getAppById(holder.id).values.publicApiPrefix = 'shop';
        const { app, id } = await installedApp(runtime, { service });
        packaged({ version: '1.4.0', publicApi: { prefix: 'shop' } });
        await app.getUpdateInfo(id);
        registerOnCandidate(app, '1.4.0');

        await expect(app.updateApp(id)).rejects.toThrow(/"shop" is already used/);
        expect(app.getAppById(id).values.publicApiPrefix).toBeUndefined();
    });

    it('refuses an update whose package asks to act as the user only after the review', async () => {
        const { app, id } = await installed();
        packaged({ version: '1.4.0' });
        await app.getUpdateInfo(id);
        packaged({ version: '1.4.0', actAsUser: true });

        await expect(app.updateApp(id)).rejects.toMatchObject({ status: 'invalidChecksum' });
        expect(app.getAppById(id).values.actAsUser).toBeUndefined();
        expect(app.getAppById(id).values.installedVersion).toBe('1.0.0');
    });

    // The candidate proves the new version under the schema in force, so a failed one never
    // touched it: the old version keeps serving under its own.
    it('leaves the settings schema untouched when the candidate fails', async () => {
        const { app, id } = await installed();
        const before = declaredSettingsSchema({ fields: { url: { fieldType: 'string' } } }, app.requireAppById(id));
        await app.writeApp(app.requireAppById(id), { settingsSchema: before });
        packaged({ version: '1.4.0', settings: { fields: { endpoint: { fieldType: 'string' } } } });
        await app.getUpdateInfo(id);

        nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, updateConfirmTimeoutMs: 400 });
        await expect(app.updateApp(id)).rejects.toThrow(/never reported itself/);

        expect(app.getAppById(id).values.settingsSchema).toEqual(before);
    });

    // The new container may read its settings as it boots: the schema its version declares is in
    // force by then — and only then, after the candidate proved the version under the old one.
    it('puts the new version\'s settings schema in force after the candidate and before the new container starts', async () => {
        const { app, id } = await installed();
        packaged({ version: '1.4.0', settings: { fields: { url: { fieldType: 'string' } } } });
        await app.getUpdateInfo(id);
        const seen: Array<{ name: string; fields: Array<string> }> = [];
        const run = runtime.run.bind(runtime);
        runtime.run = async (spec: ContainerSpec) => {
            seen.push({ name: spec.name, fields: Object.keys(app.getAppById(id)?.values.settingsSchema?.fields ?? {}) });
            return run(spec);
        };
        registerOnCandidate(app, '1.4.0');

        try {
            await expect(app.updateApp(id)).resolves.toMatchObject({ updated: true, version: '1.4.0' });
        } finally {
            runtime.run = run;
        }

        expect(seen).toEqual([
            { name: 'shipping-svc-next', fields: [] },
            { name: 'shipping-svc', fields: ['url'] },
        ]);
        const persisted = test.mocks.ConfigurationDAO.set.mock.calls.map(([data]) => data as IValues).filter((data) => data.type === 'app');
        expect(persisted[persisted.length - 1]?.settingsSchema).toEqual(app.getAppById(id).values.settingsSchema);
        expect(app.getAppById(id).values.settingsSchema?.fields.url).toMatchObject({ name: 'url', fieldType: 'string' });
    });

    // An app the core does not run has no image to read: the manifest in its endpoint's install
    // answer declares its settings.
    it('takes an external app\'s settings schema from the manifest its endpoint answers with', async () => {
        const app = AppService.getInstance();
        const external = await app.registerApp({ ...registration('127.0.0.1'), version: '1.0.0' });
        external.values.installed = true;
        external.values.installedVersion = '1.0.0';
        await app.registerApp({ ...registration('127.0.0.1'), version: '1.4.0' }, 'shipping-svc@herp.app');
        const manifest = {
            name: 'shipping-svc', label: 'Shipping', hid: APP_HID, bundle: 'Bundle.60225c7f7b6d3248e45a5f00', version: '1.4.0',
            settings: { fields: { url: { fieldType: 'string' } } },
        };
        const get = jest.spyOn(Axios, 'get').mockImplementation(async () => ({ data: { configurations: [], permissions: [], manifest } }));

        try {
            await app.getUpdateInfo(APP_HID);
            await expect(app.updateApp(APP_HID)).resolves.toMatchObject({ updated: true, version: '1.4.0' });
        } finally {
            get.mockRestore();
        }

        expect(app.getAppById(APP_HID).values.settingsSchema?.fields.url).toMatchObject({ name: 'url', fieldType: 'string' });
    });

    it('refuses an update whose settings block this core cannot use, before anything is written', async () => {
        const { app, id } = await installed();
        packaged({ version: '1.4.0', settings: { fields: { token: { fieldType: 'password' } } } });
        await app.getUpdateInfo(id);
        const writes = test.mocks.ConfigurationDAO.set.mock.calls.length;
        const runs = runtime.calls.filter((call) => call.op === 'run').length;

        await expect(app.updateApp(id)).rejects.toThrow(/settings: token:/);

        expect(test.mocks.ConfigurationDAO.set.mock.calls.length).toBe(writes);
        expect(runtime.calls.filter((call) => call.op === 'run')).toHaveLength(runs);
        expect(app.getAppById(id).values.settingsSchema).toBeUndefined();
        expect(await app.getPendingUpdate(id)).toEqual({ version: '1.4.0' });
    });

    // The gate is what "no rollback" leans on: a new version that starts but never
    // reports itself fails the update with the old container untouched and everything
    // still in place for a retry.
    it('fails and keeps the old container when the new version never reports itself', async () => {
        const { app, id } = await installed();
        const old = await runtime.run({ image: IMAGE, name: 'shipping-svc' });
        app.getAppById(id).values.containerId = old.containerId;

        packaged({ version: '1.4.0' });
        await app.getUpdateInfo(id);

        nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, updateConfirmTimeoutMs: 400 });
        await expect(app.updateApp(id)).rejects.toThrow(/never reported itself/);

        const values = app.getAppById(id).values;
        expect(values.installedVersion).toBe('1.0.0');
        expect(values.containerId).toBe(old.containerId);
        expect(runtime.calls.filter((call) => call.op === 'remove' && call.arg === old.containerId)).toHaveLength(0);
        // Still armed and still pending: the operator can simply try again.
        expect(values.updateChecksum).toBeTruthy();
        expect(await app.getPendingUpdate(id)).toEqual({ version: '1.4.0' });

        // And the retry goes through once the new version actually comes up — reported
        // AFTER its candidate started, the only report the gate counts.
        nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, updateConfirmTimeoutMs: 3000 });
        registerOnCandidate(app, '1.4.0');
        await expect(app.updateApp(id)).resolves.toMatchObject({ updated: true, version: '1.4.0' });
    });

    // A changed icon replaces the bytes ON the recorded asset: the hid stays stable, so
    // the record and the user avatar keep showing the current face — and no orphan
    // records pile up, because asset records have no garbage collection.
    it('replaces the icon bytes on the recorded asset instead of minting a second one', async () => {
        const { app, id } = await installed();
        const iconHid = 'Content__system__assets.5e46457051e6aab371ec0001';
        app.getAppById(id).values.icon = iconHid;
        packaged({ version: '1.4.0' }, {
            'icon.svg': [{ name: 'icon.svg', content: '<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>' }],
        });

        const storeBlob = test.spy(AssetService.getInstance(), 'storeBlob').mockImplementation(
            async () => ({ key: 'blob-key-b', size: 42, mimeType: 'image/svg+xml', checksum: 'blob-key-b' }),
        );
        const readUser = test.spy(UserService.getInstance(), 'getUserByEmail').mockImplementation(
            async () => ({ _hid: new HerpId('Content__system__users'), values: { userType: ['app'], avatar: iconHid } } as unknown as User),
        );
        const readRecorded = test.spy(ContentService.getInstance(), 'getByHerpId').mockImplementation(
            async () => ({ values: { blob: { key: 'blob-key-a' } } } as unknown as Awaited<ReturnType<ContentService['getByHerpId']>>),
        );
        const replaceRecord = test.spy(ContentService.getInstance(), 'update').mockImplementation(
            async (contentId, content) => content,
        );

        await app.getUpdateInfo(id);
        registerOnCandidate(app, '1.4.0');
        await expect(app.updateApp(id)).resolves.toMatchObject({ updated: true, version: '1.4.0' });

        expect(replaceRecord).toHaveBeenCalledTimes(1);
        expect(replaceRecord.mock.calls[0][0]).toBe(iconHid);
        const assetCreates = test.mocks.MongoAdapter.createDocument.mock.calls
            .filter((call) => String(call[0]).endsWith('__assets'));
        expect(assetCreates).toHaveLength(0);
        expect(String(app.getAppById(id).values.icon)).toBe(iconHid);

        storeBlob.mockRestore();
        readUser.mockRestore();
        readRecorded.mockRestore();
        replaceRecord.mockRestore();
    });

    // A version that ships no icon takes the recorded one with it: reference cleared,
    // avatar cleared, asset deleted — nothing else would ever collect it.
    it('clears the icon when the new version ships none', async () => {
        const { app, id } = await installed();
        const iconHid = 'Content__system__assets.5e46457051e6aab371ec0002';
        app.getAppById(id).values.icon = iconHid;
        packaged({ version: '1.4.0' });

        const readUser = test.spy(UserService.getInstance(), 'getUserByEmail').mockImplementation(
            async () => ({ _hid: new HerpId('Content__system__users.5e46457051e6aab371ec0044'), values: {
                email: 'shipping-svc@herp.app',
                username: 'shipping-svc',
                realName: 'Shipping',
                language: 'en',
                roles: [],
                userType: ['app'],
                avatar: iconHid,
            } } as unknown as User),
        );
        const writeUser = test.spy(ContentService.getInstance(), 'update').mockImplementation(
            async (contentId, content) => content,
        );
        const removeAsset = test.spy(ContentService.getInstance(), 'deleteByNameAndId').mockImplementation(
            async () => ({} as unknown as Awaited<ReturnType<ContentService['deleteByNameAndId']>>),
        );

        await app.getUpdateInfo(id);
        registerOnCandidate(app, '1.4.0');
        await expect(app.updateApp(id)).resolves.toMatchObject({ updated: true, version: '1.4.0' });

        expect(app.getAppById(id).values.icon).toBeUndefined();
        expect(removeAsset).toHaveBeenCalledWith('system', 'assets', iconHid);
        expect(writeUser).toHaveBeenCalledTimes(1);
        const rewritten = writeUser.mock.calls[0][1] as { values: { avatar?: string } };
        expect(rewritten.values.avatar).toBeUndefined();

        readUser.mockRestore();
        writeUser.mockRestore();
        removeAsset.mockRestore();
    });
});
