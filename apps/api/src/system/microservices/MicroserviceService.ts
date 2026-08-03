import type { IMicroservice } from './Microservice.js';
import type { IListResponse, IListSort } from '../utils/query/IQuery.js';
import type { IPermission } from '../permissions/Permission.js';
import type { IMicroserviceTaskResponse, IServiceHealth, IMicroserviceHealthStatus, IServiceMigration, IServiceRelease } from 'herp-types';
import ConfigurationService from '../configurations/ConfigurationService.js';
import { setConfiguration } from '../configurations/ConfigurationUtils.js';
import _ from 'lodash';
import Microservice from './Microservice.js';
import MicroserviceSchema from './MicroserviceSchema.js';
import Bcrypt from 'bcryptjs';
import * as Generator from 'generate-password';
import ConfigurationDAO from '../configurations/ConfigurationDAO.js';
import Axios from 'axios';
import ServiceError from './ServiceError.js';
import DataError from '../systemLogMessages/DataError.js';
import { MicroserviceInstallSchema } from './MicroserviceInstallSchema.js';
import UserService from '../user/UserService.js';
import HerpId from '../utils/idProvider/IdProvider.js';
import { consoleError } from '../utils/helper.js';
import { buildQueryParameters } from '../utils/query/QueryUtils.js';
import { Query } from 'mingo';
import Filter from '../filters/Filter.js';
import ContentService from '../content/ContentService.js';
import { applyServiceMigrations } from './applyServiceMigrations.js';
import { selectReleases } from './serviceReleases.js';
import { applyServiceConfigurations } from './applyServiceConfigurations.js';
import ServiceInstallDocumentService, { UPDATE_STEPS } from './ServiceInstallDocument.js';
import { validateServiceConfigurations } from './validateServiceConfigurations.js';
import ContainerRuntimeService from './runtime/ContainerRuntimeService.js';
import type { IContainerRuntime } from './runtime/ContainerRuntime.js';
import { getContainerRuntimeConfig, getServerConfigs } from '../../serverconfig/index.js';
import * as Path from 'path';
import { mkdir } from 'fs/promises';
// Deferred use only (called inside methods) — the import cycle
// NodeTypeService → MicroserviceService is safe at module evaluation time.
import NodeTypeService from '../workflows/engine/NodeTypeService.js';

export interface IMicroserviceInstallation {
    configurations: Array<{
        type: string;
        name: string;
    }>;
    permissions: Array<IPermission>;
    migrations?: Array<IServiceMigration>;
    /** Raw release notes, all the service knows about; the core picks the range it needs. */
    releases?: Array<IServiceRelease>;
}

/** Status of a single provisioning step, rendered as a coloured icon in the add dialog. */
export type ProvisionStepStatus = 'pending' | 'running' | 'done' | 'error';

/** One step of adding a managed service (pull → run → register). */
export interface IProvisionStep {
    key: 'pull' | 'run' | 'register';
    label: string;
    status: ProvisionStepStatus;
}

/** The polled view of an in-progress managed-service add: an ordered, persistent step list plus a
 *  human-readable log, so the UI can show what happened in which order and surface error texts. */
export interface IProvisionView {
    id: string;
    alias: string;
    containerId?: string;
    steps: Array<IProvisionStep>;
    logs: Array<string>;
    overall: 'running' | 'registered' | 'failed';
    serviceId?: string;
}

/** Internal provisioning record. `pull`/`run` are advanced by the background job; the `register`
 *  step is derived at read-time from registration + container state. */
interface IProvisionRecord {
    id: string;
    alias: string;
    image: string;
    containerId?: string;
    pull: ProvisionStepStatus;
    run: ProvisionStepStatus;
    logs: Array<string>;
    registerStartedAt?: number;
    hostReachable: boolean;
}

/** How long to wait for the service to self-register before the register step turns to error. */
const REGISTER_TIMEOUT_MS = 60000;

/** How long a candidate container nobody came back for is kept before it is swept. */
const CANDIDATE_TTL_MS = 30 * 60 * 1000;

/** What a service is allowed to change about itself by registering again. Everything outside this
 *  list belongs to the operator or to the core's own bookkeeping. */
const REGISTRATION_OWNED_FIELDS = ['label', 'description', 'version', 'host', 'port', 'endpoints'] as const;

/** A second container of an installed service, started to inspect the update it would bring. */
export interface ICandidate {
    serviceHid: string;
    version: string;
    host: string;
    port: number;
    image: string;
    containerId: string;
    alias: string;
    registeredAt: number;
}

/**
 * microservice singleton to work with microservices
 *
 * @class MicroserviceService
 */
class MicroserviceService {
    private static instance: MicroserviceService;

    private _microservices: Array<Microservice> = [];

    /** Containers the core has run but whose service has not self-registered yet, keyed by the
     *  network alias the container was assigned (== the host the service reports on registration).
     *  On registration the pending entry enriches the new Microservice with its managed ledger. */
    private _pendingManaged: Map<string, { containerId: string; image: string; pullSource?: string; alias: string }> = new Map();

    /** Addresses the core expects a candidate registration from, keyed by `host:port`. */
    private _pendingCandidates: Map<string, { serviceHid: string; image: string; containerId: string; alias: string }> = new Map();

    /** Candidates that have registered, keyed by the hid of the service they are a newer version of. */
    private _candidates: Map<string, ICandidate> = new Map();

    /** In-progress / recently-finished managed-service adds, keyed by provisioning id (the alias). */
    private _provisionings: Map<string, IProvisionRecord> = new Map();
    /** Background provisioning promises, kept so tests can await a job deterministically. */
    private _provisioningJobs: Map<string, Promise<void>> = new Map();

    private get _runtime(): IContainerRuntime {
        return ContainerRuntimeService.getInstance().runtime;
    }

    public static getInstance(): MicroserviceService {
        if (!MicroserviceService.instance) {
            MicroserviceService.instance = new MicroserviceService();
        }

        return MicroserviceService.instance;
    }

    public async init() {
        // Load microservices from configurations
        const configurationService = ConfigurationService.getInstance();
        const configMicroservice = await configurationService.getConfigurationsByType('microservice');
        for (const configuration of configMicroservice) {
            await setConfiguration<IMicroservice, MicroserviceSchema, Microservice>(
                configuration as IMicroservice,
                new MicroserviceSchema(),
                this._microservices,
                microservice => microservice.name === (configuration as IMicroservice).name && microservice.bundle.toString() === (configuration as IMicroservice).bundle.toString(),
            );
        }
    }

    private _installationChecksum(configuration: IMicroserviceInstallation) {
        return Bcrypt.hashSync(JSON.stringify(configuration));
    }

    private _getMicroserviceById(id: string): Microservice {
        const result = this._microservices.find((microserviceOfList) => microserviceOfList._hid.toString() === id.toString());
        if (!result) {
            throw new ServiceError('badData', 'This microservice is not yet registered.');
        }
         return result;
    }

    /**
     * Ask a service what it would install.
     *
     * The address is overridable because an update asks the *candidate*, which answers somewhere
     * else than the service it is a newer version of — and must, or the review would describe what
     * is already installed.
     */
    private async _requestInstallation(microservice: Microservice, address?: { host: string; port: number }) {
        const host = address?.host ?? microservice.host;
        const port = address?.port ?? microservice.port;
        // make request to microservice about installation
        const response = await Axios.get<IMicroserviceInstallation>(`http://${host}:${port}/install`).catch((e) => {
            throw new ServiceError('noConnection', "no connection to service");
        });

        // check if response is valid
        if (!response.data) {
            throw new ServiceError('badData', JSON.stringify(response));
        }

        const valid = MicroserviceInstallSchema.validate(response.data);
        if (valid.error) {
            throw new ServiceError('badData', valid.error.annotate());
        }
        return response.data;
    }

    /**
     * Returns all registered microservices
     *
     * @return {*}  {Array<Microservice>}
     * @memberof MicroserviceService
     */
    public getMicroservices(args?: { limit?: number; skip?: number; sort?: IListSort; filter: Filter; }): IListResponse<Microservice> {
        if (args) {
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
            const query = new Query(filter.fields);
            // _values now holds primitive hid strings — mingo's `$eq`
            // matches directly, no JSON roundtrip needed.
            const docs = this._microservices.map(e => e.values);
            const count = query.find(docs).count();

            const byHid = new Map<string, Microservice>();
            for (const m of this._microservices) byHid.set(m._hid.toString(), m);

            const sorted = query.find<IMicroservice>(docs)
                .sort(queryParams.sort)
                .skip(queryParams.skip)
                .limit(queryParams.limit)
                .all();

            const data: Microservice[] = [];
            for (const raw of sorted) {
                if (!raw?._hid) continue;
                const m = byHid.get(String(raw._hid));
                if (m) data.push(m);
            }

            return { data, length: count };
        }

        return {
            data: this._microservices,
            length: this._microservices.length,
        };
    }

    /**
     * Expect a candidate to register from this address.
     *
     * Called after the core started a second container of an already installed service to inspect
     * its update. The registration that follows is recognised by address, so the candidate is
     * recorded as a candidate instead of colliding with the service it is a newer version of — and
     * no marker has to be injected into the container for it.
     */
    public expectCandidateRegistration(serviceHid: string, address: { host: string; port: number }, meta: { image: string; containerId: string; alias: string }): void {
        this._pendingCandidates.set(`${address.host}:${address.port}`, { serviceHid, ...meta });
    }


    /** The candidate currently observed for a service, if one is running. */
    public getCandidate(serviceHid: string): ICandidate | undefined {
        return this._candidates.get(serviceHid);
    }


    /**
     * Whether starting a candidate takes the running service's place instead of standing beside it.
     *
     * The topology decides, and the operator has to be told which one they are in before they press
     * the button: on a shared docker network the service keeps serving while the new version is
     * inspected, while a host-reachable setup has one published port to give and the new version
     * takes it. Exposed as a property of the update rather than of the runtime — what matters to a
     * caller is the consequence, not the docker detail behind it.
     */
    public get candidateReplacesRunning(): boolean {
        return ContainerRuntimeService.getInstance().hostReachable;
    }


    /**
     * A newer version waiting to be installed.
     *
     * Normally that is a candidate the core started and is holding — next to the service or, in
     * host-reachable mode, in its place. Either way the installed record was left alone, so the
     * comparison is candidate against record.
     *
     * The fallback covers what the core did not start: an image replaced outside herp, or a
     * candidate whose bookkeeping did not survive an api restart — the map is in memory, the
     * container is not. Both surface as the running code reporting a version the configuration is
     * not at, which is what `installedVersion` is for.
     */
    public getPendingUpdate(serviceHid: string): { version: string; host: string; port: number } | undefined {
        this._sweepExpiredCandidates();

        const service = this._getMicroserviceById(serviceHid);
        const candidate = this._candidates.get(serviceHid);
        if (candidate) {
            // A candidate is not automatically an update. Pulling a moving tag is how an operator
            // *asks* whether there is one, and the common answer is "you already have this" — the
            // image had not moved. Offering that as an update would walk the whole flow, re-apply
            // the configuration and, worse, write a version the migrations never ran for.
            return this._installedVersionOf(service) === candidate.version
                ? undefined
                : { version: candidate.version, host: candidate.host, port: candidate.port };
        }

        const installed = String(service.values.installedVersion ?? '');
        const running = String(service.values.version ?? '');
        if (installed && running && running !== installed) {
            return { version: running, host: service.host, port: service.port };
        }

        return undefined;
    }


    /**
     * The version this service's configuration is at.
     *
     * `installedVersion` records it, but it is only written by an install or update that ran since
     * the field existed — a service installed before then has none. The version the record carries
     * is then the best evidence there is: it is what registered, and its configuration is what was
     * applied. Guessing wrong here is not cosmetic; it is the lower bound of the migration range,
     * and an empty one means every migration up to the new version is skipped without a trace.
     */
    private _installedVersionOf(service: Microservice): string {
        return String(service.values.installedVersion ?? service.values.version ?? '');
    }


    /**
     * Bring up the version an update would install, so it can be inspected before committing.
     *
     * The topology decides how. On the shared docker network the candidate runs *next to* the
     * service under its own alias, and the service stays online throughout — that is the whole point
     * of inspecting before swapping. In host-reachable (dev) mode there is only one published port
     * to be had, so the container is replaced in place: the service is briefly the new code on the
     * old configuration, which is a trade the operator makes knowingly on a development machine.
     *
     * The candidate gets its **own** configuration folder in the parallel case. An empty one means
     * no credentials, which is what keeps it inert — it answers `/install` and nothing else. The
     * in-place case keeps the folder, because that container is the service and stays it.
     */
    public async startUpdateCandidate(serviceHid: string, image?: string): Promise<ICandidate | undefined> {
        const service = this._getMicroserviceById(serviceHid);
        if (!service.values.managed) {
            throw new ServiceError('badData', 'Only a service whose container the core runs can be updated this way.');
        }

        const reference = image ?? String(service.values.image ?? '');
        if (!reference) {
            throw new ServiceError('badData', 'The service has no image reference to update from.');
        }

        const runtimeConfig = getContainerRuntimeConfig();
        const hostReachable = ContainerRuntimeService.getInstance().hostReachable;
        const alias = hostReachable ? String(service.name) : `${String(service.name)}-candidate`;
        const port = Number(service.values.port ?? 6100);

        await this._runtime.pull(reference);

        // In-place: the old container has to go first, it holds the port.
        if (hostReachable && service.values.containerId) {
            await this._runtime.remove(String(service.values.containerId)).catch(() => undefined);
        }

        const configDir = Path.resolve(
            runtimeConfig.serviceDataPath ?? 'data/services',
            hostReachable ? String(service.name) : alias,
            'configuration',
        );
        await mkdir(configDir, { recursive: true });

        const env: Record<string, string> = { HERP_SERVICE_HOST: hostReachable ? 'localhost' : alias };
        if (hostReachable) {
            env.HERP_API_HOST = 'http://host.docker.internal';
            env.HERP_API_PORT = String(getServerConfigs()?.port ?? 5050);
        }

        const info = await this._runtime.run({
            image: reference,
            name: alias,
            network: runtimeConfig.network,
            env,
            ports: hostReachable ? [{ host: port, container: port }] : undefined,
            configMount: { hostPath: configDir, containerPath: runtimeConfig.configMountPath ?? '/app/configuration' },
        });

        // The core started this container, so it expects its registration and books it as a
        // candidate — in both topologies. The installed record is never overwritten by a container
        // that is only being inspected, whichever address it answers on. The topologies differ in
        // one thing only: in place, the service it is a candidate for is not running meanwhile.
        this.expectCandidateRegistration(
            serviceHid,
            { host: hostReachable ? 'localhost' : alias, port },
            { image: reference, containerId: info.containerId, alias },
        );

        return this._candidates.get(serviceHid);
    }


    /**
     * Take the candidate down again — the operator looked and did not update.
     *
     * Only meaningful for the parallel case. In host-reachable mode the container replaced the
     * service, so there is nothing to remove without taking the service with it; it keeps running
     * the newer code until the update is actually performed, and `getPendingUpdate` keeps saying so.
     *
     * @returns whether a candidate was actually taken down
     */
    public async stopUpdateCandidate(serviceHid: string): Promise<boolean> {
        const candidate = this._candidates.get(serviceHid);
        // Nothing to take down: no candidate, or one that is only a record of a version a service
        // reported about itself. Forgetting that would not stop anything and would only hide the
        // update until the service is restarted.
        if (!candidate?.containerId) {
            return false;
        }

        // In place, this container is not *next to* the service — it is the service. Removing it
        // would take the service down and leave nothing behind to put back, since the old image is
        // no longer running. The newer code keeps serving until the update is actually performed.
        if (ContainerRuntimeService.getInstance().hostReachable) {
            return false;
        }

        await this._runtime.remove(candidate.containerId).catch(() => undefined);
        this.forgetCandidate(serviceHid);
        return true;
    }


    /**
     * Drop candidates nobody came back for.
     *
     * Swept lazily rather than on a timer: a forgotten container costs idle memory, not
     * correctness, and any read of the update state cleans up. A timer would have to be owned,
     * stopped and mocked in every test that touches this service.
     */
    private _sweepExpiredCandidates(): void {
        const deadline = Date.now() - CANDIDATE_TTL_MS;
        const replacesRunning = this.candidateReplacesRunning;
        for (const [serviceHid, candidate] of this._candidates) {
            if (candidate.registeredAt >= deadline) {
                continue;
            }
            // Where the candidate took the running service's place, only the bookkeeping expires.
            // Removing that container would take the service down half an hour after somebody looked
            // at an update and got distracted, and the update stays visible either way: the record
            // still says the running version is not the installed one.
            if (!replacesRunning && candidate.containerId) {
                void this._runtime.remove(candidate.containerId).catch(() => undefined);
            }
            this.forgetCandidate(serviceHid);
        }
    }


    /** Forget a candidate — its container is being removed. */
    public forgetCandidate(serviceHid: string): void {
        const candidate = this._candidates.get(serviceHid);
        if (candidate) {
            this._pendingCandidates.delete(`${candidate.host}:${candidate.port}`);
            this._candidates.delete(serviceHid);
        }
    }


    /**
     * register a new microservice in the system
     *
     * A service registers on every start, so this is not only a creation path:
     *
     *   - unknown name+bundle → the service is created, as before;
     *   - the address is one the core is expecting a candidate from → recorded as a candidate,
     *     leaving the installed record untouched (its host and port must keep pointing at the
     *     running service, not at the container being inspected);
     *   - otherwise → the record is refreshed. A restart used to be answered with "already exists",
     *     which meant an updated container could never write its new version, endpoints or address
     *     anywhere. Only what the service legitimately owns is taken over; what the operator decided
     *     — `installed`, `installationChecksum` — is preserved.
     *
     * @param {IMicroservice} microserviceConfiguration
     * @return {*}
     * @memberof MicroserviceService
     */
    public async registerMicroservice(microserviceConfiguration: IMicroservice) {
        const schema = new MicroserviceSchema();
        schema.forbidField("installed");
        schema.forbidField("installationChecksum");
        // What the configuration is at is the core's bookkeeping, never the service's claim.
        schema.forbidField("installedVersion");

        // If the core ran this container itself, the service self-registers the address the core made
        // it reachable at — the alias (production) or localhost:<port> (dev). Match on host:port first,
        // falling back to host, and enrich the record with its managed ledger so the core keeps
        // ownership of the lifecycle from the first registration.
        const hostPortKey = `${microserviceConfiguration.host}:${microserviceConfiguration.port}`;
        const pendingKey = this._pendingManaged.has(hostPortKey) ? hostPortKey : microserviceConfiguration.host;
        const pending = this._pendingManaged.get(pendingKey);
        const configuration: IMicroservice = pending
            ? {
                  ...microserviceConfiguration,
                  managed: true,
                  containerId: pending.containerId,
                  image: pending.image,
                  pullSource: pending.pullSource,
                  containerStatus: "running",
              }
            : microserviceConfiguration;

        const newMicroservice = schema.build(configuration);

        const existingMicroserviceArrayIndex = this._microservices.findIndex(
            (microservice) =>
                microservice.name === microserviceConfiguration.name && microservice.bundle.toString() === microserviceConfiguration.bundle,
        ); // name property has to be unique

        if (existingMicroserviceArrayIndex < 0) {
            this._microservices.push(newMicroservice);
            await ConfigurationDAO.getInstance().set(newMicroservice.values);
            if (pending) {
                this._pendingManaged.delete(pendingKey);
            }
            return newMicroservice;
        }

        const existing = this._microservices[existingMicroserviceArrayIndex];

        // A candidate is a container of a service that is already installed, reporting a version the
        // configuration is not at. It must not touch the record: the running service keeps its
        // address, its version and its consent.
        //
        // Derived rather than remembered. The core does note the address it started a candidate on,
        // but that note lives in memory and the container outlives it — an api restart, and a
        // candidate would register as an ordinary refresh and drag the record onto its address. The
        // version difference is in the record itself and needs nothing to survive, which also
        // catches a container the core never started: an image replaced outside herp entirely.
        const candidateOrigin = this._pendingCandidates.get(hostPortKey)
            ?? this._pendingCandidates.get(microserviceConfiguration.host);
        const installedVersion = String(existing.values.installedVersion ?? '');
        const reportedVersion = String(microserviceConfiguration.version ?? '');
        const aheadOfConfiguration = Boolean(installedVersion) && Boolean(reportedVersion)
            && reportedVersion !== installedVersion;

        if (candidateOrigin || aheadOfConfiguration) {
            this._candidates.set(String(existing._hid), {
                serviceHid: String(existing._hid),
                version: reportedVersion,
                host: microserviceConfiguration.host,
                port: microserviceConfiguration.port,
                // Without the note there is no container id to stop later — the update itself
                // replaces the container anyway, and stopping is best-effort by design.
                image: candidateOrigin?.image ?? String(existing.values.image ?? ''),
                containerId: candidateOrigin?.containerId ?? '',
                alias: candidateOrigin?.alias ?? String(existing.name),
                registeredAt: Date.now(),
            });
            return existing;
        }

        // Otherwise the service registered again — a restart, or the new container after a swap.
        // Only the fields a service owns are taken over; everything the operator decided stays.
        const refreshed: IMicroservice = { ...existing.values };
        for (const field of REGISTRATION_OWNED_FIELDS) {
            const value = microserviceConfiguration[field];
            if (value !== undefined) {
                // The field union has differing value types, which narrows the assignment target to
                // `never`; the key is from a literal list, so writing through an index is safe.
                (refreshed as Record<string, unknown>)[field] = value;
            }
        }
        if (pending) {
            refreshed.managed = true;
            refreshed.containerId = pending.containerId;
            refreshed.image = pending.image;
            refreshed.pullSource = pending.pullSource;
            refreshed.containerStatus = "running";
            this._pendingManaged.delete(pendingKey);
        }

        const updatedMicroservice = new MicroserviceSchema().build(refreshed, existing.values);
        this._microservices[existingMicroserviceArrayIndex] = updatedMicroservice;
        await ConfigurationDAO.getInstance().set(updatedMicroservice.values);
        return updatedMicroservice;
    }

    /**
     * returns all information's of an installation process
     *
     * @param {string} id identification of an registered microservice
     * @return {*}  {Microservice}
     * @memberof MicroserviceService
     */
    public async getInstallInfo(id: string) {
        const microservice = this._getMicroserviceById(id);

        const result = await this._requestInstallation(microservice);

        const newMicroservice = microservice.values;
        newMicroservice.installationChecksum = this._installationChecksum(result);

        await setConfiguration<IMicroservice, MicroserviceSchema, Microservice>(
            newMicroservice,
            new MicroserviceSchema(),
            this._microservices,
            ms => ms.name === newMicroservice.name && ms.bundle.toString() === newMicroservice.bundle.toString(),
        );

        const changedMicroservice = microservice.schema.build(newMicroservice, microservice.values);
        await ConfigurationDAO.getInstance().set(changedMicroservice.values);

        // The raw notes stay out of the review: a service ships its whole history, and what is worth
        // reading here is what this one version says about itself. Built after the checksum, which
        // must keep hashing what the service actually answered.
        const { releases, ...manifest } = result;
        return {
            ...manifest,
            releaseNotes: selectReleases(releases, { to: String(microservice.values.version ?? '') }),
        };
    }

    /**
     * What a pending update would apply, and arming the consent for it.
     *
     * Asks the candidate rather than the running service — describing what is already installed
     * would defeat the purpose. The checksum lands in `updateChecksum`, kept apart from the
     * installation's: that one records consent already given, and looking at an update and walking
     * away must not overwrite it.
     */
    public async getUpdateInfo(id: string) {
        const microservice = this._getMicroserviceById(id);
        const pending = this.getPendingUpdate(id);
        if (!pending) {
            throw new ServiceError('badData', 'There is no newer version of this service to install.');
        }

        const result = await this._requestInstallation(microservice, pending);

        const newMicroservice = microservice.values;
        newMicroservice.updateChecksum = this._installationChecksum(result);

        await setConfiguration<IMicroservice, MicroserviceSchema, Microservice>(
            newMicroservice,
            new MicroserviceSchema(),
            this._microservices,
            ms => ms.name === newMicroservice.name && ms.bundle.toString() === newMicroservice.bundle.toString(),
        );

        const changedMicroservice = microservice.schema.build(newMicroservice, microservice.values);
        await ConfigurationDAO.getInstance().set(changedMicroservice.values);

        const installedVersion = microservice.values.installedVersion ? String(microservice.values.installedVersion) : undefined;
        const { releases, ...manifest } = result;
        return {
            ...manifest,
            releaseNotes: selectReleases(releases, { from: installedVersion, to: pending.version }),
            version: pending.version,
            installedVersion,
        };
    }


    /**
     * Apply a pending update.
     *
     * The same ground an installation covers, with two differences. The migrations of every version
     * between what is installed and what is being installed run, in order — a service ships its
     * whole update path, and a jump across three versions applies all three. And it ends by
     * replacing the running container, which an installation has no equivalent for.
     *
     * Deliberately no rollback. Migrations only run forwards, and putting the old container back on
     * a migrated configuration can be worse than being down — the old image is not kept. What that
     * makes the only way back is the backup, which is why the review says so before this is called.
     */
    public async updateMicroservice(id: string) {
        const microservice = this._getMicroserviceById(id);

        if (!microservice.values.installed) {
            throw new ServiceError('badData', 'The service is not installed — install it instead of updating it.');
        }
        if (!microservice.values.updateChecksum) {
            throw new ServiceError('noPreinstallCheck', 'The update was not reviewed. Please fetch the update information first.');
        }

        const pending = this.getPendingUpdate(id);
        if (!pending) {
            throw new ServiceError('badData', 'There is no newer version of this service to install.');
        }

        const response = await this._requestInstallation(microservice, pending);
        if (!Bcrypt.compareSync(JSON.stringify(response), String(microservice.values.updateChecksum))) {
            throw new ServiceError('invalidChecksum', 'The update changed since it was reviewed. Please review it again.');
        }

        const serviceHid = microservice._hid.toString();
        const installedVersion = this._installedVersionOf(microservice);
        const updateRun = ServiceInstallDocumentService.getInstance();
        updateRun.start(serviceHid, microservice.name, UPDATE_STEPS);

        const fail = (step: string, error: unknown): never => {
            const message = error instanceof Error ? error.message : String(error);
            updateRun.setStep(serviceHid, step, 'failed', message);
            updateRun.finish(serviceHid, 'failed', message);
            throw error;
        };

        const serviceUserEmail = `${String(microservice.name)}@herp.app`;

        updateRun.setStep(serviceHid, 'validation', 'running');
        try {
            await validateServiceConfigurations(response.configurations);

            // Everything that has to be true before the first write belongs here. The service's own
            // user is one of those things: the permissions step cannot refresh a role that has no
            // user, and it runs after the configuration and the migrations — so a service whose user
            // was lost would otherwise fail an update it had already half applied.
            if (!await UserService.getInstance().hasUserWithEmail(serviceUserEmail)) {
                throw new ServiceError(
                    'badData',
                    `The service user ${serviceUserEmail} does not exist. The service is recorded as installed, `
                    + `but the user its permissions hang on is gone — it has to be reinstalled before it can be updated.`,
                );
            }

            updateRun.setStep(serviceHid, 'validation', 'done');
        } catch (error) {
            fail('validation', error);
        }

        updateRun.setStep(serviceHid, 'configuration', 'running');
        try {
            await applyServiceConfigurations(
                microservice.name,
                response.configurations,
                (event) => updateRun.operation(serviceHid, event),
            );
            updateRun.setStep(serviceHid, 'configuration', 'done');
        } catch (error) {
            fail('configuration', error);
        }

        updateRun.setStep(serviceHid, 'migrations', 'running');
        try {
            await applyServiceMigrations(
                microservice.name,
                response.migrations,
                { from: installedVersion, to: pending.version },
                (event) => updateRun.operation(serviceHid, event),
            );
            updateRun.setStep(serviceHid, 'migrations', 'done');
        } catch (error) {
            fail('migrations', error);
        }

        updateRun.setStep(serviceHid, 'permissions', 'running');
        try {
            const changed = await UserService.getInstance().setServiceRolePermissions(
                serviceUserEmail,
                response.permissions ?? [],
            );
            updateRun.log(serviceHid, changed ? 'Service permissions updated.' : 'Service permissions unchanged.');
            updateRun.setStep(serviceHid, 'permissions', 'done');
        } catch (error) {
            fail('permissions', error);
        }

        updateRun.setStep(serviceHid, 'swap', 'running');
        let containerId = String(microservice.values.containerId ?? '');
        try {
            containerId = await this._swapToCandidate(microservice, pending);
            updateRun.setStep(serviceHid, 'swap', 'done');
        } catch (error) {
            fail('swap', error);
        }

        // Only now is the new version installed: everything that can fail has run.
        const updated = microservice.values;
        updated.version = pending.version;
        updated.installedVersion = pending.version;
        updated.installationChecksum = String(updated.updateChecksum ?? '');
        updated.updateChecksum = undefined;
        updated.containerId = containerId;

        const changedMicroservice = microservice.schema.build(updated, microservice.values);
        const index = this._microservices.findIndex((entry) => entry._hid.toString() === serviceHid);
        if (index >= 0) {
            this._microservices[index] = changedMicroservice;
        }
        await ConfigurationDAO.getInstance().set(changedMicroservice.values);
        this.forgetCandidate(serviceHid);

        updateRun.setStep(serviceHid, 'nodeTypes', 'running');
        NodeTypeService.getInstance().registerServiceNodeTypes();
        updateRun.setStep(serviceHid, 'nodeTypes', 'done');

        updateRun.finish(serviceHid, 'done');

        return { updated: true, version: pending.version };
    }


    /**
     * Put the new container where the service was.
     *
     * On the shared network the candidate ran beside the service, so both go and one fresh container
     * takes the service's alias. In host-reachable mode the candidate already occupies that place —
     * it replaced the service when it started — and there is nothing to swap.
     *
     * @returns the container id the service runs under afterwards
     */
    private async _swapToCandidate(microservice: Microservice, pending: { version: string; host: string; port: number }): Promise<string> {
        const candidate = this._candidates.get(microservice._hid.toString());
        const hostReachable = ContainerRuntimeService.getInstance().hostReachable;

        // A candidate the core did not start has no container behind it — a self-registered service
        // that came back reporting a newer version is booked as one from the version alone. There is
        // nothing to swap: the new code is already what is running. Getting this wrong is expensive,
        // because the swap is the last step and the migrations have run by the time it is reached.
        if (hostReachable || !candidate?.containerId) {
            return candidate?.containerId || String(microservice.values.containerId ?? '');
        }

        const runtimeConfig = getContainerRuntimeConfig();
        const alias = String(microservice.name);
        const port = Number(microservice.values.port ?? 6100);

        // The alias has to be free before the replacement can claim it.
        if (microservice.values.containerId) {
            await this._runtime.remove(String(microservice.values.containerId)).catch(() => undefined);
        }
        await this._runtime.remove(candidate.containerId).catch(() => undefined);

        const configDir = Path.resolve(runtimeConfig.serviceDataPath ?? 'data/services', alias, 'configuration');
        await mkdir(configDir, { recursive: true });

        const info = await this._runtime.run({
            image: candidate.image,
            name: alias,
            network: runtimeConfig.network,
            env: { HERP_SERVICE_HOST: alias },
            configMount: { hostPath: configDir, containerPath: runtimeConfig.configMountPath ?? '/app/configuration' },
        });

        return info.containerId;
    }


    /**
     * installs a registered microservice
     *
     * @param {string} id
     * @return {*}  {Microservice}
     * @memberof MicroserviceService
     */
    public async installMicroservice(id: string) {
        const microservice = this._getMicroserviceById(id);
        const response = await this._requestInstallation(microservice);

        if (!microservice.installationChecksum) {
            throw new ServiceError('noPreinstallCheck', 'The installation was not checked before. Please get install information first.');
        }
        
        if (microservice.installed) {
            throw new ServiceError('alreadyInstalled', 'Microservice already installed!');
        }

        // Check if installation configuration is still the same
        if (!Bcrypt.compareSync(JSON.stringify(response), microservice.installationChecksum)) {
            throw new ServiceError('invalidChecksum', 'The installation configuration is not the same transmitted via getInstallInfo');
        }

        // From here on the installation writes: everything above only rejects, and a rejected
        // request is answered directly rather than being worth watching. The live document starts
        // where changes start.
        const serviceHid = microservice._hid.toString();
        const installRun = ServiceInstallDocumentService.getInstance();
        installRun.start(serviceHid, microservice.name);

        // Hold the delivery to the same standard as a configuration created through the designer,
        // and check that everything it points at exists — both before the first write, so a service
        // that would only configure half a bundle never gets to start.
        installRun.setStep(serviceHid, 'validation', 'running');
        try {
            await validateServiceConfigurations(response.configurations);
            installRun.setStep(serviceHid, 'validation', 'done');
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            installRun.setStep(serviceHid, 'validation', 'failed', message);
            installRun.finish(serviceHid, 'failed', message);
            throw error;
        }

        installRun.setStep(serviceHid, 'user', 'running');

        // Create a user with permissions, for the microservice
        const microServiceUserEmail: string = microservice.name + '@herp.app';
        const microServiceUserPassword: string = Generator.generate({ length: 32, strict: true, numbers: true, symbols: true });
        const microServiceApiSecret: string = Generator.generate({ length: 12, strict: true, numbers: true, symbols: false });
        
        const userId = new HerpId('Content__system__users');

        try {

            await UserService.getInstance().createUser(
                {
                    _hid: userId.toString(),
                    email: microServiceUserEmail,
                    password: microServiceUserPassword,
                    realName: microservice.name,
                    username: microservice.name,
                    language: 'en',
                    roles: [],
                    userType: ["service"],
                },
                {
                    creatorUserId: userId.toString(),
                    permissions: response.permissions ? response.permissions : [],
                },
            );
        } catch (error) {
            throw new ServiceError('badData', `User could not be created: \n ${error}`);
        }

        // Create an API Key for the microservice
        const schema = ContentService.getInstance().getContentSchemaByName("Bundle.60225c7f7b6d3248e45a5f00", "userApiKeys");

        let contentToCreate = schema.build({
            label: `${microservice.name} API Access`,
            secret: microServiceApiSecret,
            createdBy: userId, 
            updatedBy: userId, 
            createdAt: new Date(), 
            updatedAt: new Date(), 
        });
        const apiKey = await ContentService.getInstance().create(contentToCreate);

        installRun.setStep(serviceHid, 'user', 'done');

        try {
            // the service's bundle configuration: raw config objects the core turns into ensure
            // operations itself, grouped per bundle (a service may deliver into shared bundles too)
            installRun.setStep(serviceHid, 'configuration', 'running');
            await applyServiceConfigurations(
                microservice.name,
                response.configurations,
                (event) => installRun.operation(serviceHid, event),
            );
            installRun.setStep(serviceHid, 'configuration', 'done');

            // apply the service's shipped ensure migrations (merge into the versioned config folder,
            // tracked and idempotent) — for the structural changes state cannot express
            installRun.setStep(serviceHid, 'migrations', 'running');
            // A fresh installation applies no migration: the shipped configuration already is the
            // target state, and replaying the history that produced it would at best be redundant.
            await applyServiceMigrations(
                microservice.name,
                response.migrations,
                { to: String(microservice.version) },
                (event) => installRun.operation(serviceHid, event),
            );
            installRun.setStep(serviceHid, 'migrations', 'done');
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            installRun.finish(serviceHid, 'failed', message);
            throw error;
        }

        // send connection credentials to microservice if implemented
        installRun.setStep(serviceHid, 'credentials', 'running');
        const responseToService = {
            installed: true,
            user: microServiceUserEmail,
            password: microServiceUserPassword,
            apiKey: apiKey._hid.toString().replace("Content__system__userApiKeys.", ""),
            apiSecret: apiKey.values.secret,
        };
        try {
            await Axios.post(`http://${microservice.host}:${microservice.port}/install`, responseToService);
            installRun.setStep(serviceHid, 'credentials', 'done');
        } catch (e) {
            // do nothing here. if microservice has this endpoint not registered than it is also fine.
            installRun.setStep(serviceHid, 'credentials', 'done');
            installRun.log(serviceHid, 'The service does not accept credentials — it has no /install endpoint.');
        }

        // Only now is the service installed. Everything that can fail has run, so a failed
        // installation leaves it unmarked and can simply be retried — marking it up front made a
        // service that configured nothing look installed and required editing the yml by hand.
        //
        // Still ahead of the node types on purpose: registerServiceNodeTypes skips services that
        // are not marked installed, so the flag has to be set before it, not after.
        const newMicroservice = microservice.values;
        newMicroservice.installed = true;
        // The configuration now matches what this container reports. From here the two only drift
        // apart again when a newer image registers, and that difference is the pending update.
        newMicroservice.installedVersion = microservice.values.version;

        const changedMicroservice = microservice.schema.build(newMicroservice, microservice.values);

        // save in memory
        const microserviceIndex = this._microservices.findIndex((microserviceOfList) => microserviceOfList._hid.toString() === id.toString());
        if (microserviceIndex >= 0) {
            this._microservices[microserviceIndex] = changedMicroservice;
        }

        // save to configuration
        await ConfigurationDAO.getInstance().set(changedMicroservice.values);

        // Make the service's workflow node types available immediately —
        // registration is idempotent and refreshes already known service
        // node ids (host/port/schemas) with the current endpoint contract.
        installRun.setStep(serviceHid, 'nodeTypes', 'running');
        NodeTypeService.getInstance().registerServiceNodeTypes();
        installRun.setStep(serviceHid, 'nodeTypes', 'done');

        installRun.finish(serviceHid, 'done');

        return responseToService;
    }

    /**
     * Add a core-managed service: pull the image and run its container on the shared docker network,
     * injecting the reachable host as identity. The container then self-registers (see
     * registerMicroservice), which materializes the full Microservice record. Until then the pending
     * container is tracked by its network alias. No compose file is ever touched.
     *
     * @param input image reference, a unique network name (alias), and an optional pull source
     */
    public addManagedService(input: { image: string; name?: string; pullSource?: string }): { provisioningId: string; alias: string } {
        const runtime = this._runtime;
        if (!runtime.available) {
            throw new ServiceError('runtimeUnavailable', 'Container management is disabled. Set containerRuntime.provider to "docker" to add managed services.');
        }

        // The service's real identity (name, hid, version) arrives via self-registration; the only
        // thing the core needs up front is what to pull. The container alias is an internal handle,
        // so derive it from the image unless the caller overrides it.
        const alias = input.name ?? this._deriveAlias(input.image);

        // Provisioning (pull → run → register) runs in the background so the add dialog can poll and
        // render each step's status in order; the POST just returns the id to poll.
        const record: IProvisionRecord = {
            id: alias,
            alias,
            image: input.image,
            pull: 'pending',
            run: 'pending',
            logs: [],
            hostReachable: ContainerRuntimeService.getInstance().hostReachable,
        };
        this._provisionings.set(alias, record);
        this._provisioningJobs.set(alias, this._provision(record, { pullSource: input.pullSource }));

        return { provisioningId: alias, alias };
    }

    /** Background provisioning: pull the image, then create + start the container, advancing the
     *  step statuses and log as it goes. The register step is derived at read-time in
     *  {@link getProvisioning}. Never throws — failures land on the record as an error step + log. */
    private async _provision(record: IProvisionRecord, opts: { pullSource?: string }): Promise<void> {
        // Reachability differs by topology. Production: the api shares the docker network and reaches
        // the container by its alias, so the service self-registers `alias`. Dev (hostReachable): the
        // api runs off the network, so we publish the container's port to the host and the service
        // self-registers `localhost:<port>` — the address a host process can actually reach.
        const hostReachable = record.hostReachable;
        const reportedHost = hostReachable ? 'localhost' : record.alias;
        const devPort = 6100;
        const pendingKey = hostReachable ? `localhost:${devPort}` : record.alias;

        // Env the container boots with: the host it self-registers as, plus — in dev — the api
        // address reachable from inside the container (host.docker.internal on Docker Desktop) so the
        // service's connector can call back to a host-run api.
        const env: Record<string, string> = { HERP_SERVICE_HOST: reportedHost };
        if (hostReachable) {
            env.HERP_API_HOST = 'http://host.docker.internal';
            env.HERP_API_PORT = String(getServerConfigs()?.port ?? 5050);
        }

        try {
            record.pull = 'running';
            record.logs.push(`Pulling ${record.image}…`);
            await this._runtime.pull(record.image);
            record.pull = 'done';
            record.logs.push('Image pulled.');

            record.run = 'running';
            record.logs.push('Creating and starting the container…');

            // Persist the service's config folder on the host (bind-mount) so credentials survive
            // container recreation and stay editable / backup-able as plain files.
            const runtimeConfig = getContainerRuntimeConfig();
            const hostConfigDir = Path.resolve(runtimeConfig.serviceDataPath ?? 'data/services', record.alias, 'configuration');
            await mkdir(hostConfigDir, { recursive: true });

            const info = await this._runtime.run({
                image: record.image,
                name: record.alias,
                network: runtimeConfig.network,
                env,
                ports: hostReachable ? [{ host: devPort, container: devPort }] : undefined,
                configMount: { hostPath: hostConfigDir, containerPath: runtimeConfig.configMountPath ?? '/app/configuration' },
            });
            record.containerId = info.containerId;
            record.run = 'done';
            record.registerStartedAt = Date.now();
            record.logs.push(`Container started (${info.containerId}).`);

            this._pendingManaged.set(pendingKey, { containerId: info.containerId, image: record.image, pullSource: opts.pullSource, alias: record.alias });
            record.logs.push('Waiting for the service to self-register…');
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            if (record.pull === 'running') {
                record.pull = 'error';
            } else if (record.run === 'running') {
                record.run = 'error';
            }
            record.logs.push(`Error: ${message}`);
        }
    }

    /**
     * Derive a docker-safe container alias from an image reference (last path segment, tag/digest and
     * registry stripped), made unique against the services the core already knows.
     * e.g. `ghcr.io/acme/shipping:1.0.0` → `shipping`.
     */
    private _deriveAlias(image: string): string {
        const withoutDigest = image.split('@')[0];
        const lastSegment = withoutDigest.substring(withoutDigest.lastIndexOf('/') + 1);
        const nameOnly = lastSegment.split(':')[0];
        const base = nameOnly.toLowerCase().replace(/[^a-z0-9_.-]/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'service';

        const used = new Set<string>();
        for (const value of this._pendingManaged.values()) {
            used.add(value.alias);
        }
        for (const microservice of this._microservices) {
            used.add(microservice.host);
        }
        for (const record of this._provisionings.values()) {
            used.add(record.alias);
        }

        if (!used.has(base)) {
            return base;
        }
        let suffix = 2;
        while (used.has(`${base}-${suffix}`)) {
            suffix += 1;
        }
        return `${base}-${suffix}`;
    }

    /** Resolve a service that the core actually manages a container for, or throw. */
    private _requireManagedContainer(id: string): { microservice: Microservice; containerId: string } {
        const microservice = this._getMicroserviceById(id);
        if (!microservice.managed || !microservice.containerId) {
            throw new ServiceError('badData', `Service ${microservice.name} is not core-managed; its container cannot be controlled.`);
        }
        return { microservice, containerId: microservice.containerId };
    }

    /** Run a container lifecycle op, then persist the freshly inspected status onto the ledger. */
    private async _controlContainer(id: string, op: (runtime: IContainerRuntime, containerId: string) => Promise<void>): Promise<Microservice> {
        const { microservice, containerId } = this._requireManagedContainer(id);
        await op(this._runtime, containerId);
        const info = await this._runtime.inspect(containerId);

        const values = microservice.values;
        values.containerStatus = info.state;
        const updated = microservice.schema.build(values, microservice.values);

        const index = this._microservices.findIndex((entry) => entry._hid.toString() === microservice._hid.toString());
        if (index >= 0) {
            this._microservices[index] = updated;
        }
        await ConfigurationDAO.getInstance().set(updated.values);
        return updated;
    }

    /** Start a managed service's container. */
    public startService(id: string): Promise<Microservice> {
        return this._controlContainer(id, (runtime, containerId) => runtime.start(containerId));
    }

    /** Stop a managed service's container. */
    public stopService(id: string): Promise<Microservice> {
        return this._controlContainer(id, (runtime, containerId) => runtime.stop(containerId));
    }

    /** Restart a managed service's container (replaces the SDK process-exit self-restart). */
    public restartService(id: string): Promise<Microservice> {
        return this._controlContainer(id, (runtime, containerId) => runtime.restart(containerId));
    }

    /**
     * Live docker state of a managed service's container, for the manage page to poll — so a crashed
     * container is reflected instead of the last persisted status. Non-managed / unknown ⇒ 'unknown'.
     */
    public async getContainerState(id: string): Promise<{ state: string }> {
        const microservice = this._getMicroserviceById(id);
        if (!microservice.managed || !microservice.containerId) {
            return { state: 'unknown' };
        }
        try {
            const info = await this._runtime.inspect(microservice.containerId);
            return { state: info.state };
        } catch {
            return { state: 'unknown' };
        }
    }

    /**
     * The polled provisioning view of a managed-service add: the ordered step list (pull → run →
     * register) with per-step status, plus the log. The register step is derived here from live
     * registration + container state (running / crashed / timed out).
     */
    public async getProvisioning(id: string): Promise<IProvisionView | undefined> {
        const record = this._provisionings.get(id);
        if (!record) {
            return undefined;
        }

        const registeredService = record.containerId
            ? this._microservices.find((microservice) => microservice.containerId === record.containerId)
            : undefined;

        let register: ProvisionStepStatus = 'pending';
        let overall: IProvisionView['overall'] = 'running';

        if (record.pull === 'error' || record.run === 'error') {
            overall = 'failed';
        } else if (registeredService) {
            register = 'done';
            overall = 'registered';
        } else if (record.run === 'done') {
            // Container is up — watch for registration, a crash, or a timeout.
            let containerState = 'unknown';
            if (record.containerId) {
                try {
                    containerState = (await this._runtime.inspect(record.containerId)).state;
                } catch {
                    containerState = 'unknown';
                }
            }
            if (containerState === 'exited' || containerState === 'dead') {
                register = 'error';
                overall = 'failed';
            } else if (record.registerStartedAt !== undefined && Date.now() - record.registerStartedAt > REGISTER_TIMEOUT_MS) {
                register = 'error';
                overall = 'failed';
            } else {
                register = 'running';
            }
        }

        return {
            id: record.id,
            alias: record.alias,
            containerId: record.containerId,
            steps: [
                { key: 'pull', label: 'Pull image', status: record.pull },
                { key: 'run', label: 'Create & start container', status: record.run },
                { key: 'register', label: 'Wait for self-registration', status: register },
            ],
            logs: record.logs,
            overall,
            serviceId: registeredService?._hid.toString(),
        };
    }

    /**
     * Remove a provisioning's container (cleanup after a failed/timed-out add) and drop its pending
     * entry and record. A service that already self-registered keeps its record — that is uninstall.
     */
    public async removeProvisioning(id: string): Promise<void> {
        const record = this._provisionings.get(id);
        if (record?.containerId) {
            await this._runtime.remove(record.containerId).catch(() => undefined);
            for (const [key, value] of this._pendingManaged.entries()) {
                if (value.containerId === record.containerId) {
                    this._pendingManaged.delete(key);
                }
            }
        }
        this._provisionings.delete(id);
        this._provisioningJobs.delete(id);
    }

    /** Test seam — await a provisioning's background job (pull + run) to completion. */
    public async awaitProvisioning(id: string): Promise<void> {
        await this._provisioningJobs.get(id);
    }

    /**
     * Returns a microservice with a specific id
     *
     * @return {*}  {Array<Microservice>}
     * @memberof MicroserviceService
     */
    getMicroserviceById(id: string): Microservice {
        return this._microservices.find(microservice => microservice._hid.toString() === id);
    }


    /**
     * gets status information from a task of a service
     *
     * @param {string} id identification of an registered microservice
     * @return {*}  {Microservice}
     * @memberof MicroserviceService
     */
    public async getTaskStatus(id: string, taskName: string): Promise<IMicroserviceTaskResponse<any>> {
        const microservice = this._getMicroserviceById(id);
        const endpoints = (microservice.endpoints ?? []) as Array<{ task?: { name: string; path: string } }>;
        const task = endpoints.find(e => e.task && e.task.name === taskName);

        // A status poll is a soft request: the UI checks every task when
        // the manage page opens. An unknown task, an instant task with no
        // status route, or an offline service are all "nothing running"
        // here — return done:true instead of throwing, so the poll never
        // surfaces a 500 the user sees as an error toast. Genuine offline
        // is reported by the dedicated health probe instead.
        if (!task?.task?.path) {
            return { data: undefined, done: true };
        }

        try {
            const response = await Axios.get<IMicroserviceTaskResponse<any>>(
                `http://${microservice.host}:${microservice.port}${task.task.path}`,
                { timeout: 5000 },
            );
            return response.data;
        } catch (e) {
            return { data: undefined, done: true };
        }
    }

    /**
     * starts a task of a microservice
     *
     * @param {string} id identification of an registered service
     * @return {*}  {Microservice}
     * @memberof MicroserviceService
     */
    public async startTask(id: string, taskName: string): Promise<IMicroserviceTaskResponse<any>> {
        const microservice = this._getMicroserviceById(id);
        const task = microservice.endpoints.find(e => e.task && e.task.name === taskName);

        const response = await Axios.post<IMicroserviceTaskResponse<any>>(`http://${microservice.host}:${microservice.port}${task.task.path}`, {}).catch((e) => {
            throw new ServiceError('noConnection', "no connection to service");
        });

        return response.data;
    }

    /**
     * On-demand liveness probe. Pings the service's auto-registered
     * GET /health and reports whether it answered. Never throws on a
     * dead service — an offline result is a normal answer here, so the
     * caller (UI indicator) gets a structured `{online:false, message}`
     * instead of an error to render.
     *
     * @param {string} id identification of a registered microservice
     */
    public async checkHealth(id: string): Promise<IMicroserviceHealthStatus> {
        const microservice = this._getMicroserviceById(id);
        const checkedAt = new Date().toISOString();

        try {
            const response = await Axios.get<IServiceHealth>(
                `http://${microservice.host}:${microservice.port}/health`,
                { timeout: 5000 },
            );
            return { online: true, health: response.data, checkedAt };
        } catch (e) {
            const message = e instanceof Error ? e.message : "Service did not respond";
            return { online: false, message, checkedAt };
        }
    }
}

// Singleton export
export default MicroserviceService;
