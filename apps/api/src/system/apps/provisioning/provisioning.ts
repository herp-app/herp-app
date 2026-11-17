import type { IApp } from '../model/App.js';
import type { IAppManifest } from 'herp-types';
import type App from '../model/App.js';
import type AppService from '../AppService.js';
import AppSchema from '../model/AppSchema.js';
import AppError from '../AppError.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import { persistApp } from '../model/appInstance.js';
import ContainerRuntimeService from '../runtime/ContainerRuntimeService.js';
import type { IContainerRuntime } from '../runtime/ContainerRuntime.js';
import { readFromImage } from '../package/installationSource.js';
import { APP_NAME_PATTERN, MANIFEST_FILE } from 'herp-types/app';
import { MANAGED_APP_PORT } from '../container/runContainer.js';
import { assertNoSidecarNamedLikeAlias, assertSidecarNamesFreeOf, containerNamesInUse, isNameInUse, sidecarShortNamesInUse } from '../sidecars/sidecars.js';
import { appContainerName, isCandidateName, withoutCandidateSuffix } from '../container/containerNames.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file Adding an app the core will manage: pull the image, read what it says it is, write it down.
 *
 * Nothing of the app runs during any of this — that is the point of the step existing at all. What
 * the operator later reviews is a claim read out of an image, not a process already talking to the
 * network, so deciding against it costs nothing and cleans up nothing.
 *
 * The state lives here rather than on the service because only this flow touches it and it does not
 * outlive the dialog: an in-flight add, its ordered step list, and its log.
 *
 * An image whose manifest claims the id or the name (compared without case) of an app the core
 * already knows is refused when the record would be written: the name names the app's files and
 * its user, exactly as for a registration.
 *
 * The images of the sidecars are pulled too, so the review finds them here. Only the image of a
 * required sidecar must be pulled, an optional one that fails is only named in the log. Their container names
 * (`<alias>-<sidecar>`) are names like an alias: a new alias must not be the sidecar container of
 * another app, and a sidecar of the new app must not take the alias of another one. A new alias
 * must not be the short name a sidecar of another app answers to in its app network either. And a
 * sidecar must not be named like the alias of its own app, chosen or derived: in the app network
 * both would answer to it. That is checked as soon as the manifest is read, before the sidecar
 * images are pulled.
 *
 * When a pull fails but the image is already on this host, that image is used and the log says so.
 * An image built here, or a registry that is down, should not stop the add. Without a local image the
 * failed pull stays an error.
 */

/**
 * Pull an image, or keep the one that is already on this host when the pull fails.
 *
 * @returns `local: true` with the reason of the failed pull when the local image is used
 * @throws the error of the pull when the image is not on this host either
 */
async function pullOrUseLocal(runtime: IContainerRuntime, image: string): Promise<{ local: false } | { local: true; reason: string }> {
    try {
        await runtime.pull(image);
        return { local: false };
    } catch (error) {
        if (!await runtime.imageId(image)) {
            throw error;
        }
        return { local: true, reason: errorMessage(error) };
    }
}

/** Status of a single provisioning step, rendered as a coloured icon in the add dialog. */
export type ProvisionStepStatus = 'pending' | 'running' | 'done' | 'error';

/** One step of adding a managed app (pull → read → record). */
export interface IProvisionStep {
    key: 'pull' | 'read' | 'record';
    label: string;
    status: ProvisionStepStatus;
}

/** The polled view of an in-progress managed-app add: an ordered, persistent step list plus a
 *  human-readable log, so the UI can show what happened in which order and surface error texts. */
export interface IProvisionView {
    id: string;
    alias: string;
    steps: Array<IProvisionStep>;
    logs: Array<string>;
    overall: 'running' | 'registered' | 'failed';
    serviceId?: string;
}

/** Internal provisioning record, advanced by the background job. */
interface IProvisionRecord {
    id: string;
    alias: string;
    image: string;
    pull: ProvisionStepStatus;
    read: ProvisionStepStatus;
    record: ProvisionStepStatus;
    logs: Array<string>;
    appHid?: string;
    error?: string;
}

/**
 * The adds this core has seen, and the background jobs behind them.
 *
 * One instance, owned by the AppService — it holds the list of apps every add ends up writing to,
 * and it is the thing that has to still be there when the dialog polls again.
 */
export default class AppProvisioning {

    /** In-flight and finished adds, keyed by the alias they claimed. */
    private _records: Map<string, IProvisionRecord> = new Map();

    /** The background jobs themselves — awaited by tests, never by a request. */
    private _jobs: Map<string, Promise<void>> = new Map();

    constructor(private _service: AppService) {}

    /** Every alias an add has claimed, finished or not — a second add must not reuse one. */
    public claimedAliases(): Set<string> {
        return new Set([...this._records.values()].map((record) => record.alias));
    }

    /**
     * Forget the adds that produced this app.
     *
     * Called when its record goes: left behind, the add would keep reserving the alias against a
     * re-add and keep reporting a status for an app that no longer exists.
     */
    public forgetFor(appHid: string): void {
        for (const [id, record] of this._records) {
            if (record.appHid === appHid) {
                this._records.delete(id);
                this._jobs.delete(id);
            }
        }
    }

    /**
     * Add an app the core will manage: fetch its package and write down what it says it is.
     *
     * Nothing is started. The image is pulled, its manifest and configuration are read out of it
     * without running it, and the record that appears is built from what the package declares. What
     * the operator then reviews and installs is therefore a claim on disk, not a process that is
     * already running and talking to the network — and if they decide against it, nothing of the
     * app ever executed.
     *
     * @param input image reference, a unique network name (alias), and an optional pull source
     */
    public add(input: { image: string; name?: string; pullSource?: string }): { provisioningId: string; alias: string } {
        const runtime = this._service.containerRuntime;
        if (!runtime.available) {
            throw new AppError('runtimeUnavailable', 'Container management is disabled. Set containerRuntime.provider to "docker" to add managed apps.');
        }

        // The alias is the name the container will run under and the address other containers reach
        // it by. Derived from the image unless the caller says otherwise — the app's own name is
        // in the manifest, but that has not been read yet. An operator-chosen one is held to the
        // same rule as a manifest name (it serves the same three roles: container, hostname,
        // folder) and to uniqueness — a collision would hand it another app's credentials
        // folder and fail only at the container step, after everything was written.
        if (input.name !== undefined) {
            if (!APP_NAME_PATTERN.test(input.name)) {
                throw new AppError('badData', `"${input.name}" cannot be an app alias — lowercase letters, digits, "_", ".", "-", at most 32 characters.`);
            }
            // "-next" is the update's candidate suffix: an app under that alias would have its
            // container force-removed by any update of its "-next"-less sibling.
            if (isCandidateName(input.name)) {
                throw new AppError('badData', `"${input.name}" cannot be an app alias — "-next" is reserved for update candidates.`);
            }
            if (isNameInUse(this._takenAliases(), input.name)) {
                throw new AppError('badData', `The alias "${input.name}" is already in use by another app.`);
            }
        }
        const alias = input.name ?? this._deriveAlias(input.image);

        // Reading a package means a pull, which is slow enough to watch: the add dialog polls the
        // step list while this runs, and the POST only returns the id to poll.
        const record: IProvisionRecord = {
            id: alias,
            alias,
            image: input.image,
            pull: 'pending',
            read: 'pending',
            record: 'pending',
            logs: [],
        };
        this._records.set(alias, record);
        this._jobs.set(alias, this._run(record, { pullSource: input.pullSource }));

        return { provisioningId: alias, alias };
    }

    /** Background provisioning: pull, read the package, write the record. Never throws — a failure
     *  lands on the record as an error step and a log line the dialog can show. */
    private async _run(record: IProvisionRecord, opts: { pullSource?: string }): Promise<void> {
        const step = async <T>(key: 'pull' | 'read' | 'record', message: string, work: () => Promise<T>): Promise<T> => {
            record[key] = 'running';
            record.logs.push(message);
            const result = await work();
            record[key] = 'done';
            return result;
        };

        try {
            const pulled = await step('pull', `Pulling ${record.image}…`, () => pullOrUseLocal(this._service.containerRuntime, record.image));
            record.logs.push(pulled.local
                ? `The pull failed: ${pulled.reason}. Using the image that is already on this host.`
                : 'Image pulled.');

            const read = await step('read', 'Reading the package…', async () => {
                const readPackage = await readFromImage(this._service.containerRuntime, record.image);
                // The alias was chosen or derived before the manifest was known. A sidecar named
                // like it fails the read, before any sidecar image is pulled. Checked again when the
                // record is written, with the names of the other apps.
                assertNoSidecarNamedLikeAlias(record.alias, readPackage.manifest?.sidecars);
                return readPackage;
            });
            if (!read.manifest) {
                throw new AppError('badData', `${record.image} says nothing about what it is — an app needs a ${MANIFEST_FILE}.`);
            }
            const manifest = read.manifest;
            record.logs.push(`${manifest.label} ${manifest.version} (${manifest.name}).`);

            // The sidecar images too, so the review finds them here. Nothing of them runs. An
            // optional sidecar may fail without failing the app, so its image is tried again at the deploy.
            for (const sidecar of manifest.sidecars ?? []) {
                record.logs.push(`Pulling the sidecar image ${sidecar.image}…`);
                try {
                    const pulledSidecar = await pullOrUseLocal(this._service.containerRuntime, sidecar.image);
                    if (pulledSidecar.local) {
                        record.logs.push(`The image of the sidecar ${sidecar.label} could not be pulled: ${pulledSidecar.reason}. Using the image that is already on this host.`);
                    }
                } catch (error) {
                    if (sidecar.required !== false) {
                        throw error;
                    }
                    const reason = errorMessage(error);
                    record.logs.push(`The image of the optional sidecar ${sidecar.label} could not be pulled: ${reason}. The deploy tries it again.`);
                }
            }

            const app = await step('record', 'Writing the app record…', () =>
                this._record(manifest, record, { pullSource: opts.pullSource, configurationPath: read.configurationPath }));
            record.appHid = app._hid.toString();
            record.logs.push('Ready to be reviewed and installed. The container starts once you install it.');
        } catch (error) {
            const message = errorMessage(error);
            for (const key of ['pull', 'read', 'record'] as const) {
                if (record[key] === 'running') {
                    record[key] = 'error';
                }
            }
            record.error = message;
            record.logs.push(`Error: ${message}`);
        }
    }

    /**
     * Write the app record from what its package declares.
     *
     * The core assigns the address rather than asking for one: the alias it will run the container
     * under, and in dev the port it will publish. Everything else — who this is, which bundle it
     * owns, what version — is the manifest's word, which is the only word there is before the
     * app has ever run.
     */
    private async _record(
        manifest: IAppManifest,
        record: IProvisionRecord,
        origin: { pullSource?: string; configurationPath?: string },
    ): Promise<App> {
        const hostReachable = ContainerRuntimeService.getInstance().hostReachable;

        const existing = this._service.allApps.find((app) => app._hid.toString() === manifest.hid);
        if (existing) {
            throw new AppError('badData', `${manifest.label} is already added as "${existing.name}".`);
        }
        // The name is the identity on disk and of the app's user (`<name>.app.yml`,
        // `<name>.appInstance.yml`, `<name>@herp.app`): a second record under a taken name would
        // replace the known app's files and share its user. Compared without case, as a
        // registration is — on a case-insensitive disk those files are one.
        const manifestName = String(manifest.name ?? '').toLowerCase();
        const taken = this._service.allApps.find((app) => app.name.toLowerCase() === manifestName);
        if (taken) {
            throw new AppError('badData', `An app named "${taken.name}" already exists.`);
        }
        assertSidecarNamesFreeOf(this._usedAliases(), record.alias, manifest.sidecars);

        const values: IApp = {
            _hid: manifest.hid,
            type: 'app',
            name: manifest.name,
            label: manifest.label,
            description: manifest.description,
            bundle: manifest.bundle,
            version: manifest.version,
            // The alias is the container's one name: docker DNS resolves it, the host below is it,
            // and the config folder on this host is keyed by it. Persisted so every later container
            // run uses the name the operator chose at add time, not the manifest's.
            alias: record.alias,
            host: hostReachable ? 'localhost' : record.alias,
            port: MANAGED_APP_PORT,
            endpoints: [],
            managed: true,
            image: record.image,
            pullSource: origin.pullSource,
            // Where this app reads its own configuration — remembered so starting its container
            // never has to look into the image again.
            configurationPath: origin.configurationPath,
            installed: false,
        } as IApp;

        const app = new AppSchema().build(values);
        this._service.allApps.push(app);
        await persistApp(app.values);
        return app;
    }

    /**
     * Derive a docker-safe container alias from an image reference (last path segment, tag/digest and
     * registry stripped), made unique against the apps the core already knows.
     * e.g. `ghcr.io/acme/shipping:1.0.0` → `shipping`.
     */
    private _deriveAlias(image: string): string {
        const withoutDigest = image.split('@')[0];
        const lastSegment = withoutDigest.substring(withoutDigest.lastIndexOf('/') + 1);
        const nameOnly = lastSegment.split(':')[0];
        const cleaned = nameOnly.toLowerCase().replace(/[^a-z0-9_.-]/g, '-').replace(/^[-.]+|[-.]+$/g, '');
        // "-next" is reserved for update candidates. An image name that ends in it must not give
        // an alias whose container the update of another app would remove.
        const base = withoutCandidateSuffix(cleaned) || 'app';

        const used = this._takenAliases();

        if (!isNameInUse(used, base)) {
            return base;
        }
        let suffix = 2;
        while (isNameInUse(used, `${base}-${suffix}`)) {
            suffix += 1;
        }
        return `${base}-${suffix}`;
    }

    /**
     * Every name an app container may already live under.
     *
     * Four sources: the recorded host (the address the core calls), the *effective* container name
     * — for a managed app the alias, falling back to the name for records from before the field
     * existed, whose host is 'localhost' in dev mode and therefore says nothing — the sidecar
     * containers of the apps (see containerNamesInUse), and the aliases of adds still in flight.
     * With a container namespace the set also holds the docker names, and a new alias is checked
     * in both forms (see isNameInUse).
     */
    private _usedAliases(): Set<string> {
        const used = containerNamesInUse(this._service.allApps);
        for (const record of this._records.values()) {
            used.add(record.alias);
            used.add(appContainerName(record.alias));
        }
        return used;
    }

    /**
     * The names a new alias must not take: the used names above, and the short names the sidecars
     * of the apps answer to in their app networks. Two apps may give their sidecars the same short
     * name, so these are not in {@link _usedAliases}, which also checks sidecars.
     */
    private _takenAliases(): Set<string> {
        const taken = this._usedAliases();
        for (const name of sidecarShortNamesInUse(this._service.allApps)) {
            taken.add(name);
        }
        return taken;
    }


    /**
     * The polled view of a managed-app add: the ordered step list with per-step status, plus the
     * log. Every step is settled by the background job, so nothing has to be inferred from container
     * state any more — there is no container yet.
     */
    public async view(id: string): Promise<IProvisionView | undefined> {
        const record = this._records.get(id);
        if (!record) {
            return undefined;
        }

        const failed = [record.pull, record.read, record.record].includes('error');

        return {
            id: record.id,
            alias: record.alias,
            steps: [
                { key: 'pull', label: 'Pull image', status: record.pull },
                { key: 'read', label: 'Read the package', status: record.read },
                { key: 'record', label: 'Add the app', status: record.record },
            ],
            logs: record.logs,
            overall: failed ? 'failed' : record.appHid ? 'registered' : 'running',
            serviceId: record.appHid,
        };
    }

    /**
     * Drop a provisioning that failed, and the app record if one was written.
     *
     * Nothing was started, so there is no container to clean up — the record is all that can be
     * left behind, and only when the failure came after it was written.
     */
    public async remove(id: string): Promise<void> {
        const record = this._records.get(id);

        if (record?.appHid) {
            const index = this._service.allApps.findIndex((app) => app._hid.toString() === record.appHid);
            // An installed app is not a leftover of a failed add — removing that is uninstalling.
            if (index >= 0 && !this._service.allApps[index].values.installed) {
                await persistApp({ ...this._service.allApps[index].values, deleted: true });
                this._service.allApps.splice(index, 1);
            }
        }

        this._records.delete(id);
        this._jobs.delete(id);
    }

    /** Test seam — await a provisioning's background job (pull + run) to completion. */
    public async awaitJob(id: string): Promise<void> {
        await this._jobs.get(id);
    }
}
