import type { IAppIcon, IAppManifest, IAppReleaseImage } from 'herp-types';
import type { IAppFile } from 'herp-types/app';
import { assertSidecarBlock, configurationPathOf, iconCandidatesOf, installationDataFromManifest, DEFAULT_PATHS, MANIFEST_FILE, MAX_RELEASE_IMAGES, parseManifest, releaseImageRefsOf, validateReleaseImage, validateAppIcon } from 'herp-types/app';
import Axios from 'axios';
import * as Path from 'path';
import type { IAppInstallation } from '../AppService.js';
import type { IContainerRuntime } from '../runtime/ContainerRuntime.js';
import { AppInstallSchema } from '../model/AppInstallSchema.js';
import AppError from '../AppError.js';
import { consoleWarn } from '../../utils/helper.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file Where the core gets an app's installation data from.
 *
 * There are two answers today and a third coming, and the rest of the install has no business
 * knowing which one it got. An app the operator runs themselves is asked over its endpoint,
 * because there is nothing else to ask. An app whose container the core manages is read out of
 * its image, before it has run — which is the whole point: an operator gets to see what an app
 * would install without its code having executed once. A hosted app will be the first again,
 * only under a versioned path.
 *
 * Both answers carry the manifest, so the caller can identify an app it has never spoken to, and
 * both carry the manifest's `actAsUser` inside the consented payload — and only when it is true.
 * The sidecars and volumes ride inside the payload too, only when there are some, so the consent
 * checksum covers them without any change to the checksum itself.
 */

/** What a source answers: what the app says it is, and what it would install. */
export interface IInstallationRead {
    /** Absent only for an app built before manifests existed; then the registration names it. */
    manifest?: IAppManifest;
    data: IAppInstallation;
    /**
     * Absolute path inside the container where the app keeps its own configuration, which the
     * core bind-mounts. Only the image knows it — it is the manifest's `paths.configuration` resolved
     * against the image's working directory — so only that source answers it.
     */
    configurationPath?: string;
    /**
     * The app's icon, when it ships one. Outside `data` like the manifest: cosmetic identity,
     * deliberately not part of what the consent checksum covers.
     */
    icon?: IAppIcon;
    /**
     * The images the release notes reference, delivered with the package. Outside `data` like the
     * icon: illustration, and a review renders them instead of ever fetching anything external.
     */
    releaseImages?: Array<IAppReleaseImage>;
}


/**
 * How long a running app may take to answer with its package, where a reader cannot wait as long as
 * it takes: the run lock of the app is held meanwhile, or the run of another app waits for it.
 */
export const PACKAGE_READ_TIMEOUT_MS = 5000;

/**
 * Ask a running app what it would install.
 *
 * The only way to ask an app the core does not run, and the reason `/install` stays: an app
 * started by hand or hosted elsewhere has no image to read. `timeout` bounds a read that only
 * shows something (the docs of the app page); an install waits as long as it takes.
 */
export async function readFromEndpoint(host: string, port: number, options?: { timeout?: number }): Promise<IInstallationRead> {
    const response = await Axios.get<IAppInstallation>(`http://${host}:${port}/install`, options?.timeout ? { timeout: options.timeout } : undefined).catch(() => {
        throw new AppError('noConnection', 'no connection to app');
    });

    if (!response.data) {
        throw new AppError('badData', JSON.stringify(response));
    }

    return validate(response.data);
}


/**
 * What an image says it is.
 *
 * Separate from reading the whole package because the question "is there a newer version?" is asked
 * far more often than "what would it install?", and it is answered by one file.
 */
export async function readManifestFromImage(runtime: IContainerRuntime, image: string): Promise<IAppManifest> {
    const workdir = (await runtime.workingDirectory(image)) || '/';
    const manifestPath = Path.posix.join(workdir, MANIFEST_FILE);

    const files = (await runtime.readFiles(image, [manifestPath])).get(manifestPath);
    if (!files?.length) {
        throw new AppError(
            'badData',
            `The image ${image} holds no ${MANIFEST_FILE} in its working directory (${workdir}), so there is nothing that says what this app is.`,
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

    // One round trip for everything: which folders to ask for is the manifest's to say, and it
    // has just said it — the icon candidates ride in the same batch.
    const directories = new Map<string, string>();
    for (const area of Object.keys(DEFAULT_PATHS) as Array<keyof typeof DEFAULT_PATHS>) {
        const declared = manifest.paths?.[area] ?? DEFAULT_PATHS[area];
        directories.set(declared, Path.posix.join(workdir, declared));
    }
    // resolve, not join: a declared absolute path means that path, the same way
    // `paths.configuration` is treated below — and the same way the SDK reads it from disk.
    const iconCandidates = iconCandidatesOf(manifest)
        .map((candidate) => ({ candidate, absolute: Path.posix.resolve(workdir, candidate) }));
    const contents = await runtime.readFiles(image, [
        ...directories.values(),
        ...iconCandidates.map((entry) => entry.absolute),
    ]);

    // The first candidate that is there wins; a DECLARED icon that is missing fails the package,
    // an absent conventional one is simply an app without an icon.
    let icon: IAppIcon | undefined;
    for (const { candidate, absolute } of iconCandidates) {
        const file = contents.get(absolute)?.[0];
        if (!file) {
            continue;
        }
        const base64 = file.encoding === 'base64' ? file.content : Buffer.from(file.content, 'utf8').toString('base64');
        try {
            icon = validateAppIcon(Path.posix.basename(candidate), base64, `${image}:${candidate}`);
        } catch (e) {
            throw new AppError('badData', errorMessage(e));
        }
        break;
    }
    if (!icon && manifest.icon) {
        throw new AppError('badData', `"${MANIFEST_FILE}" declares icon as "${manifest.icon}", but that file is not in the image`);
    }

    const read = (directory: string): Array<IAppFile> | undefined => {
        const absolute = directories.get(directory);
        return absolute ? contents.get(absolute) : undefined;
    };

    const data = installationDataFromManifest(manifest, read);

    // The images the notes reference are already in hand — the releases folder came in the same
    // batch. Tolerant on purpose, unlike the SDK's author-side gate: notes are prose, a package's
    // whole history rides along, and a ref some years-old note cannot serve must not make the
    // package unreadable — the renderer shows the alt text, the log names what was dropped.
    const releaseFiles = read(manifest.paths?.releases ?? DEFAULT_PATHS.releases) ?? [];
    const refs = [...new Set((data.releases ?? []).flatMap((release) => releaseImageRefsOf(release.notes ?? '')))];
    if (refs.length > MAX_RELEASE_IMAGES) {
        consoleWarn(`${image}: the release notes reference ${refs.length} images — only the first ${MAX_RELEASE_IMAGES} travel with a review.`);
    }
    const releaseImages: Array<IAppReleaseImage> = [];
    for (const ref of refs.slice(0, MAX_RELEASE_IMAGES)) {
        const file = releaseFiles.find((entry) => entry.name === ref);
        if (!file) {
            consoleWarn(`${image}: a release note references the image "${ref}", but that file is not in the image's releases folder — it renders as its alt text.`);
            continue;
        }
        const base64 = file.encoding === 'base64' ? file.content : Buffer.from(file.content, 'utf8').toString('base64');
        try {
            releaseImages.push(validateReleaseImage(ref, base64, `${image}:${ref}`));
        } catch (e) {
            consoleWarn(`${image}: release-note image "${ref}" was dropped — ${errorMessage(e)}`);
        }
    }

    return {
        ...validate({
            manifest,
            configurations: data.configurations ?? [],
            // Only when the package asks for some, exactly as the SDK answers over the endpoint:
            // an empty array hashes differently from no key at all, and a consent an app recorded
            // in one environment has to still be the consent in the next.
            ...(data.permissions !== undefined ? { permissions: data.permissions } : {}),
            ...(data.userRolePermissions !== undefined ? { userRolePermissions: data.userRolePermissions } : {}),
            migrations: data.migrations,
            releases: data.releases,
            actAsUser: data.actAsUser,
            ...(data.publicApi !== undefined ? { publicApi: data.publicApi } : {}),
            ...(data.sidecars !== undefined ? { sidecars: data.sidecars } : {}),
            ...(data.volumes !== undefined ? { volumes: data.volumes } : {}),
        }),
        // Outside the validated payload on purpose: it is not something the app delivers, it is
        // something the core worked out about the image so it can mount where the app reads.
        configurationPath: Path.posix.resolve(workdir, configurationPathOf(manifest)),
        icon,
        releaseImages,
    };
}


/**
 * Check an answer before anything is done with it.
 *
 * Takes `unknown` because that is what it is at this point — one source is someone else's registry,
 * the other an http endpoint, and neither gets to skip this. The Joi schema rejects unknown keys,
 * which is what keeps an app from smuggling a field past the install into a config object.
 */
function validate(data: unknown): IInstallationRead {
    const valid = AppInstallSchema.validate(data);
    if (valid.error) {
        throw new AppError('badData', valid.error.annotate());
    }
    // The sidecar rules of herp-types, for an endpoint answer as much as for an image.
    try {
        assertSidecarBlock(valid.value as { sidecars?: unknown; volumes?: unknown }, 'the install answer of the app');
    } catch (e) {
        throw new AppError('badData', errorMessage(e));
    }

    // Manifest, icon and note images travel alongside the installation, never inside it: identity
    // and illustration, and the consent checksum must cover what an app DOES, not what it looks
    // like. Both are re-validated here — an external app's answer is as untrusted as an image.
    const { manifest, icon: rawIcon, releaseImages: rawReleaseImages, actAsUser, ...rest } = valid.value as IAppInstallation
        & { manifest?: IAppManifest; icon?: IAppIcon; releaseImages?: Array<IAppReleaseImage> };
    // The ask to act as the user is kept only when made: an explicit `false` hashes like a
    // package that never mentions it, so it changes no digest the operator already consented to.
    const installation: IAppInstallation = actAsUser === true ? { ...rest, actAsUser: true } : rest;

    let icon: IAppIcon | undefined;
    if (rawIcon) {
        try {
            icon = validateAppIcon(rawIcon.filename, rawIcon.content, 'the app\'s install answer');
        } catch (e) {
            throw new AppError('badData', errorMessage(e));
        }
    }

    // Tolerant like the image read: an illustration that does not hold up is dropped with a named
    // warning and its note renders the alt text — prose must never make a package unreadable.
    let releaseImages: Array<IAppReleaseImage> | undefined;
    if (rawReleaseImages?.length) {
        if (rawReleaseImages.length > MAX_RELEASE_IMAGES) {
            consoleWarn(`The app delivers ${rawReleaseImages.length} release-note images — only the first ${MAX_RELEASE_IMAGES} travel with a review.`);
        }
        releaseImages = [];
        for (const raw of rawReleaseImages.slice(0, MAX_RELEASE_IMAGES)) {
            try {
                releaseImages.push(validateReleaseImage(raw.path, raw.content, 'the app\'s install answer'));
            } catch (e) {
                consoleWarn(`Release-note image "${raw.path}" was dropped — ${errorMessage(e)}`);
            }
        }
    }

    return { manifest, data: installation, icon, releaseImages };
}
