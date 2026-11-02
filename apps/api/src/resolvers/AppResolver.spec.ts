import { jest } from '@jest/globals';
import AppResolver from './AppResolver.js';
import TestSetup from '../../test/TestSetup.js';
import ContentGenerator from '../../test/ContentGenerator.js';
import ConfigurationGenerator from '../../test/ConfigurationGenerator.js';
import PermissionError from '../system/permissions/PermissionError.js';
import MongoAdapter from '../adapters/MongoAdapter.js';
import AppService from '../system/apps/AppService.js';

/**
 * @file Specs of the app resolver: the app list, registration, install info, install, managed
 * containers and their lifecycle, each behind its App permission — refused to an administrator's
 * acting app (a delegated request), which never administers apps.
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
        it('should register a new apps', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("App", ["read"], {type: "disallow"}),
            ]));
            const registerAppMock = jest.spyOn(AppService.getInstance(), 'registerApp');
            //@ts-ignore
            registerAppMock.mockReturnValue(Promise.resolve({cloneValues: jest.fn()}));

            // Act
            await AppResolver.getInstance().registerApp(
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
            ];
            const resolver = AppResolver.getInstance();

            await expect(resolver.installApp('id.12345', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.updateApp('id.12345', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.getInstallInfos('id.12345', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.uninstallService('id.12345', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.addManagedApp({ image: 'img', name: 'svc' }, acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.startService('id.1', acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.getApps({ user: acting })).rejects.toBeInstanceOf(PermissionError);

            for (const spy of spies) {
                expect(spy).not.toHaveBeenCalled();
            }
            // The administrator themself still reads the app list.
            const own = await resolver.getApps({ user: admin });
            expect(own.length).toBeGreaterThan(0);
        });
    });
});
