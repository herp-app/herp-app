import Axios from 'axios';
import * as _ from 'lodash';
import ConfigurationGenerator from '../../../test/ConfigurationGenerator.js';
import TestSetup from '../../../test/TestSetup.js';
import ServiceError from './ServiceError.js';
import UserService from '../user/UserService.js';
import Microservice, { IMicroservice } from './Microservice.js';
import MicroserviceService, { IMicroserviceInstallation } from './MicroserviceService.js';
import ContentGenerator from '../../../test/ContentGenerator.js';

// @ts-ignore
MicroserviceService.getInstance = jest.fn().mockImplementation(() => {
    return new MicroserviceService();
});

describe('Microservice Service Tests', () => {
    const test = new TestSetup();

    const microservice1: IMicroservice = ConfigurationGenerator.microservices.microservice();
    const microservice2: IMicroservice = {
        ...ConfigurationGenerator.microservices.microservice(),
        host: '127.0.0.1:9002',
        version: 'v2.0.2.1.04.14-Pandemic-Edition',
        installed: true,
    };

    beforeAll(async () => {
        test.addConfiguration(microservice1);
        test.addConfiguration(microservice2);
        await test.beforeAll();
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
        expect(MicroserviceService.getInstance()).toBeInstanceOf(MicroserviceService);
    });

    it('should load all microservices', async () => {
        // Arrange
        const microserviceService = MicroserviceService.getInstance();

        // Act
        await microserviceService.init();

        // Assert
        expect(microserviceService.getMicroservices().data).toHaveLength(2);
        expect(microserviceService.getMicroservices().data[0]).toBeInstanceOf(Microservice);
        expect(microserviceService.getMicroservices().data[0].name).toEqual(microservice1.name);
    });

    it('should load all microservices and update configs without miss the _hid', async () => {
        // Arrange
        let myMicroservice = [_.cloneDeep(microservice1), _.cloneDeep(microservice2)];
        delete myMicroservice[0]._hid;
        delete myMicroservice[1]._hid;

        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => myMicroservice);
        const microserviceService = MicroserviceService.getInstance();

        // Act
        await microserviceService.init();

        // Assert
        expect(microserviceService.getMicroservices().data).toHaveLength(2);
        expect(microserviceService.getMicroservices().data[0]).toBeInstanceOf(Microservice);
        expect(microserviceService.getMicroservices().data[0].label).toEqual(microservice1.label);
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(2);
    });

    it('should register a new microservice', async () => {
        // Arrange
        const microserviceService = MicroserviceService.getInstance();
        await microserviceService.init();

        test.mocks.ConfigurationDAO.set.mockClear();

        const mockMicroservice: IMicroservice = {
            _hid: 'Microservice.5e464570b8bb5fe826741111',
            label: 'New Microservice',
            name: 'new Microservice',
            type: 'microservice',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            host: '127.0.0.1:1111',
            version: 'v1',
            endpoints: [
                {
                    path: "/home",
                }
            ]
        };

        // Act
        await microserviceService.registerMicroservice(mockMicroservice);

        // Assert
        expect(test.mocks.ConfigurationDAO.set).toBeCalledTimes(1);
    });

    it('should fail on register a existing microservice', async () => {
        // Arrange
        const microserviceService = MicroserviceService.getInstance();
        await microserviceService.init();

        const mockMicroservice: IMicroservice = {
            ...microservice1,
            label: 'Microservice Foo',
            host: '127.0.0.1:9001',
            version: 'v1',
        };

        // Act + Assert
        await expect(microserviceService.registerMicroservice(mockMicroservice)).rejects.toThrowError(
            `The microservice ${microservice1.name} can not be created. The microservice already exists.`,
        );
    });

    describe('install microservice', () => {
        const mockResponse: IMicroserviceInstallation = {
            configurations: [],
            permissions: [],
        };
        const axiosGetMock = jest.spyOn(Axios, 'get').mockImplementation(async (host) => {
            return { data: mockResponse };
        });
        const axiosPostMock = jest.spyOn(Axios, 'post').mockImplementation(async () => null);

        beforeEach(async () => {
            test.spy(UserService.getInstance(), 'createRole').mockImplementation(() => null);
            test.spy(UserService.getInstance(), 'createUser').mockImplementation(() => null);
        });

        afterEach(() => {
            axiosGetMock.mockClear();
            axiosPostMock.mockClear();
        });

        beforeAll(async () => {
            await MicroserviceService.getInstance().init();
            const mockMicroservice: IMicroservice = {
                _hid: 'Microservice.5e464570b8bb5fe826741111',
                label: 'New Microservice',
                name: 'new Microservice',
                type: 'microservice',
                bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                host: '127.0.0.1:1111',
                version: 'v1',
                endpoints: [
                    {
                        path: "/home",
                    }
                ]
            };
            await MicroserviceService.getInstance().registerMicroservice(mockMicroservice);
        });

        it('should get install info for a microservice', async () => {
            // Arrange
            const microserviceService = MicroserviceService.getInstance();
            await microserviceService.init();
            // Act
            const installInfo = await microserviceService.getInstallInfo(microservice1._hid.toString());

            // Assert
            expect(installInfo).toStrictEqual(mockResponse);
            expect(axiosGetMock).toBeCalledTimes(1);
        });

        it('should install a microservice', async () => {
            const microserviceService = MicroserviceService.getInstance();
            await microserviceService.init();
            // Act
            await microserviceService.getInstallInfo(microservice1._hid.toString());
            axiosGetMock.mockClear();

            const installInfo = await microserviceService.installMicroservice(microservice1._hid.toString());

            // Assert
            expect(installInfo).toMatchObject({
                installed: true,
            });
            expect(axiosGetMock).toBeCalledTimes(1);
            expect(axiosPostMock).toBeCalledTimes(1);
            expect(test.mocks.UserService.createUser).toBeCalledTimes(1);
        });

        it('should fail install a microservice because of missing registration', async () => {
            const microserviceService = MicroserviceService.getInstance();
            await microserviceService.init();
            const promise = microserviceService.installMicroservice('Microservice.222222222222222222222222');

            expect(promise).rejects.toThrowError('This microservice is not yet registered.');
        });

        it('should fail install a microservice because of changed install configuration', async () => {
            const microserviceConfiguration = _.cloneDeep(mockResponse);
            microserviceConfiguration.permissions = [ContentGenerator.users.permission("Changed", ["all"]), ];
            axiosGetMock.mockImplementationOnce(async () => ({
                data: microserviceConfiguration,
            }));
            const microserviceService = MicroserviceService.getInstance();
            await microserviceService.init();
            // Act
            await microserviceService.getInstallInfo(microservice1._hid.toString());
            
            expect.assertions(2);

            try {
                await microserviceService.installMicroservice(microservice1._hid.toString());
            } catch (e) {
                expect(e).toBeInstanceOf(ServiceError);
                expect(e.message).toBe('The installation configuration is not the same transmitted via getInstallInfo');
            }
        });
    });
});
