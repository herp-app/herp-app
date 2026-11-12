import { jest } from '@jest/globals';
import AppResolver from './AppResolver.js';
import TestSetup from '../../test/TestSetup.js';
import ContentGenerator from '../../test/ContentGenerator.js';
import ConfigurationGenerator from '../../test/ConfigurationGenerator.js';
import PermissionError from '../system/permissions/PermissionError.js';
import MongoAdapter from '../adapters/MongoAdapter.js';
import AppService from '../system/apps/AppService.js';
import type App from '../system/apps/model/App.js';
import type { IValues } from '../system/fields/BaseCollection.js';
import AppSchema from '../system/apps/model/AppSchema.js';
import ConfigurationDAO from '../system/configurations/ConfigurationDAO.js';
import UserService from '../system/user/UserService.js';
import type User from '../system/user/User.js';
import { declaredSettingsSchema } from '../system/apps/settings/settingsSchema.js';

/**
 * @file Spec of the app provider's gates: the app list, registration with its slim answer, install
 * info, install, managed containers and their lifecycle, each behind its App permission, and
 * administrator-only settings with the identity check of an app reading its own settings — the
 * very user its installation created, not any app-typed user under a look-alike address. All of it
 * is refused to an administrator's acting app (a delegated request), which never administers apps.
 */

describe('Test AppResolver', () => {
    const test = new TestSetup();

    beforeAll(async () => {
        test.addConfiguration(ContentGenerator.users.user());
        const app1 = test.addConfiguration(ConfigurationGenerator.apps.app());
        const app2 = test.addConfiguration(ConfigurationGenerator.apps.app());
        await test.beforeAll();
        await AppService.getInstance().init();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it('smoke test', () => {
        expect(AppResolver.getInstance()).toBeInstanceOf(AppResolver);
    });

    describe('get registered app list', () => {
        it('should get all apps with permission', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["read"]),
            ]));
            // Act
            const appList = await AppResolver.getInstance().getApps({user});

            // Assert
            expect(appList.length).toBeGreaterThan(0);
        });

        it('should get no apps without permission', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["read"], {type: "disallow"}),
            ]));

            // Act + Assert
            expect.assertions(1);
            try {
                await AppResolver.getInstance().getApps({user});
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

    describe('register apps', () => {
        it('registers an app and answers only which record it landed on', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["read"], {type: "disallow"}),
            ]));
            const registerAppMock = jest.spyOn(AppService.getInstance(), 'registerApp');
            registerAppMock.mockResolvedValue(new AppSchema().build({
                ...ConfigurationGenerator.apps.app(),
                installationChecksum: 'the-consent-on-record',
            }));

            // Act
            const answer = await AppResolver.getInstance().registerApp(
                {
                    type: 'app',
                    bundle: 'test',
                    host: 'http://127.0.0.1:5000/',
                    port: 5000,
                    name: 'testService',
                    label: 'Test App',
                    version: '1',
                    installationChecksum: '',
                    installed: false,
                    endpoints: [
                    ]
                },
                user,
            );

            // Assert
            expect(registerAppMock).toHaveBeenCalledTimes(1);
            // The route takes no credentials: the answer names the record and nothing kept on it.
            expect(Object.keys(answer).sort()).toEqual(['_hid', 'bundle', 'installed', 'label', 'name', 'type', 'version']);
            registerAppMock.mockRestore();
        });
    });

    describe('install info of apps', () => {
        it('should get install info of apps with permission', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["all"]),
            ]));
            const getInstallInfoMock = jest.spyOn(AppService.getInstance(), 'getInstallInfo');
            getInstallInfoMock.mockReturnValue(null);

            // Act
            const app = await AppResolver.getInstance().getInstallInfos('id.12345', user);

            expect(app).toBeDefined();
        });

        it('should not get install info of apps without permission', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["read"], {type: "disallow"}),
            ]));

            // Act + Assert
            expect.assertions(1);
            try {

                await AppResolver.getInstance().getInstallInfos('id.12345', user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

    describe('install app', () => {
        it('should install an app with permissions', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["all"]),
            ]));

            const installAppMock = jest.spyOn(AppService.getInstance(), 'installApp');
            installAppMock.mockReturnValue(null);

            // Act
            await AppResolver.getInstance().installApp('id.12345', user);

            // Assert
            expect(installAppMock).toHaveBeenCalledTimes(1);
        });

        it('should not install an app without permissions', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["all"]),
                ContentGenerator.users.permission("App", ["install"], {type: "disallow"}),
            ]));

            // Act + Assert
            expect.assertions(1);
            try {

                await AppResolver.getInstance().installApp('id.12345', user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

    describe('public api prefix', () => {
        it('moves the prefix with install permission and delegates', async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["install"]),
            ]));
            const setMock = jest.spyOn(AppService.getInstance(), 'setPublicApiPrefix');
            setMock.mockResolvedValue({ cloneValues: () => ({ publicApiPrefix: 'webshop' }) } as unknown as App);

            const result = await AppResolver.getInstance().setPublicApiPrefix('App.6af31a73a74da51491c8f143', 'webshop', user);

            expect(setMock).toHaveBeenCalledWith('App.6af31a73a74da51491c8f143', 'webshop');
            expect(result).toEqual({ publicApiPrefix: 'webshop' });
        });

        it('refuses without install permission and never reaches the app service', async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["install"], {type: "disallow"}),
            ]));
            const setMock = jest.spyOn(AppService.getInstance(), 'setPublicApiPrefix');

            await expect(AppResolver.getInstance().setPublicApiPrefix('App.6af31a73a74da51491c8f143', null, user)).rejects.toBeInstanceOf(PermissionError);
            expect(setMock).not.toHaveBeenCalled();
        });
    });

    describe('managed containers', () => {
        it('adds a managed app with install permission and delegates', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["install"]),
            ]));
            const addMock = jest.spyOn(AppService.getInstance(), 'addManagedApp');
            addMock.mockReturnValue({ provisioningId: 'shipping', alias: 'shipping' });

            // Act
            const result = await AppResolver.getInstance().addManagedApp({ image: 'img', name: 'svc' }, user);

            // Assert
            expect(addMock).toHaveBeenCalledTimes(1);
            expect(result).toMatchObject({ provisioningId: 'shipping', alias: 'shipping' });
        });

        it('refuses to add a managed app without install permission', async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["install"], {type: "disallow"}),
            ]));

            expect.assertions(1);
            try {
                await AppResolver.getInstance().addManagedApp({ image: 'img', name: 'svc' }, user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });

        it('drives start/stop/restart with task permission and delegates', async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["task"]),
            ]));
            const startMock = jest.spyOn(AppService.getInstance(), 'startService');
            const stopMock = jest.spyOn(AppService.getInstance(), 'stopService');
            const restartMock = jest.spyOn(AppService.getInstance(), 'restartService');
            //@ts-ignore
            startMock.mockReturnValue(Promise.resolve({ cloneValues: jest.fn() }));
            //@ts-ignore
            stopMock.mockReturnValue(Promise.resolve({ cloneValues: jest.fn() }));
            //@ts-ignore
            restartMock.mockReturnValue(Promise.resolve({ cloneValues: jest.fn() }));

            await AppResolver.getInstance().startService('id.1', user);
            await AppResolver.getInstance().stopService('id.1', user);
            await AppResolver.getInstance().restartService('id.1', user);

            expect(startMock).toHaveBeenCalledTimes(1);
            expect(stopMock).toHaveBeenCalledTimes(1);
            expect(restartMock).toHaveBeenCalledTimes(1);
        });

        it('refuses lifecycle control without task permission', async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["task"], {type: "disallow"}),
            ]));

            expect.assertions(1);
            try {
                await AppResolver.getInstance().startService('id.1', user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

    describe("an administrator's acting app", () => {
        it('refuses every app administration and never reaches the app service', async () => {
            const admin = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Special", ["all"], {fields: ["admin"]}),
            ]));
            const acting = admin.withActingApp('App.aa0000000000000000000001');
            const service = AppService.getInstance();
            const spies = [
                jest.spyOn(service, 'installApp'),
                jest.spyOn(service, 'updateApp'),
                jest.spyOn(service, 'getInstallInfo'),
                jest.spyOn(service, 'uninstallService'),
                jest.spyOn(service, 'addManagedApp'),
                jest.spyOn(service, 'startService'),
                jest.spyOn(service, 'getApps'),
                jest.spyOn(service, 'getSettings'),
                jest.spyOn(service, 'setSettings'),
            ];
            const resolver = AppResolver.getInstance();

            await expect(resolver.installApp('id.12345', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.updateApp('id.12345', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.getInstallInfos('id.12345', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.uninstallService('id.12345', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.addManagedApp({ image: 'img', name: 'svc' }, acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.startService('id.1', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.getApps({ user: acting })).rejects.toBeInstanceOf(PermissionError);
            // The settings are the administrator's alone, and an acting app holds no administrator grant.
            await expect(resolver.getSettings('id.12345', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.setSettings('id.12345', { values: {} }, acting)).rejects.toBeInstanceOf(PermissionError);

            for (const spy of spies) {
                expect(spy).not.toHaveBeenCalled();
            }
            // The administrator themself still reads the app list.
            const own = await resolver.getApps({ user: admin });
            expect(own.length).toBeGreaterThan(0);
        });
    });

    /**
     * App settings: administrators only — the administrator grant itself — and an app reads its
     * own, proven by its own api key, and nothing else.
     */
    describe('settings', () => {
        const ADMIN_ONLY = /administrators only/;
        /** Every App permission there is — and still no administrator. */
        const appManager = () => test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("App", ["all"]),
        ]));
        const admin = () => test.createUser(ContentGenerator.users.user());

        let added: Array<App> = [];
        let stored: Array<IValues> = [];
        /** The user store, by exact address — as the installation's own lookups see it. */
        let usersByEmail: Map<string, Array<User>>;

        /** An app in the registry with settings, its stored values, and its app user. */
        function appWithSettings(values: Record<string, unknown>, installed = true) {
            const record = ConfigurationGenerator.apps.app();
            const settingsSchema = declaredSettingsSchema({ fields: { url: { fieldType: 'string', optional: true } } }, new AppSchema().build(record));
            const app = new AppSchema().build({ ...record, installed, settingsSchema });
            AppService.getInstance().allApps.push(app);
            added.push(app);
            stored.push({ type: 'appSettings', bundle: app.bundle.toString(), name: app.name, app: app._hid.toString(), values });
            const user = addUser(`${app.name}@herp.app`);
            return { app, user };
        }

        /** An app-typed user under an address, as an identity manager could create one. */
        function addUser(email: string): User {
            const user = test.createUser({ ...ContentGenerator.users.user([]), email, userType: ['app'] });
            usersByEmail.set(email, [...(usersByEmail.get(email) ?? []), user]);
            return user;
        }

        beforeEach(() => {
            stored = [];
            usersByEmail = new Map();
            jest.spyOn(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async (type?: string) =>
                stored.filter((document) => type === undefined || document.type === type));
            jest.spyOn(UserService.getInstance(), 'getUserByEmail').mockImplementation(async (email: string) => {
                const users = usersByEmail.get(email) ?? [];
                if (users.length !== 1) {
                    throw new Error('No user available');
                }
                return users[0];
            });
        });

        afterEach(() => {
            for (const app of added) {
                const index = AppService.getInstance().allApps.indexOf(app);
                if (index >= 0) {
                    AppService.getInstance().allApps.splice(index, 1);
                }
            }
            added = [];
        });

        it('refuses everyone but administrators, whatever App permissions they hold', async () => {
            const { app } = appWithSettings({});
            const id = app._hid.toString();
            const resolver = AppResolver.getInstance();

            await expect(resolver.getSettings(id, appManager())).rejects.toThrow(ADMIN_ONLY);
            await expect(resolver.setSettings(id, { values: {} }, appManager())).rejects.toThrow(ADMIN_ONLY);
        });

        it('serves an administrator the settings form', async () => {
            const { app } = appWithSettings({ url: 'http://pdf:3000' });

            const view = await AppResolver.getInstance().getSettings(app._hid.toString(), admin());

            expect(view.values).toEqual({ url: 'http://pdf:3000' });
            expect(Object.keys(view.schema)).toEqual(['url']);
        });

        it('lets an app read its own settings with its api key — and only its own', async () => {
            const a = appWithSettings({ url: 'http://a:3000' });
            const b = appWithSettings({ url: 'http://b:3000' });

            const ownA = await AppResolver.getInstance().getOwnSettings(a.user, { kind: 'apiKey' });
            const ownB = await AppResolver.getInstance().getOwnSettings(b.user, { kind: 'apiKey' });

            expect(ownA).toMatchObject({ values: { url: 'http://a:3000' } });
            expect(ownB).toMatchObject({ values: { url: 'http://b:3000' } });
        });

        it('refuses a person on the self route, even an administrator, and even with an api key', async () => {
            appWithSettings({ url: 'http://a:3000' });
            const resolver = AppResolver.getInstance();

            expect(await resolver.getOwnSettings(admin(), { kind: 'accessToken', paired: false })).toEqual({ refused: 'credential' });
            expect(await resolver.getOwnSettings(admin(), { kind: 'apiKey' })).toEqual({ refused: 'identity' });
        });

        it('refuses an app user whose session is no api key, and an app user of no known app', async () => {
            const { user } = appWithSettings({ url: 'http://a:3000' });
            const stranger = test.createUser({ ...ContentGenerator.users.user([]), email: 'unknown@herp.app', userType: ['app'] });
            const resolver = AppResolver.getInstance();

            expect(await resolver.getOwnSettings(user, { kind: 'accessToken', paired: false })).toEqual({ refused: 'credential' });
            expect(await resolver.getOwnSettings(stranger, { kind: 'apiKey' })).toEqual({ refused: 'identity' });
        });

        // Anyone allowed to create users can create an app-typed one under the app's address in
        // other letters, or a second one under the very address — and mint it a key.
        it('refuses an app-typed user that is not the one the installation created', async () => {
            const { app } = appWithSettings({ url: 'http://a:3000' });
            const lookalike = addUser(`${app.name.toUpperCase()}@herp.app`);
            const resolver = AppResolver.getInstance();

            expect(await resolver.getOwnSettings(lookalike, { kind: 'apiKey' })).toEqual({ refused: 'identity' });

            const twin = addUser(`${app.name}@herp.app`);
            expect(await resolver.getOwnSettings(twin, { kind: 'apiKey' })).toEqual({ refused: 'identity' });
        });

        it('refuses an app that is not installed', async () => {
            const { user } = appWithSettings({ url: 'http://a:3000' }, false);

            expect(await AppResolver.getInstance().getOwnSettings(user, { kind: 'apiKey' })).toEqual({ refused: 'notInstalled' });
        });
    });
});
