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
            registerMicroserviceMock.mockReturnValue(Promise.resolve({getValuesSave: jest.fn()}));

            // Act
            await MicroserviceResolver.getInstance().registerMicroservice(
                {
                    type: 'microservice',
                    bundle: 'test',
                    host: 'http://127.0.0.1:5000/',
                    name: 'testService',
                    label: 'Test Service',
                    version: '1',
                    installationChecksum: '',
                    installed: false,
                    endpoints: [
                        {
                            path: "/home",
                        }
                    ]
                },
                user,
            );

            // Assert
            expect(registerMicroserviceMock).toBeCalledTimes(1);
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
            expect(installMicroserviceMock).toBeCalledTimes(1);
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
});
