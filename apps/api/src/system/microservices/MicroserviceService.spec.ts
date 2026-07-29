import { jest } from '@jest/globals';
import Axios from 'axios';
import _ from 'lodash';
import ConfigurationGenerator from '../../../test/ConfigurationGenerator.js';
import TestSetup from '../../../test/TestSetup.js';
import ServiceError from './ServiceError.js';
import UserService from '../user/UserService.js';
import Microservice, { type IMicroservice } from './Microservice.js';
import MicroserviceService, { type IMicroserviceInstallation } from './MicroserviceService.js';
import ContentGenerator from '../../../test/ContentGenerator.js';
import ContainerRuntimeService from './runtime/ContainerRuntimeService.js';
import FakeContainerRuntime from './runtime/FakeContainerRuntime.js';
import NoneContainerRuntime from './runtime/NoneContainerRuntime.js';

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
            port: 1111,
            version: 'v1',
            endpoints: [
            ]
        };

        // Act
        await microserviceService.registerMicroservice(mockMicroservice);

        // Assert
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(1);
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
        await expect(microserviceService.registerMicroservice(mockMicroservice)).rejects.toThrow(
            `The microservice ${microservice1.name} can not be created. The microservice already exists.`,
        );
    });

    describe('managed containers', () => {
        let runtime: FakeContainerRuntime;

        beforeEach(() => {
            runtime = new FakeContainerRuntime();
            ContainerRuntimeService.getInstance().setRuntime(runtime);
        });

        afterEach(() => {
            ContainerRuntimeService.getInstance().setRuntime(undefined);
            ContainerRuntimeService.getInstance().setHostReachable(undefined);
        });

        const registration = (host: string): IMicroservice => ({
            _hid: 'Microservice.5e464570b8bb5fe826742222',
            label: 'Shipping',
            name: 'shipping-svc',
            type: 'microservice',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            host,
            port: 6100,
            version: 'v1',
            endpoints: [],
        });

        it('pulls the image and runs the container, tracked as pending until registration', async () => {
            const service = MicroserviceService.getInstance();
            const result = await service.addManagedService({ image: 'ghcr.io/acme/shipping:1.0.0', name: 'shipping-svc' });

            expect(runtime.pulled).toEqual(['ghcr.io/acme/shipping:1.0.0']);
            expect(runtime.calls.map((call) => call.op)).toContain('run');
            expect(result).toMatchObject({ alias: 'shipping-svc', status: 'running', containerId: 'fake-container-1' });
            // Production topology: reachable by alias, no host port published.
            expect(runtime.getContainer('fake-container-1')?.spec.env).toEqual({ HERP_SERVICE_HOST: 'shipping-svc' });
            expect(runtime.getContainer('fake-container-1')?.spec.ports).toBeUndefined();
            // No Microservice record yet — that materializes on self-registration.
            expect(service.getMicroservices().data.find((microservice) => microservice.host === 'shipping-svc')).toBeUndefined();
        });

        it('publishes the port and self-registers localhost in host-reachable (dev) mode', async () => {
            ContainerRuntimeService.getInstance().setHostReachable(true);
            const service = MicroserviceService.getInstance();

            const { containerId } = await service.addManagedService({ image: 'ghcr.io/acme/shipping:1.0.0', name: 'shipping-svc' });

            // Dev topology: publish the container port to the host and report localhost.
            expect(runtime.getContainer(containerId)?.spec.env).toEqual({ HERP_SERVICE_HOST: 'localhost' });
            expect(runtime.getContainer(containerId)?.spec.ports).toEqual([{ host: 6100, container: 6100 }]);

            // The service self-registers localhost:6100 — correlate by host:port and attach the ledger.
            const registered = await service.registerMicroservice({ ...registration('localhost'), port: 6100 });
            expect(registered.managed).toBe(true);
            expect(registered.containerId).toBe(containerId);
        });

        it('attaches the container ledger when the managed container self-registers', async () => {
            const service = MicroserviceService.getInstance();
            const { containerId } = await service.addManagedService({ image: 'ghcr.io/acme/shipping:1.0.0', name: 'shipping-svc', pullSource: 'ghcr.io' });

            const registered = await service.registerMicroservice(registration('shipping-svc'));

            expect(registered.managed).toBe(true);
            expect(registered.containerId).toBe(containerId);
            expect(registered.image).toBe('ghcr.io/acme/shipping:1.0.0');
            expect(registered.pullSource).toBe('ghcr.io');
        });

        it('leaves an external self-registered service unmanaged', async () => {
            const service = MicroserviceService.getInstance();
            const registered = await service.registerMicroservice(registration('127.0.0.1:6100'));

            expect(registered.managed).toBe(false);
            expect(registered.containerId).toBeUndefined();
        });

        it('starts, stops and restarts a managed container and persists the status', async () => {
            const service = MicroserviceService.getInstance();
            await service.addManagedService({ image: 'ghcr.io/acme/shipping:1.0.0', name: 'shipping-svc' });
            const registered = await service.registerMicroservice(registration('shipping-svc'));
            const id = registered._hid.toString();

            const stopped = await service.stopService(id);
            expect(runtime.calls.map((call) => call.op)).toContain('stop');
            expect(stopped.containerStatus).toBe('exited');

            const started = await service.startService(id);
            expect(started.containerStatus).toBe('running');

            const restarted = await service.restartService(id);
            expect(restarted.containerStatus).toBe('running');
        });

        it('refuses lifecycle control on a non-managed service', async () => {
            const service = MicroserviceService.getInstance();
            const registered = await service.registerMicroservice(registration('127.0.0.1:6100'));
            await expect(service.startService(registered._hid.toString())).rejects.toBeInstanceOf(ServiceError);
        });

        it('refuses to add a managed service when the runtime is unavailable', async () => {
            ContainerRuntimeService.getInstance().setRuntime(new NoneContainerRuntime());
            const service = MicroserviceService.getInstance();
            await expect(service.addManagedService({ image: 'x', name: 'y' })).rejects.toMatchObject({ status: 'runtimeUnavailable' });
        });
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
                port: 1111,
                version: 'v1',
                endpoints: [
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
            expect(axiosGetMock).toHaveBeenCalledTimes(1);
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
            expect(axiosGetMock).toHaveBeenCalledTimes(1);
            expect(axiosPostMock).toHaveBeenCalledTimes(1);
            expect(test.mocks.UserService.createUser).toHaveBeenCalledTimes(1);
        });

        it('should fail install a microservice because of missing registration', async () => {
            const microserviceService = MicroserviceService.getInstance();
            await microserviceService.init();
            const promise = microserviceService.installMicroservice('Microservice.222222222222222222222222');

            expect(promise).rejects.toThrow('This microservice is not yet registered.');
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
