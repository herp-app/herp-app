import { jest } from '@jest/globals';
import AppResolver from './AppResolver.js';
import TestSetup from '../../test/TestSetup.js';
import ContentGenerator from '../../test/ContentGenerator.js';
import ConfigurationGenerator from '../../test/ConfigurationGenerator.js';
import PermissionError from '../system/permissions/PermissionError.js';
import NotFoundError from '../system/systemLogMessages/NotFoundError.js';
import MongoAdapter from '../adapters/MongoAdapter.js';
import AppService from '../system/apps/AppService.js';
import type App from '../system/apps/model/App.js';
import type { IValues } from '../system/fields/BaseCollection.js';
import AppSchema from '../system/apps/model/AppSchema.js';
import ConfigurationDAO from '../system/configurations/ConfigurationDAO.js';
import UserService from '../system/user/UserService.js';
import type User from '../system/user/User.js';
import { declaredSettingsSchema } from '../system/apps/settings/settingsSchema.js';
import PermissionService from '../system/permissions/PermissionService.js';
import { useMemorySecrets } from '../../test/memorySecretStore.js';

/**
 * @file Spec of the app provider's gates: the app list, registration with its slim answer, install
 * info, install, the choice of optional sidecars, the choice of features (both reviews, the update
 * and the later activation, all behind the install permission), managed containers and their lifecycle, readme and
 * documentation, each behind its App permission. The
 * settings sit behind the registered right App settings, and the single read tells the viewer in
 * `_can` whether they may open the settings and read the container log (App settings, App logs).
 * The container log itself sits behind App logs and comes as a list answer. An app reading its own
 * settings passes an identity check instead: the very user its installation created, not any
 * app-typed user under a look-alike address. A secret setting reaches a person only as its status,
 * and the app itself in plain text; the audit names the person who saved it. All of it is refused
 * to an administrator's acting app (a delegated request), which never administers apps.
 */

/** The app an administrator's delegated request acts for. */
const ACTING_APP = 'App.aa0000000000000000000001';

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

    /**
     * The choice of features: the reviews and the update take it, and the later activation has
     * its own review and run. All of them sit behind the install permission, with no permission
     * of their own.
     */
    describe('the choice of features', () => {
        const FEATURE = 'Feature.6b0eae6078459840967c35fc';
        const installer = () => test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("App", ["install"]),
        ]));
        /** Every other App right, but not install. */
        const noInstaller = () => test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("App", ["read", "task", "settings", "logs"]),
        ]));

        afterEach(() => {
            jest.restoreAllMocks();
        });

        /** Spies on every service method the choice reaches. */
        function spies() {
            const service = AppService.getInstance();
            return {
                installInfo: jest.spyOn(service, 'getInstallInfo').mockResolvedValue({ changes: [] }),
                updateInfo: jest.spyOn(service, 'getUpdateInfo').mockResolvedValue({ changes: [] }),
                update: jest.spyOn(service, 'updateApp').mockResolvedValue({ updated: true, version: '1.2.0' }),
                featureInfo: jest.spyOn(service, 'getFeatureInfo').mockResolvedValue({ changes: [], features: [] }),
                activate: jest.spyOn(service, 'activateFeatures').mockResolvedValue({ activated: [FEATURE] }),
            };
        }

        it('hands the choice to the app service with the install permission', async () => {
            const called = spies();
            const resolver = AppResolver.getInstance();
            const user = installer();

            await resolver.getInstallInfos('id.12345', user, [FEATURE]);
            await resolver.getUpdateInfos('id.12345', user, []);
            await resolver.updateApp('id.12345', user, { features: [FEATURE] });
            await resolver.updateApp('id.12345', user);
            expect(await resolver.getFeatureInfos('id.12345', user, [FEATURE])).toEqual({ changes: [], features: [] });
            expect(await resolver.activateFeatures('id.12345', user, [FEATURE])).toEqual({ activated: [FEATURE] });

            expect(called.installInfo).toHaveBeenCalledWith('id.12345', [FEATURE]);
            expect(called.updateInfo).toHaveBeenCalledWith('id.12345', []);
            expect(called.update.mock.calls).toEqual([['id.12345', { features: [FEATURE] }], ['id.12345', undefined]]);
            expect(called.featureInfo).toHaveBeenCalledWith('id.12345', [FEATURE]);
            expect(called.activate).toHaveBeenCalledWith('id.12345', [FEATURE]);
        });

        it('refuses every review and run of a choice without the install permission and never reaches the app service', async () => {
            const called = spies();
            const resolver = AppResolver.getInstance();

            for (const user of [noInstaller(), test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Special", ["all"], {fields: ["admin"]}),
            ])).withActingApp(ACTING_APP)]) {
                await expect(resolver.getInstallInfos('id.12345', user, [FEATURE])).rejects.toBeInstanceOf(PermissionError);
                await expect(resolver.getUpdateInfos('id.12345', user, [FEATURE])).rejects.toBeInstanceOf(PermissionError);
                await expect(resolver.updateApp('id.12345', user, { features: [FEATURE] })).rejects.toBeInstanceOf(PermissionError);
                await expect(resolver.getFeatureInfos('id.12345', user, [FEATURE])).rejects.toBeInstanceOf(PermissionError);
                await expect(resolver.activateFeatures('id.12345', user, [FEATURE])).rejects.toBeInstanceOf(PermissionError);
            }

            for (const spy of Object.values(called)) {
                expect(spy).not.toHaveBeenCalled();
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

    describe('choice of optional sidecars', () => {
        it('changes the choice with install permission and delegates', async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["install"]),
            ]));
            const setMock = jest.spyOn(AppService.getInstance(), 'setSidecarChoices');
            setMock.mockResolvedValue({ cloneValues: () => ({ sidecarsEnabled: { samba: true } }) } as unknown as App);

            const result = await AppResolver.getInstance().setSidecarChoices('App.6af31a73a74da51491c8f143', { samba: true }, user);

            expect(setMock).toHaveBeenCalledWith('App.6af31a73a74da51491c8f143', { samba: true });
            expect(result).toEqual({ sidecarsEnabled: { samba: true } });
        });

        it('refuses without install permission and never reaches the app service', async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["install"], {type: "disallow"}),
            ]));
            const setMock = jest.spyOn(AppService.getInstance(), 'setSidecarChoices');

            await expect(AppResolver.getInstance().setSidecarChoices('App.6af31a73a74da51491c8f143', { samba: true }, user)).rejects.toBeInstanceOf(PermissionError);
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
            const startMock = jest.spyOn(AppService.getInstance(), 'startApp');
            const stopMock = jest.spyOn(AppService.getInstance(), 'stopApp');
            const restartMock = jest.spyOn(AppService.getInstance(), 'restartApp');
            //@ts-ignore
            startMock.mockReturnValue(Promise.resolve({ cloneValues: jest.fn() }));
            //@ts-ignore
            stopMock.mockReturnValue(Promise.resolve({ cloneValues: jest.fn() }));
            //@ts-ignore
            restartMock.mockReturnValue(Promise.resolve({ cloneValues: jest.fn() }));

            await AppResolver.getInstance().startApp('id.1', user);
            await AppResolver.getInstance().stopApp('id.1', user);
            await AppResolver.getInstance().restartApp('id.1', user);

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
                await AppResolver.getInstance().startApp('id.1', user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

    describe('readme and documentation', () => {
        it('serves the docs of an app with App read and delegates', async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["read"]),
            ]));
            const found = jest.spyOn(AppService.getInstance(), 'getAppById').mockReturnValue({} as App);
            const docsMock = jest.spyOn(AppService.getInstance(), 'getAppDocs');
            docsMock.mockResolvedValue({ readme: { name: 'README.md', body: '# Hi' }, images: [] });

            const docs = await AppResolver.getInstance().getDocs('id.1', user);
            found.mockRestore();

            expect(docs.readme?.body).toBe('# Hi');
            expect(docsMock).toHaveBeenCalledWith('id.1');
        });

        it('refuses without App read and never reaches the app service', async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["read"], {type: "disallow"}),
            ]));
            const docsMock = jest.spyOn(AppService.getInstance(), 'getAppDocs');

            await expect(AppResolver.getInstance().getDocs('id.1', user)).rejects.toBeInstanceOf(PermissionError);
            expect(docsMock).not.toHaveBeenCalled();
        });

        // The other app routes answer an unknown app with 404. A 400 would read as a broken package.
        it('answers an unknown app with NotFoundError', async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["read"]),
            ]));
            const docsMock = jest.spyOn(AppService.getInstance(), 'getAppDocs');

            await expect(AppResolver.getInstance().getDocs('App.000000000000000000000000', user)).rejects.toBeInstanceOf(NotFoundError);
            expect(docsMock).not.toHaveBeenCalled();
        });
    });

    describe("an administrator's acting app", () => {
        it('refuses every app administration and never reaches the app service', async () => {
            const admin = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Special", ["all"], {fields: ["admin"]}),
            ]));
            const acting = admin.withActingApp(ACTING_APP);
            const service = AppService.getInstance();
            const spies = [
                jest.spyOn(service, 'installApp'),
                jest.spyOn(service, 'updateApp'),
                jest.spyOn(service, 'getInstallInfo'),
                jest.spyOn(service, 'uninstallApp'),
                jest.spyOn(service, 'addManagedApp'),
                jest.spyOn(service, 'startApp'),
                jest.spyOn(service, 'getApps'),
                jest.spyOn(service, 'getSettings'),
                jest.spyOn(service, 'setSettings'),
            ];
            const resolver = AppResolver.getInstance();

            await expect(resolver.installApp('id.12345', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.updateApp('id.12345', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.getInstallInfos('id.12345', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.uninstallApp('id.12345', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.addManagedApp({ image: 'img', name: 'svc' }, acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.startApp('id.1', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.getApps({ user: acting })).rejects.toBeInstanceOf(PermissionError);
            // An acting app holds no App settings right, even when the administrator acts through it.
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
     * What the viewer may do with one app (`_can` on the single read): open its settings and read
     * its container log. Both are registered App rights, handed out by hand.
     */
    describe('capabilities of one app', () => {
        const appId = () => AppService.getInstance().allApps[0]._hid.toString();
        const reader = (actions: Array<string>) => test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("App", actions),
        ]));

        it('registers App settings and App logs as rights a role editor can hand out', () => {
            AppResolver.getInstance();
            const appActions = PermissionService.getInstance().getPermissions()
                .filter((p) => p.schemaName === 'App')
                .map((p) => p.actions);
            expect(appActions).toEqual(expect.arrayContaining([['settings'], ['logs']]));
        });

        it('tells an administrator both', async () => {
            const app = await AppResolver.getInstance().getAppById(appId(), test.createUser(ContentGenerator.users.user()));
            expect(app?._can).toEqual({ settings: true, logs: true });
        });

        it('tells a reader with neither right neither', async () => {
            const app = await AppResolver.getInstance().getAppById(appId(), reader(['read']));
            expect(app?._can).toEqual({ settings: false, logs: false });
        });

        it('tells each right on its own', async () => {
            const withSettings = await AppResolver.getInstance().getAppById(appId(), reader(['read', 'settings']));
            const withLogs = await AppResolver.getInstance().getAppById(appId(), reader(['read', 'logs']));
            expect(withSettings?._can).toEqual({ settings: true, logs: false });
            expect(withLogs?._can).toEqual({ settings: false, logs: true });
        });

        it('carries nothing for an app that does not exist', async () => {
            expect(await AppResolver.getInstance().getAppById('App.000000000000000000000000', reader(['read']))).toBeUndefined();
        });
    });

    /** The container log: behind the registered right App logs, answered as a list. */
    describe('container log', () => {
        const LOGS_REFUSED = /container log of an app/;
        const LINES = [{ stream: 'stdout' as const, time: '2026-11-15T10:00:00.000000000Z', line: 'started' }];
        const appId = () => AppService.getInstance().allApps[0]._hid.toString();

        afterEach(() => {
            jest.restoreAllMocks();
        });

        it('refuses a user without App logs, whatever other App rights they hold, and never reaches the app service', async () => {
            const operator = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["read", "install", "task", "settings"]),
            ]));
            const logs = jest.spyOn(AppService.getInstance(), 'getLogs');

            await expect(AppResolver.getInstance().getLogs(appId(), { tail: 200 }, operator)).rejects.toThrow(LOGS_REFUSED);
            expect(logs).not.toHaveBeenCalled();
        });

        it('serves a holder of App logs who is no administrator, as a list answer', async () => {
            const holder = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["logs"]),
            ]));
            const logs = jest.spyOn(AppService.getInstance(), 'getLogs').mockResolvedValue(LINES);

            const answer = await AppResolver.getInstance().getLogs(appId(), { tail: 200, since: '2026-11-15T10:00:00Z' }, holder);

            expect(answer).toEqual({ data: LINES, length: 1 });
            expect(logs).toHaveBeenCalledWith(appId(), { tail: 200, since: '2026-11-15T10:00:00Z' });
        });

        it('answers an unknown app with NotFoundError', async () => {
            const logs = jest.spyOn(AppService.getInstance(), 'getLogs');

            await expect(AppResolver.getInstance().getLogs('App.000000000000000000000000', { tail: 200 }, test.createUser(ContentGenerator.users.user())))
                .rejects.toBeInstanceOf(NotFoundError);
            expect(logs).not.toHaveBeenCalled();
        });

        it("refuses an administrator's acting app", async () => {
            const admin = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Special", ["all"], {fields: ["admin"]}),
            ]));
            const logs = jest.spyOn(AppService.getInstance(), 'getLogs');

            await expect(AppResolver.getInstance().getLogs(appId(), { tail: 200 }, admin.withActingApp(ACTING_APP)))
                .rejects.toBeInstanceOf(PermissionError);
            expect(logs).not.toHaveBeenCalled();
        });
    });

    /**
     * App settings: behind the registered right App settings (an administrator holds it through the
     * administrator grant), and an app reads its own, proven by its own api key, and nothing else.
     */
    describe('settings', () => {
        const SETTINGS_REFUSED = /settings of an app/;
        /** Every other App right, but not App settings. */
        const appOperator = () => test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("App", ["read", "install", "task", "logs"]),
        ]));
        /** App settings and nothing else, and no administrator. */
        const settingsHolder = () => test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("App", ["settings"]),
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

        it('refuses a user without App settings, whatever other App rights they hold', async () => {
            const { app } = appWithSettings({});
            const id = app._hid.toString();
            const resolver = AppResolver.getInstance();

            await expect(resolver.getSettings(id, appOperator())).rejects.toThrow(SETTINGS_REFUSED);
            await expect(resolver.setSettings(id, { values: {} }, appOperator())).rejects.toThrow(SETTINGS_REFUSED);
        });

        it('serves and saves the settings for a holder of App settings who is no administrator', async () => {
            const { app } = appWithSettings({ url: 'http://pdf:3000' });
            const id = app._hid.toString();
            const setSettings = jest.spyOn(AppService.getInstance(), 'setSettings').mockResolvedValue({ schema: {}, values: { url: 'http://saved:3000' } });

            const holder = settingsHolder();
            const view = await AppResolver.getInstance().getSettings(id, holder);
            const saved = await AppResolver.getInstance().setSettings(id, { values: { url: 'http://saved:3000' } }, holder);

            expect(view.values).toEqual({ url: 'http://pdf:3000' });
            expect(saved.values).toEqual({ url: 'http://saved:3000' });
            expect(setSettings).toHaveBeenCalledWith(id, { values: { url: 'http://saved:3000' } }, holder._hid.toString());
            setSettings.mockRestore();
        });

        describe('secret settings', () => {
            const secrets = useMemorySecrets();

            it('shows a person only the status of a secret, and gives the app its own value', async () => {
                const record = { ...ConfigurationGenerator.apps.app(), managed: true };
                const settingsSchema = declaredSettingsSchema({ fields: { password: { fieldType: 'secret', optional: true } } }, new AppSchema().build(record));
                const app = new AppSchema().build({ ...record, installed: true, settingsSchema });
                AppService.getInstance().allApps.push(app);
                added.push(app);
                const appUser = addUser(`${app.name}@herp.app`);
                const other = appWithSettings({ url: 'http://b:3000' });
                jest.spyOn(ConfigurationDAO.getInstance(), 'set').mockImplementation(async (data: IValues) => {
                    stored = [...stored.filter((document) => document.app !== data.app), data];
                });
                const id = app._hid.toString();
                const holder = settingsHolder();

                const saved = await AppResolver.getInstance().setSettings(id, { values: { password: { $secret: 'set', value: 'hunter2' } } }, holder);
                const read = await AppResolver.getInstance().getSettings(id, admin());

                expect(saved.values).toEqual({ password: { $secretStatus: 'set' } });
                expect(read.values).toEqual({ password: { $secretStatus: 'set' } });
                expect(JSON.stringify([saved, read, stored])).not.toContain('hunter2');
                expect(secrets().logged.map((entry) => entry.message).join('\n')).toContain(`was set by ${holder._hid.toString()}.`);
                expect(await AppResolver.getInstance().getOwnSettings(appUser, { kind: 'apiKey' })).toEqual({ values: { password: 'hunter2' } });
                expect(JSON.stringify(await AppResolver.getInstance().getOwnSettings(other.user, { kind: 'apiKey' }))).not.toContain('hunter2');
                expect(await AppResolver.getInstance().getOwnSettings(admin(), { kind: 'apiKey' })).toEqual({ refused: 'identity' });
            });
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
