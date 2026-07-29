import { jest } from '@jest/globals';
import MicroserviceResolver from './MicroserviceResolver.js';
import TestSetup from '../../test/TestSetup.js';
import ContentGenerator from '../../test/ContentGenerator.js';
import ConfigurationGenerator from '../../test/ConfigurationGenerator.js';
import PermissionError from '../system/permissions/PermissionError.js';
import MongoAdapter from '../adapters/MongoAdapter.js';
import MicroserviceService from '../system/microservices/MicroserviceService.js';

describe('Test MicroserviceResolver', () => {
    const test = new TestSetup();

    beforeAll(async () => {
        test.addConfiguration(ContentGenerator.users.user());
        const microservice1 = test.addConfiguration(ConfigurationGenerator.microservices.microservice());
        const microservice2 = test.addConfiguration(ConfigurationGenerator.microservices.microservice());
        await test.beforeAll();
        await MicroserviceService.getInstance().init();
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
        expect(MicroserviceResolver.getInstance()).toBeInstanceOf(MicroserviceResolver);
    });

    describe('get registered microservice list', () => {
        it('should get all microservices with permission', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Microservice", ["read"]),
            ]));
            // Act
            const microserviceList = await MicroserviceResolver.getInstance().getMicroservices({user});

            // Assert
            expect(microserviceList.length).toBeGreaterThan(0);
        });

        it('should get no microservices without permission', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Microservice", ["read"], {type: "disallow"}),
            ]));

            // Act + Assert
            expect.assertions(1);
            try {
                await MicroserviceResolver.getInstance().getMicroservices({user});
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

    describe('register microservices', () => {
        it('should register a new microservices', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Microservice", ["read"], {type: "disallow"}),
            ]));
            const registerMicroserviceMock = jest.spyOn(MicroserviceService.getInstance(), 'registerMicroservice');
            //@ts-ignore
            registerMicroserviceMock.mockReturnValue(Promise.resolve({cloneValues: jest.fn()}));

            // Act
            await MicroserviceResolver.getInstance().registerMicroservice(
                {
                    type: 'microservice',
                    bundle: 'test',
                    host: 'http://127.0.0.1:5000/',
                    port: 5000,
                    name: 'testService',
                    label: 'Test Service',
                    version: '1',
                    installationChecksum: '',
                    installed: false,
                    endpoints: [
                    ]
                },
                user,
            );

            // Assert
            expect(registerMicroserviceMock).toHaveBeenCalledTimes(1);
        });
    });

    describe('install info of microservices', () => {
        it('should get install info of a microservices with permission', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Microservice", ["all"]),
            ]));
            const getInstallInfoMock = jest.spyOn(MicroserviceService.getInstance(), 'getInstallInfo');
            getInstallInfoMock.mockReturnValue(null);

            // Act
            const microservice = await MicroserviceResolver.getInstance().getInstallInfos('id.12345', user);

            expect(microservice).toBeDefined();
        });

        it('should not get install info of a microservices without permission', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Microservice", ["read"], {type: "disallow"}),
            ]));

            // Act + Assert
            expect.assertions(1);
            try {

                await MicroserviceResolver.getInstance().getInstallInfos('id.12345', user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

    describe('install microservice', () => {
        it('should install a microservice with permissions', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Microservice", ["all"]),
            ]));

            const installMicroserviceMock = jest.spyOn(MicroserviceService.getInstance(), 'installMicroservice');
            installMicroserviceMock.mockReturnValue(null);

            // Act
            await MicroserviceResolver.getInstance().installMicroservice('id.12345', user);

            // Assert
            expect(installMicroserviceMock).toHaveBeenCalledTimes(1);
        });

        it('should not install a microservice without permissions', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Microservice", ["all"]),
                ContentGenerator.users.permission("Microservice", ["install"], {type: "disallow"}),
            ]));

            // Act + Assert
            expect.assertions(1);
            try {

                await MicroserviceResolver.getInstance().installMicroservice('id.12345', user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

    describe('managed containers', () => {
        it('adds a managed service with install permission and delegates', async () => {
            // Arrange
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Microservice", ["install"]),
            ]));
            const addMock = jest.spyOn(MicroserviceService.getInstance(), 'addManagedService');
            addMock.mockReturnValue(Promise.resolve({ containerId: 'c1', alias: 'svc', status: 'running' }));

            // Act
            const result = await MicroserviceResolver.getInstance().addManagedService({ image: 'img', name: 'svc' }, user);

            // Assert
            expect(addMock).toHaveBeenCalledTimes(1);
            expect(result).toMatchObject({ alias: 'svc', containerId: 'c1' });
        });

        it('refuses to add a managed service without install permission', async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Microservice", ["install"], {type: "disallow"}),
            ]));

            expect.assertions(1);
            try {
                await MicroserviceResolver.getInstance().addManagedService({ image: 'img', name: 'svc' }, user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });

        it('drives start/stop/restart with task permission and delegates', async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Microservice", ["task"]),
            ]));
            const startMock = jest.spyOn(MicroserviceService.getInstance(), 'startService');
            const stopMock = jest.spyOn(MicroserviceService.getInstance(), 'stopService');
            const restartMock = jest.spyOn(MicroserviceService.getInstance(), 'restartService');
            //@ts-ignore
            startMock.mockReturnValue(Promise.resolve({ cloneValues: jest.fn() }));
            //@ts-ignore
            stopMock.mockReturnValue(Promise.resolve({ cloneValues: jest.fn() }));
            //@ts-ignore
            restartMock.mockReturnValue(Promise.resolve({ cloneValues: jest.fn() }));

            await MicroserviceResolver.getInstance().startService('id.1', user);
            await MicroserviceResolver.getInstance().stopService('id.1', user);
            await MicroserviceResolver.getInstance().restartService('id.1', user);

            expect(startMock).toHaveBeenCalledTimes(1);
            expect(stopMock).toHaveBeenCalledTimes(1);
            expect(restartMock).toHaveBeenCalledTimes(1);
        });

        it('refuses lifecycle control without task permission', async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Microservice", ["task"], {type: "disallow"}),
            ]));

            expect.assertions(1);
            try {
                await MicroserviceResolver.getInstance().startService('id.1', user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });
});
