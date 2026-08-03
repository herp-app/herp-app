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

    // A service registers on every start. Answering that with "already exists" — as this did until
    // the update path was built — meant a restarted or updated container could never write its new
    // version, endpoints or address anywhere.
    it('refreshes an existing microservice instead of refusing the registration', async () => {
        // Arrange
        const microserviceService = MicroserviceService.getInstance();
        await microserviceService.init();

        const mockMicroservice: IMicroservice = {
            ...microservice1,
            label: 'Microservice Foo',
            host: '127.0.0.1:9001',
            port: 9001,
            version: '1.1.0',
        };

        // Act
        const refreshed = await microserviceService.registerMicroservice(mockMicroservice);

        // Assert
        expect(refreshed.values.version).toBe('1.1.0');
        expect(refreshed.values.label).toBe('Microservice Foo');
        expect(refreshed.values.host).toBe('127.0.0.1:9001');
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalled();
    });


    it('keeps what the operator decided when refreshing', async () => {
        // Arrange
        const microserviceService = MicroserviceService.getInstance();
        await microserviceService.init();

        const installed = microserviceService.getMicroservices().data
            .find((entry) => entry.name === microservice1.name)!;
        // Simulate a service that has been through an installation.
        installed.values.installed = true;
        installed.values.installationChecksum = 'checksum-of-the-approved-manifest';

        // Act — the service registers again and, being a service, may not claim either field.
        const refreshed = await microserviceService.registerMicroservice({
            ...microservice1,
            version: '1.1.0',
            installed: false,
            installationChecksum: 'forged',
        } as IMicroservice);

        // Assert
        expect(refreshed.values.installed).toBe(true);
        expect(refreshed.values.installationChecksum).toBe('checksum-of-the-approved-manifest');
        expect(refreshed.values.version).toBe('1.1.0');
    });


    // Three routes lead to a pending update and the caller should not have to care which.
    it('reports a pending update when the running version is ahead of the configuration', async () => {
        // Arrange
        const microserviceService = MicroserviceService.getInstance();
        await microserviceService.init();

        const serviceHid = String(microservice1._hid);
        const installed = microserviceService.getMicroservices().data
            .find((entry) => entry.name === microservice1.name)!;
        installed.values.installedVersion = '1.0.0';

        // Nothing pending while the two agree.
        installed.values.version = '1.0.0';
        expect(microserviceService.getPendingUpdate(serviceHid)).toBeUndefined();

        // Act — the container was swapped and registered a newer version.
        installed.values.version = '1.1.0';

        // Assert
        expect(microserviceService.getPendingUpdate(serviceHid)).toMatchObject({ version: '1.1.0' });
    });


    // The bookkeeping of which address a candidate was started on lives in memory, the container
    // does not. After an api restart the registration must still not be mistaken for a refresh.
    it('recognises a candidate from the version alone, without prior bookkeeping', async () => {
        // Arrange
        const microserviceService = MicroserviceService.getInstance();
        await microserviceService.init();

        const serviceHid = String(microservice1._hid);
        const read = () => microserviceService.getMicroservices().data
            .find((entry) => entry.name === microservice1.name)!.values;
        read().installedVersion = '1.0.0';
        read().version = '1.0.0';
        const before = { ...read() };

        // Act — no expectCandidateRegistration call: the core has forgotten it started this.
        await microserviceService.registerMicroservice({
            ...microservice1,
            host: 'somewhere-else',
            port: 6101,
            version: '1.1.0',
        } as IMicroservice);

        // Assert
        expect(microserviceService.getCandidate(serviceHid)).toMatchObject({ version: '1.1.0' });
        expect(read().host).toBe(before.host);
        expect(read().version).toBe('1.0.0');
    });


    // A candidate is a second container of an installed service, started to inspect its update. The
    // running service must keep its address — routing to the candidate would take it offline.
    it('records a candidate without touching the installed record', async () => {
        // Arrange
        const microserviceService = MicroserviceService.getInstance();
        await microserviceService.init();

        const serviceHid = String(microservice1._hid);
        const read = () => microserviceService.getMicroservices().data
            .find((entry) => entry.name === microservice1.name)!.values;
        const before = { ...read() };

        microserviceService.expectCandidateRegistration(
            serviceHid,
            { host: 'shipping-candidate', port: 6101 },
            { image: 'registry.his/herp/shipping:dev', containerId: 'container-2', alias: 'shipping-candidate' },
        );

        // Act
        await microserviceService.registerMicroservice({
            ...microservice1,
            host: 'shipping-candidate',
            port: 6101,
            version: '1.1.0',
        } as IMicroservice);

        // Assert
        const candidate = microserviceService.getCandidate(serviceHid);
        expect(candidate).toMatchObject({ version: '1.1.0', host: 'shipping-candidate', port: 6101 });

        const after = read();
        expect(after.host).toBe(before.host);
        expect(after.port).toBe(before.port);
        expect(after.version).toBe(before.version);
    });

    // Pulling a moving tag is how an operator asks whether there is an update, and the common answer
    // is "you already have this". Reporting that as pending would walk the whole update flow and,
    // worse, write a version the migrations never ran for.
    it('does not report a candidate that turned out to be the installed version', async () => {
        // Arrange
        const microserviceService = MicroserviceService.getInstance();
        await microserviceService.init();

        const serviceHid = String(microservice1._hid);
        const read = () => microserviceService.getMicroservices().data
            .find((entry) => entry.name === microservice1.name)!.values;
        read().installedVersion = '1.0.0';
        read().version = '1.0.0';

        microserviceService.expectCandidateRegistration(
            serviceHid,
            { host: 'shipping-candidate', port: 6101 },
            { image: 'registry.his/herp/shipping:dev', containerId: 'container-2', alias: 'shipping-candidate' },
        );

        // Act — the pulled image is the same build that is already running.
        await microserviceService.registerMicroservice({
            ...microservice1,
            host: 'shipping-candidate',
            port: 6101,
            version: '1.0.0',
        } as IMicroservice);

        // Assert — booked, so it can be cleaned up, but not offered as an update.
        expect(microserviceService.getCandidate(serviceHid)).toMatchObject({ version: '1.0.0' });
        expect(microserviceService.getPendingUpdate(serviceHid)).toBeUndefined();
    });


    // A service installed before `installedVersion` existed carries none. Treating that as "nothing
    // installed" would make the migration range start nowhere, and every migration up to the new
    // version would be skipped while the record claims to be at it.
    it('falls back to the reported version when the configuration never recorded one', async () => {
        // Arrange
        const microserviceService = MicroserviceService.getInstance();
        await microserviceService.init();

        const serviceHid = String(microservice1._hid);
        const read = () => microserviceService.getMicroservices().data
            .find((entry) => entry.name === microservice1.name)!.values;
        delete read().installedVersion;
        read().installed = true;
        read().version = '1.0.0';

        microserviceService.expectCandidateRegistration(
            serviceHid,
            { host: 'shipping-candidate', port: 6101 },
            { image: 'registry.his/herp/shipping:dev', containerId: 'container-2', alias: 'shipping-candidate' },
        );

        // Act — same version as the record: without the fallback this would look like an update.
        await microserviceService.registerMicroservice({
            ...microservice1,
            host: 'shipping-candidate',
            port: 6101,
            version: '1.0.0',
        } as IMicroservice);

        // Assert
        expect(microserviceService.getPendingUpdate(serviceHid)).toBeUndefined();
    });


    // A candidate booked from the version alone is a record, not a container: the new code is already
    // what is running. Mistaking it for one sends the update into a container swap it cannot perform
    // — and the swap is the last step, so the migrations have already run by the time it fails.
    it('has nothing to stop for a candidate the core did not start', async () => {
        // Arrange
        const microserviceService = MicroserviceService.getInstance();
        await microserviceService.init();

        const serviceHid = String(microservice1._hid);
        const read = () => microserviceService.getMicroservices().data
            .find((entry) => entry.name === microservice1.name)!.values;
        read().installedVersion = '1.0.0';
        read().version = '1.0.0';

        await microserviceService.registerMicroservice({
            ...microservice1,
            version: '1.1.0',
        } as IMicroservice);
        expect(microserviceService.getCandidate(serviceHid)).toMatchObject({ version: '1.1.0', containerId: '' });

        // Act
        const stopped = await microserviceService.stopUpdateCandidate(serviceHid);

        // Assert — the candidate survives, so the update stays reachable.
        expect(stopped).toBe(false);
        expect(microserviceService.getCandidate(serviceHid)).toMatchObject({ version: '1.1.0' });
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

        it('pulls the image and starts the container as a background provisioning', async () => {
            const service = MicroserviceService.getInstance();
            const { provisioningId, alias } = service.addManagedService({ image: 'ghcr.io/acme/shipping:1.0.0', name: 'shipping-svc' });
            await service.awaitProvisioning(provisioningId);

            expect(alias).toBe('shipping-svc');
            expect(runtime.pulled).toEqual(['ghcr.io/acme/shipping:1.0.0']);
            expect(runtime.calls.map((call) => call.op)).toContain('run');

            const provisioning = await service.getProvisioning(provisioningId);
            expect(provisioning?.steps.map((step) => [step.key, step.status])).toEqual([
                ['pull', 'done'],
                ['run', 'done'],
                ['register', 'running'],
            ]);
            expect(provisioning?.overall).toBe('running');
            // Production topology: reachable by alias, no host port published.
            expect(runtime.getContainer(provisioning!.containerId!)?.spec.env).toEqual({ HERP_SERVICE_HOST: 'shipping-svc' });
            expect(runtime.getContainer(provisioning!.containerId!)?.spec.ports).toBeUndefined();
            // No Microservice record yet — that materializes on self-registration.
            expect(service.getMicroservices().data.find((microservice) => microservice.host === 'shipping-svc')).toBeUndefined();
        });

        it('bind-mounts a persistent host config folder into the container', async () => {
            const service = MicroserviceService.getInstance();
            const { provisioningId } = service.addManagedService({ image: 'ghcr.io/acme/shipping:1.0.0', name: 'shipping-svc' });
            await service.awaitProvisioning(provisioningId);

            const provisioning = await service.getProvisioning(provisioningId);
            const mount = runtime.getContainer(provisioning!.containerId!)?.spec.configMount;
            expect(mount?.containerPath).toBe('/app/configuration');
            expect(mount?.hostPath.endsWith('/shipping-svc/configuration')).toBe(true);
        });

        it('derives the container alias from the image when no name is given', async () => {
            const service = MicroserviceService.getInstance();
            const { provisioningId, alias } = service.addManagedService({ image: 'ghcr.io/acme/shipping:1.0.0' });
            await service.awaitProvisioning(provisioningId);

            expect(alias).toBe('shipping');
            const provisioning = await service.getProvisioning(provisioningId);
            expect(runtime.getContainer(provisioning!.containerId!)?.spec.env).toEqual({ HERP_SERVICE_HOST: 'shipping' });
        });

        it('publishes the port and self-registers localhost in host-reachable (dev) mode', async () => {
            ContainerRuntimeService.getInstance().setHostReachable(true);
            const service = MicroserviceService.getInstance();

            const { provisioningId } = service.addManagedService({ image: 'ghcr.io/acme/shipping:1.0.0', name: 'shipping-svc' });
            await service.awaitProvisioning(provisioningId);
            const provisioning = await service.getProvisioning(provisioningId);
            const containerId = provisioning!.containerId!;

            // Dev topology: publish the container port to the host, report localhost, and point the
            // service's connector back at the host-run api via host.docker.internal.
            expect(runtime.getContainer(containerId)?.spec.env).toMatchObject({
                HERP_SERVICE_HOST: 'localhost',
                HERP_API_HOST: 'http://host.docker.internal',
            });
            expect(runtime.getContainer(containerId)?.spec.ports).toEqual([{ host: 6100, container: 6100 }]);

            // The service self-registers localhost:6100 — correlate by host:port and attach the ledger.
            const registered = await service.registerMicroservice({ ...registration('localhost'), port: 6100 });
            expect(registered.managed).toBe(true);
            expect(registered.containerId).toBe(containerId);
        });

        it('attaches the container ledger when the managed container self-registers', async () => {
            const service = MicroserviceService.getInstance();
            const { provisioningId } = service.addManagedService({ image: 'ghcr.io/acme/shipping:1.0.0', name: 'shipping-svc', pullSource: 'ghcr.io' });
            await service.awaitProvisioning(provisioningId);
            const provisioning = await service.getProvisioning(provisioningId);

            const registered = await service.registerMicroservice(registration('shipping-svc'));

            expect(registered.managed).toBe(true);
            expect(registered.containerId).toBe(provisioning!.containerId);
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
            const { provisioningId } = service.addManagedService({ image: 'ghcr.io/acme/shipping:1.0.0', name: 'shipping-svc' });
            await service.awaitProvisioning(provisioningId);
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

        it('reports provisioning progress and flips to registered', async () => {
            const service = MicroserviceService.getInstance();
            const { provisioningId } = service.addManagedService({ image: 'ghcr.io/acme/shipping:1.0.0', name: 'shipping-svc' });
            await service.awaitProvisioning(provisioningId);

            const before = await service.getProvisioning(provisioningId);
            expect(before?.overall).toBe('running');
            expect(before?.steps.find((step) => step.key === 'register')?.status).toBe('running');

            const registered = await service.registerMicroservice(registration('shipping-svc'));
            const after = await service.getProvisioning(provisioningId);
            expect(after?.overall).toBe('registered');
            expect(after?.steps.find((step) => step.key === 'register')?.status).toBe('done');
            expect(after?.serviceId).toBe(registered._hid.toString());
        });

        it('records a pull failure as an error step with a log', async () => {
            const failing = new FakeContainerRuntime();
            failing.pull = async () => { throw new ServiceError('runtimeError', 'pull boom'); };
            ContainerRuntimeService.getInstance().setRuntime(failing);
            const service = MicroserviceService.getInstance();

            const { provisioningId } = service.addManagedService({ image: 'registry.his/herp/shipping:dev', name: 'shipping-svc' });
            await service.awaitProvisioning(provisioningId);

            const provisioning = await service.getProvisioning(provisioningId);
            expect(provisioning?.steps.find((step) => step.key === 'pull')?.status).toBe('error');
            expect(provisioning?.overall).toBe('failed');
            expect(provisioning?.logs.some((line) => line.includes('pull boom'))).toBe(true);
        });

        it('removes a provisioning container and clears it', async () => {
            const service = MicroserviceService.getInstance();
            const { provisioningId } = service.addManagedService({ image: 'ghcr.io/acme/shipping:1.0.0', name: 'shipping-svc' });
            await service.awaitProvisioning(provisioningId);

            await service.removeProvisioning(provisioningId);

            expect(runtime.calls.map((call) => call.op)).toContain('remove');
            expect(await service.getProvisioning(provisioningId)).toBeUndefined();
        });

        it('reports the live container state of a managed service, unknown for a non-managed one', async () => {
            const service = MicroserviceService.getInstance();
            const { provisioningId } = service.addManagedService({ image: 'ghcr.io/acme/shipping:1.0.0', name: 'shipping-svc' });
            await service.awaitProvisioning(provisioningId);
            const managed = await service.registerMicroservice(registration('shipping-svc'));
            expect((await service.getContainerState(managed._hid.toString())).state).toBe('running');

            const external = await service.registerMicroservice({ ...registration('127.0.0.1:6100'), _hid: 'Microservice.5e464570b8bb5fe826743333', name: 'external-svc' });
            expect((await service.getContainerState(external._hid.toString())).state).toBe('unknown');
        });

        it('refuses lifecycle control on a non-managed service', async () => {
            const service = MicroserviceService.getInstance();
            const registered = await service.registerMicroservice(registration('127.0.0.1:6100'));
            await expect(service.startService(registered._hid.toString())).rejects.toBeInstanceOf(ServiceError);
        });

        it('refuses to add a managed service when the runtime is unavailable', () => {
            ContainerRuntimeService.getInstance().setRuntime(new NoneContainerRuntime());
            const service = MicroserviceService.getInstance();
            expect(() => service.addManagedService({ image: 'x', name: 'y' })).toThrow(ServiceError);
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

            // Assert — the manifest as delivered, plus the notes for the version being installed
            // (none here: this service ships none).
            expect(installInfo).toStrictEqual({ ...mockResponse, releaseNotes: [] });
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
