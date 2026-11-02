import { jest } from '@jest/globals';
import AppResolver from './AppResolver.js';
import TestSetup from '../../test/TestSetup.js';
import ContentGenerator from '../../test/ContentGenerator.js';
import ConfigurationGenerator from '../../test/ConfigurationGenerator.js';
import PermissionError from '../system/permissions/PermissionError.js';
import MongoAdapter from '../adapters/MongoAdapter.js';
import AppService from '../system/apps/AppService.js';
import AppSchema from '../system/apps/model/AppSchema.js';

/**
 * @file Spec of the app provider's gates: list/install/task permissions and the slim registration
 * answer.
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
});
