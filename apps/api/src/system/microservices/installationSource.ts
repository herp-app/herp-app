import type { IServiceManifest } from 'herp-types';
import type { IServiceFile } from 'herp-types/service';
import { configurationPathOf, installationDataFromManifest, DEFAULT_PATHS, MANIFEST_FILE, parseManifest } from 'herp-types/service';
import Axios from 'axios';
import * as Path from 'path';
import type { IMicroserviceInstallation } from './MicroserviceService.js';
import type { IContainerRuntime } from './runtime/ContainerRuntime.js';
import { MicroserviceInstallSchema } from './MicroserviceInstallSchema.js';
import ServiceError from './ServiceError.js';

/**
 * @file Where the core gets a service's installation data from.
 *
 * There are two answers today and a third coming, and the rest of the install has no business
 * knowing which one it got. A service the operator runs themselves is asked over its endpoint,
 * because there is nothing else to ask. A service whose container the core manages is read out of
 * its image, before it has run — which is the whole point: an operator gets to see what a service
 * would install without its code having executed once. A hosted service will be the first again,
 * only under a versioned path.
 *
 * Both answers carry the manifest, so the caller can identify a service it has never spoken to.
 */

/** What a source answers: what the service says it is, and what it would install. */
export interface IInstallationRead {
    /** Absent only for a service built before manifests existed; then the registration names it. */
    manifest?: IServiceManifest;
    data: IMicroserviceInstallation;
    /**
     * Absolute path inside the container where the service keeps its own configuration, which the
     * core bind-mounts. Only the image knows it — it is the manifest's `paths.configuration` resolved
     * against the image's working directory — so only that source answers it.
     */
    configurationPath?: string;
}


/**
 * Ask a running service what it would install.
 *
 * The only way to ask a service the core does not run, and the reason `/install` stays: a service
 * started by hand or hosted elsewhere has no image to read.
 */
export async function readFromEndpoint(host: string, port: number): Promise<IInstallationRead> {
    const response = await Axios.get<IMicroserviceInstallation>(`http://${host}:${port}/install`).catch(() => {
        throw new ServiceError('noConnection', 'no connection to service');
    });

    if (!response.data) {
        throw new ServiceError('badData', JSON.stringify(response));
    }

    return validate(response.data);
}


/**
 * What an image says it is.
 *
 * Separate from reading the whole package because the question "is there a newer version?" is asked
 * far more often than "what would it install?", and it is answered by one file.
 */
export async function readManifestFromImage(runtime: IContainerRuntime, image: string): Promise<IServiceManifest> {
    const workdir = (await runtime.workingDirectory(image)) || '/';
    const manifestPath = Path.posix.join(workdir, MANIFEST_FILE);

    const files = (await runtime.readFiles(image, [manifestPath])).get(manifestPath);
    if (!files?.length) {
        throw new ServiceError(
            'badData',
            `The image ${image} holds no ${MANIFEST_FILE} in its working directory (${workdir}), so there is nothing that says what this service is.`,
        );
    }

    return parseManifest(files[0].content, `${image}:${manifestPath}`);
}


/**
 * Read what an image would install, without running it.
 *
 * The manifest names the folders and the folders hold the configuration, so it is fetched first —
 * it decides which paths the second pass asks for. Everything the image says is treated as a claim
 * and validated exactly like an endpoint's answer, because it comes from the same kind of place:
 * someone else's registry.
 */
export async function readFromImage(runtime: IContainerRuntime, image: string): Promise<IInstallationRead> {
    const workdir = (await runtime.workingDirectory(image)) || '/';
    const manifest = await readManifestFromImage(runtime, image);

    // One round trip for all three areas: which folders to ask for is the manifest's to say, and it
    // has just said it.
    const directories = new Map<string, string>();
    for (const area of Object.keys(DEFAULT_PATHS) as Array<keyof typeof DEFAULT_PATHS>) {
        const declared = manifest.paths?.[area] ?? DEFAULT_PATHS[area];
        directories.set(declared, Path.posix.join(workdir, declared));
    }
    const contents = await runtime.readFiles(image, [...directories.values()]);

    const read = (directory: string): Array<IServiceFile> | undefined => {
        const absolute = directories.get(directory);
        return absolute ? contents.get(absolute) : undefined;
    };

    const data = installationDataFromManifest(manifest, read);
    return {
        ...validate({
            manifest,
            configurations: data.configurations ?? [],
            permissions: data.permissions ?? [],
            migrations: data.migrations,
            releases: data.releases,
        }),
        // Outside the validated payload on purpose: it is not something the service delivers, it is
        // something the core worked out about the image so it can mount where the service reads.
        configurationPath: Path.posix.resolve(workdir, configurationPathOf(manifest)),
    };
}


/**
 * Check an answer before anything is done with it.
 *
 * Takes `unknown` because that is what it is at this point — one source is someone else's registry,
 * the other an http endpoint, and neither gets to skip this. The Joi schema rejects unknown keys,
 * which is what keeps a service from smuggling a field past the install into a config object.
 */
function validate(data: unknown): IInstallationRead {
    const valid = MicroserviceInstallSchema.validate(data);
    if (valid.error) {
        throw new ServiceError('badData', valid.error.annotate());
    }

    const { manifest, ...installation } = valid.value as IMicroserviceInstallation & { manifest?: IServiceManifest };
    return { manifest, data: installation };
}
