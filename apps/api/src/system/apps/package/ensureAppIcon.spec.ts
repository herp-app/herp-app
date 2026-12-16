import { jest } from '@jest/globals';
import Axios from 'axios';
import type AssetType from '../../assetTypes/AssetType.js';
import type Content from '../../content/Content.js';
import type ContentSchema from '../../content/ContentSchema.js';
import type User from '../../user/User.js';
import type App from '../model/App.js';
import type AppService from '../AppService.js';
import type { AppRecordPatch } from '../AppRegistry.js';
import TestSetup from '../../../../test/TestSetup.js';
import AssetService from '../../assets/AssetService.js';
import AssetTypeService from '../../assetTypes/AssetTypeService.js';
import ContentService from '../../content/ContentService.js';
import UserService from '../../user/UserService.js';
import MongoAdapter from '../../../adapters/MongoAdapter.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import AppError from '../AppError.js';
import { ensureAllIconsPresent, ensureIconPresent } from './ensureAppIcon.js';

/**
 * @file Spec of the icon repair: a recorded icon whose asset is on this instance stays, a missing
 * one comes back from the avatar of the app user or from the package of the app, a reference that
 * points at nothing is removed with a line in the system log, and nothing of it ever throws.
 */

describe('ensuring the icon of an app', () => {

    const test = new TestSetup();

    beforeAll(async () => { await test.beforeAll(); });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); jest.restoreAllMocks(); });

    const APP_HID = 'App.5e464570b8bb5fe826743333';
    const USER_HID = 'Content__system__users.5e46457051e6aab371ec0101';
    const RECORDED = 'Content__system__assets.5e46457051e6aab371ec0102';
    const AVATAR = 'Content__system__assets.5e46457051e6aab371ec0103';
    const STORED = 'Content__system__assets.5e46457051e6aab371ec0104';
    const ICON_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>').toString('base64');

    /** An app as the flows see it: only what the repair reads. */
    const appWith = (values: Record<string, unknown>, hid = APP_HID): App => {
        const all = { _hid: hid, name: 'shipping', host: 'localhost', port: 6100, installed: true, ...values };
        return { _hid: { toString: () => hid }, name: all.name, host: all.host, port: all.port, values: all } as unknown as App;
    };

    /** A service that holds these apps and notes every change of a record. */
    const serviceWith = (apps: Array<App>) => {
        const writes: Array<{ id: string; patch: AppRecordPatch }> = [];
        const service = {
            allApps: apps,
            containerRuntime: { available: false },
            requireAppById: (id: string) => apps.find((app) => app._hid.toString() === id),
            writeApp: async (app: App, patch: AppRecordPatch) => {
                writes.push({ id: app._hid.toString(), patch });
                return app;
            },
            exclusively: async (id: string, run: () => Promise<void>) => run(),
        } as unknown as AppService;
        return { service, writes };
    };

    /** The assets that are on this instance, by hid, with the user that created each. */
    const assetsHere = (assets: Record<string, { createdBy?: string; deleted?: boolean }>) =>
        jest.spyOn(ContentService.getInstance(), 'getByHerpId').mockImplementation(async (hid) => {
            const asset = assets[hid.toString()];
            if (!asset) {
                throw new Error('not found');
            }
            return { values: { ...asset } } as unknown as Content;
        });

    /** The app user as it is in the database, or none. */
    const appUser = (user?: { avatar?: string; userType?: Array<string> }) => {
        jest.spyOn(UserService.getInstance(), 'hasUserWithEmail').mockResolvedValue(Boolean(user));
        return jest.spyOn(UserService.getInstance(), 'getUserByEmail').mockImplementation(async () => {
            if (!user) {
                throw new Error('No user available');
            }
            return { _hid: { toString: () => USER_HID }, values: { userType: user.userType ?? ['app'], avatar: user.avatar } } as unknown as User;
        });
    };

    /** What the running app answers on `/install`. Without an answer the app is not reachable. */
    const packageAnswers = (answer?: Record<string, unknown>) =>
        jest.spyOn(Axios, 'get').mockImplementation(async () => {
            if (!answer) {
                throw new Error('connect ECONNREFUSED');
            }
            return { data: { configurations: [], permissions: [], ...answer } };
        });

    /** Makes the asset store work without a disk. Every new asset gets the hid STORED. */
    const assetStore = () => {
        const passThroughSchema = { build: (values: Record<string, unknown>) => ({ values }) } as unknown as ContentSchema;
        jest.spyOn(AssetTypeService.getInstance(), 'getAssetTypeById').mockReturnValue({} as AssetType);
        jest.spyOn(AssetService.getInstance(), 'storeBlob').mockResolvedValue({ key: 'blob', size: 8, mimeType: 'image/svg+xml', checksum: 'blob' });
        jest.spyOn(ContentService.getInstance(), 'getContentSchemaByName').mockReturnValue(passThroughSchema);
        jest.spyOn(MongoAdapter.getInstance(), 'findDocuments').mockResolvedValue([]);
        const update = jest.spyOn(ContentService.getInstance(), 'update').mockImplementation(async (_id: string, content: Content) => content);
        const create = jest.spyOn(ContentService.getInstance(), 'create').mockImplementation(
            async () => ({ _hid: { toString: () => STORED } }) as unknown as Content,
        );
        return { create, update };
    };

    const systemLog = () => jest.spyOn(SystemLogMessageService.getInstance(), 'log').mockImplementation(
        () => ({}) as ReturnType<SystemLogMessageService['log']>,
    );


    it('keeps a recorded icon whose asset is on this instance', async () => {
        const { service, writes } = serviceWith([appWith({ icon: RECORDED })]);
        assetsHere({ [RECORDED]: {} });
        const readUser = appUser({ avatar: AVATAR });
        const readPackage = packageAnswers({});

        await ensureIconPresent(service, APP_HID);

        expect(writes).toEqual([]);
        expect(readUser).not.toHaveBeenCalled();
        expect(readPackage).not.toHaveBeenCalled();
    });


    it('points the record at the avatar asset of the app user when the recorded asset is not here', async () => {
        const { service, writes } = serviceWith([appWith({ icon: RECORDED })]);
        assetsHere({ [AVATAR]: { createdBy: USER_HID } });
        appUser({ avatar: AVATAR });
        const readPackage = packageAnswers({});
        const log = systemLog();

        await ensureIconPresent(service, APP_HID);

        expect(writes).toEqual([{ id: APP_HID, patch: { icon: AVATAR } }]);
        // The avatar is the cheaper source, so the app is not asked.
        expect(readPackage).not.toHaveBeenCalled();
        expect(log).not.toHaveBeenCalled();
    });


    it('gives a record without an icon the avatar asset of the app user', async () => {
        const { service, writes } = serviceWith([appWith({})]);
        assetsHere({ [AVATAR]: { createdBy: USER_HID } });
        appUser({ avatar: AVATAR });

        await ensureIconPresent(service, APP_HID);

        expect(writes).toEqual([{ id: APP_HID, patch: { icon: AVATAR } }]);
    });


    // An admin can point the avatar at any asset of the library. Such an asset is not the icon
    // of the app. The same holds for a deleted asset, and for a user that is not an app user.
    it.each([
        ['an asset somebody else created', { [AVATAR]: { createdBy: 'Content__system__users.5e46457051e6aab371ec0199' } }, ['app']],
        ['a deleted asset', { [AVATAR]: { createdBy: USER_HID, deleted: true } }, ['app']],
        ['the avatar of a user that is not an app user', { [AVATAR]: { createdBy: USER_HID } }, ['user']],
    ])('does not take %s as the icon', async (_case, assets, userType) => {
        const { service, writes } = serviceWith([appWith({})]);
        assetsHere(assets);
        appUser({ avatar: AVATAR, userType });
        packageAnswers({});

        await ensureIconPresent(service, APP_HID);

        expect(writes).toEqual([]);
    });


    it('stores the icon of the package again when no asset of it is left here', async () => {
        const { service, writes } = serviceWith([appWith({ icon: RECORDED })]);
        assetsHere({});
        appUser({});
        const readPackage = packageAnswers({ icon: { filename: 'icon.svg', mimeType: 'image/svg+xml', content: ICON_SVG } });
        const { create, update } = assetStore();
        const log = systemLog();

        await ensureIconPresent(service, APP_HID);

        // The app is asked with a timeout: the lock of the app is held while it answers.
        expect(readPackage).toHaveBeenCalledTimes(1);
        expect(readPackage.mock.calls[0][0]).toBe('http://localhost:6100/install');
        expect((readPackage.mock.calls[0][1] as { timeout?: number }).timeout).toBeGreaterThan(0);
        expect(create).toHaveBeenCalledTimes(1);
        expect((create.mock.calls[0][0] as { values: { createdBy?: string } }).values.createdBy).toBe(USER_HID);
        // The app user shows the same icon.
        expect(update).toHaveBeenCalledTimes(1);
        expect(update.mock.calls[0][0]).toBe(USER_HID);
        expect((update.mock.calls[0][1] as { values: { avatar?: string } }).values.avatar).toBe(STORED);
        expect(writes).toEqual([{ id: APP_HID, patch: { icon: STORED } }]);
        expect(log).not.toHaveBeenCalled();
    });


    // Without the app user there is nobody the asset could belong to. The install creates the
    // user and stores the icon. An app that is not installed has no icon to show yet.
    it.each([
        ['an app without an app user', { installed: true }, false],
        ['an app that is not installed', { installed: false }, true],
    ])('does not read the package of %s', async (_case, values, hasUser) => {
        const { service, writes } = serviceWith([appWith(values)]);
        assetsHere({});
        appUser(hasUser ? {} : undefined);
        const readPackage = packageAnswers({ icon: { filename: 'icon.svg', mimeType: 'image/svg+xml', content: ICON_SVG } });

        await ensureIconPresent(service, APP_HID);

        expect(readPackage).not.toHaveBeenCalled();
        expect(writes).toEqual([]);
    });


    it('does not read the image of a managed app while there is no container runtime', async () => {
        const { service, writes } = serviceWith([appWith({ managed: true, image: 'registry.example.com/shipping:latest' })]);
        const workingDirectory = jest.fn(async () => '/');
        (service as unknown as { containerRuntime: Record<string, unknown> }).containerRuntime = { available: false, workingDirectory };
        assetsHere({});
        appUser({});
        const readPackage = packageAnswers({});

        await ensureIconPresent(service, APP_HID);

        // Neither the image nor the endpoint of the app is read.
        expect(workingDirectory).not.toHaveBeenCalled();
        expect(readPackage).not.toHaveBeenCalled();
        expect(writes).toEqual([]);
    });


    it.each([
        ['the app is not reachable', undefined],
        ['the package ships no icon', {}],
    ])('removes a reference that points at nothing when %s, and says so in the system log', async (_case, answer) => {
        const { service, writes } = serviceWith([appWith({ icon: RECORDED })]);
        assetsHere({});
        appUser({});
        packageAnswers(answer);
        const log = systemLog();

        await ensureIconPresent(service, APP_HID);

        expect(writes).toEqual([{ id: APP_HID, patch: { icon: null } }]);
        expect(log).toHaveBeenCalledTimes(1);
        expect(log.mock.calls[0][0]).toMatchObject({ variant: 'info', source: 'server' });
        expect(log.mock.calls[0][0].message).toContain('shipping');
    });


    it('never throws, and leaves the record as it is when the repair itself fails', async () => {
        const { service, writes } = serviceWith([appWith({ icon: RECORDED })]);
        assetsHere({});
        jest.spyOn(UserService.getInstance(), 'hasUserWithEmail').mockRejectedValue(new Error('the database is gone'));

        await expect(ensureIconPresent(service, APP_HID)).resolves.toBeUndefined();

        expect(writes).toEqual([]);
    });


    it('repairs every app, and passes over one that has a run in flight', async () => {
        const busy = 'App.5e464570b8bb5fe826743334';
        const { service, writes } = serviceWith([appWith({ name: 'busy' }, busy), appWith({})]);
        service.exclusively = (async (id: string, run: () => Promise<void>) => {
            if (id === busy) {
                throw new AppError('badData', 'An installation or update of this app is already running.');
            }
            return run();
        }) as AppService['exclusively'];
        assetsHere({ [AVATAR]: { createdBy: USER_HID } });
        appUser({ avatar: AVATAR });

        await expect(ensureAllIconsPresent(service)).resolves.toBeUndefined();

        expect(writes).toEqual([{ id: APP_HID, patch: { icon: AVATAR } }]);
    });
});
