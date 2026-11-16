import type { IAppDocPage, IAppDocs, IAppDocsDelivery, IAppRelease, IAppReleaseImage, IParsedAppRelease } from 'herp-types';
import type { IAppDocsFiles, IAppFile } from 'herp-types/app';
import {
    DEFAULT_PATHS, DOCS_INDEX_FILE, MAX_DOC_IMAGE_BYTES, MAX_DOC_IMAGES, MAX_RELEASE_IMAGES, appDocsFromFiles, docsPathOf,
    parseAppDocPage, parseReleases, readmeCandidatesOf, releaseImageRefsOf, scopedImagePath, validateReleaseImage,
} from 'herp-types/app';
import Axios from 'axios';
import * as Path from 'path';
import type App from '../model/App.js';
import type { IContainerRuntime } from '../runtime/ContainerRuntime.js';
import AppError from '../AppError.js';
import { readFromEndpoint, readManifestFromImage } from './installationSource.js';
import { selectReleases } from './appReleases.js';
import { consoleWarn } from '../../utils/helper.js';

/**
 * @file The readme, the documentation and the release note of the running version, for the page of
 * one app. Read on demand and never stored.
 *
 * A managed app is read out of the image its container runs. The key is the image id from inspect
 * and not the tag. The update sweep pulls `:latest` before an update runs, and a read by tag would
 * show the docs of the waiting version while the old container still runs. Without a container the
 * tag in the record is read, keyed by the id of the local image it points at. Without that image
 * there are no docs. The answer is cached by the image id. The cache holds the promise, so requests
 * at the same time share one read, and a broken package is not read again. A failure of the
 * runtime is not cached.
 *
 * The docs folder is read only when `index.md` is there, and then only its `*.md` pages. Its images
 * are read one by one, like the readme images. A part that breaks a read limit drops out with a
 * warning, and the rest of the answer stays.
 *
 * An external app is asked on `GET /install/docs` (the SDK route) and `GET /install` (for the
 * release), with a timeout. A 404 (an older SDK) or an app that does not answer means no docs.
 *
 * The core is tolerant, the SDK is strict. An image that does not hold up is dropped with a warning
 * and its text stays. Only a declared readme or docs folder that is missing is an error.
 */

/** What getAppDocs needs from the app service. */
export interface IAppDocsHost {
    requireAppById(id: string): App;
    readonly containerRuntime: IContainerRuntime;
    /** The answers by image id, as promises. */
    readonly docsCache: Map<string, Promise<IAppDocs>>;
}

/** How many image ids the cache keeps. Old ids stay behind after every update. */
const MAX_CACHED_DOCS = 32;

/** How long the core waits for an external app. */
const EXTERNAL_TIMEOUT = 5000;

/** Failures that say something about the runtime and not about the package. They are not cached. */
const TRANSIENT_FAILURES = ['runtimeError', 'runtimeUnavailable', 'noConnection'];

/** The readme, the documentation and the release of the running version of one app. */
export async function getAppDocs(host: IAppDocsHost, id: string): Promise<IAppDocs> {
    const app = host.requireAppById(id);
    return app.managed ? managedDocs(host, app) : externalDocs(app);
}


async function managedDocs(host: IAppDocsHost, app: App): Promise<IAppDocs> {
    const runtime = host.containerRuntime;
    const imageId = await runningImageId(runtime, app)
        ?? (app.image ? await runtime.imageId(String(app.image)) : undefined);
    if (!imageId) {
        // No container and no local image: there is nothing to read.
        return { images: [] };
    }

    const cached = host.docsCache.get(imageId);
    if (cached) {
        return cached;
    }

    const docs = readDocsFromImage(runtime, imageId);
    host.docsCache.set(imageId, docs);
    // A map keeps its insertion order, so the first key is the oldest.
    if (host.docsCache.size > MAX_CACHED_DOCS) {
        host.docsCache.delete(host.docsCache.keys().next().value as string);
    }
    docs.catch((e: unknown) => {
        if (e instanceof AppError && TRANSIENT_FAILURES.includes(e.status) && host.docsCache.get(imageId) === docs) {
            host.docsCache.delete(imageId);
        }
    });
    return docs;
}

/** The id of the image the app's container runs, or undefined without a container. */
async function runningImageId(runtime: IContainerRuntime, app: App): Promise<string | undefined> {
    if (!app.containerId) {
        return undefined;
    }
    try {
        return (await runtime.inspect(app.containerId)).imageId;
    } catch {
        return undefined;
    }
}

/**
 * Read readme, `docs/index.md` and releases folder out of an image in one batch. Then the pages of
 * the docs folder, only when `index.md` is there (or the folder is declared, to know it exists).
 * Then the images the readme and the pages reference, as single files.
 */
async function readDocsFromImage(runtime: IContainerRuntime, image: string): Promise<IAppDocs> {
    const workdir = (await runtime.workingDirectory(image)) || '/';
    const manifest = await readManifestFromImage(runtime, image);

    const readmeCandidates = readmeCandidatesOf(manifest)
        .map((candidate) => ({ candidate, absolute: Path.posix.resolve(workdir, candidate) }));
    const docsDirectory = Path.posix.resolve(workdir, docsPathOf(manifest));
    const docsIndex = Path.posix.join(docsDirectory, DOCS_INDEX_FILE);
    const releasesDirectory = Path.posix.resolve(workdir, manifest.paths?.releases ?? DEFAULT_PATHS.releases);
    const contents = await runtime.readFiles(image, [
        ...readmeCandidates.map((entry) => entry.absolute),
        docsIndex,
        releasesDirectory,
    ]);

    let readme: IAppFile | undefined;
    for (const { candidate, absolute } of readmeCandidates) {
        const file = contents.get(absolute)?.[0];
        if (file) {
            readme = { name: candidate, content: textOf(file) };
            break;
        }
    }

    const index = contents.get(docsIndex)?.[0];
    const docsFiles = index || manifest.paths?.docs
        ? await readDocsPages(runtime, image, docsDirectory, index)
        : undefined;

    const files = packageError(() => appDocsFromFiles(manifest, { readme, docs: docsFiles }));
    const refs = limitedRefs(files, image);

    // Readme refs are relative to the working directory, docs refs to the docs folder.
    const pathOf = (scoped: string): string => scoped.startsWith('readme/')
        ? Path.posix.join(workdir, scoped.slice('readme/'.length))
        : Path.posix.join(docsDirectory, scoped.slice('docs/'.length));
    const imageFiles = await readSingleFiles(runtime, image, refs.map(pathOf));

    const images: Array<IAppReleaseImage> = [];
    for (const scoped of refs) {
        const ref = scoped.slice(scoped.indexOf('/') + 1);
        const found = docImage(scoped, ref, imageFiles.get(pathOf(scoped)), image);
        if (found) {
            images.push(found);
        }
    }

    const releaseFiles = contents.get(releasesDirectory) ?? [];
    const releases = [...(manifest.releases ?? []), ...parseReleases(releaseFiles)];
    const release = releaseOf(releases, manifest.version);
    if (release) {
        images.push(...releaseImages(release, (ref) => releaseFiles.find((entry) => entry.name === ref), image));
    }

    return docsAnswer(files, release, images);
}

/**
 * The `*.md` pages of the docs folder, or undefined when the folder does not exist. A folder that
 * breaks a read limit counts as one without pages: the documentation drops out with a warning, and
 * the readme and the release note stay.
 */
async function readDocsPages(
    runtime: IContainerRuntime,
    image: string,
    docsDirectory: string,
    index: IAppFile | undefined,
): Promise<Array<IAppFile> | undefined> {
    let pages: Array<IAppFile> | undefined;
    try {
        pages = (await runtime.readFiles(image, [docsDirectory], { only: (name) => name.endsWith('.md') })).get(docsDirectory);
    } catch (e) {
        if (!(e instanceof AppError) || e.status !== 'badData') {
            throw e;
        }
        consoleWarn(`${image}: the documentation is left out. ${e.message}`);
        return [];
    }
    // The read stops after a number of entries. The index page was read on its own, so it is not lost.
    if (pages && index && !pages.some((page) => page.name === DOCS_INDEX_FILE)) {
        pages = [{ ...index, name: DOCS_INDEX_FILE }, ...pages];
    }
    return pages;
}

/**
 * Read single files, by absolute path. A path that is not a single file (a folder), or that breaks
 * a read limit, is left out with a warning, and the others are still read.
 */
async function readSingleFiles(runtime: IContainerRuntime, image: string, paths: Array<string>): Promise<Map<string, IAppFile>> {
    const found = new Map<string, IAppFile>();
    if (!paths.length) {
        return found;
    }

    const keep = (contents: Map<string, Array<IAppFile>>) => {
        for (const [path, files] of contents) {
            const name = path.split('/').pop();
            if (files.length === 1 && files[0].name === name) {
                found.set(path, files[0]);
            }
        }
    };

    try {
        keep(await runtime.readFiles(image, paths));
    } catch (e) {
        if (!(e instanceof AppError) || e.status !== 'badData') {
            throw e;
        }
        // One path broke the batch. Read them one by one, so only that one drops out.
        for (const path of paths) {
            try {
                keep(await runtime.readFiles(image, [path]));
            } catch (single) {
                if (!(single instanceof AppError) || single.status !== 'badData') {
                    throw single;
                }
                consoleWarn(`${image}: "${path}" is left out. ${single.message}`);
            }
        }
    }
    return found;
}


async function externalDocs(app: App): Promise<IAppDocs> {
    const [delivery, installation] = await Promise.all([
        Axios.get<IAppDocsDelivery>(`http://${app.host}:${app.port}/install/docs`, { timeout: EXTERNAL_TIMEOUT })
            .then((response) => response.data)
            .catch(() => undefined),
        readFromEndpoint(String(app.host), Number(app.port), { timeout: EXTERNAL_TIMEOUT })
            .catch(() => undefined),
    ]);
    const source = `${app.name ?? app.host}`;

    let files: IAppDocsFiles = { imageRefs: [] };
    if (delivery && typeof delivery === 'object') {
        // The SDK checked the declared paths at its own startup. Here only what came is read,
        // so no declared path goes in.
        files = appDocsFromFiles({}, {
            readme: isTextFile(delivery.readme) ? delivery.readme : undefined,
            docs: Array.isArray(delivery.pages) ? delivery.pages.filter(isTextFile) : undefined,
        });
    }

    // Only the images the text references, validated like an image read.
    const delivered = Array.isArray(delivery?.images) ? delivery.images : [];
    const images: Array<IAppReleaseImage> = [];
    for (const scoped of limitedRefs(files, source)) {
        const raw = delivered.find((entry) => entry?.path === scoped);
        const file = raw && typeof raw.content === 'string' ? { name: scoped, content: raw.content, encoding: 'base64' as const } : undefined;
        const image = docImage(scoped, scoped.slice(scoped.indexOf('/') + 1), file, source);
        if (image) {
            images.push(image);
        }
    }

    const release = releaseOf(installation?.data.releases, String(app.version ?? ''));
    if (release) {
        const shipped = installation?.releaseImages ?? [];
        images.push(...releaseImages(
            release,
            (ref) => {
                const image = shipped.find((entry) => entry.path === ref);
                return image ? { name: ref, content: image.content, encoding: 'base64' } : undefined;
            },
            source,
        ));
    }

    return docsAnswer(files, release, images);
}


/** The release note of exactly this version, the way a fresh install selects it. */
function releaseOf(releases: Array<IAppRelease> | undefined, version: string): IParsedAppRelease | undefined {
    return version ? selectReleases(releases, { to: version })[0] : undefined;
}

/** The images a release note references, scoped `release/`, dropped with a warning when they do not hold up. */
function releaseImages(
    release: IParsedAppRelease,
    find: (ref: string) => IAppFile | undefined,
    source: string,
): Array<IAppReleaseImage> {
    const images: Array<IAppReleaseImage> = [];
    for (const ref of releaseImageRefsOf(release.body).slice(0, MAX_RELEASE_IMAGES)) {
        const file = find(ref);
        if (!file) {
            consoleWarn(`${source}: the release note of ${release.version} references the image "${ref}", which the package does not ship.`);
            continue;
        }
        try {
            images.push({ ...validateReleaseImage(ref, base64Of(file), `${source}:${ref}`), path: scopedImagePath('release', ref) });
        } catch (e) {
            consoleWarn(`${source}: release-note image "${ref}" was dropped. ${e instanceof Error ? e.message : String(e)}`);
        }
    }
    return images;
}

/** One image of readme or docs, validated, or undefined with a warning. */
function docImage(scoped: string, ref: string, file: IAppFile | undefined, source: string): IAppReleaseImage | undefined {
    if (!file) {
        consoleWarn(`${source}: the documentation references the image "${scoped}", which the package does not ship. It shows as its alt text.`);
        return undefined;
    }
    try {
        const image = validateReleaseImage(ref, base64Of(file), `${source}:${scoped}`, 'documentation image', MAX_DOC_IMAGE_BYTES);
        return { ...image, path: scoped };
    } catch (e) {
        consoleWarn(`${source}: documentation image "${scoped}" was dropped. ${e instanceof Error ? e.message : String(e)}`);
        return undefined;
    }
}

/** The refs, at most MAX_DOC_IMAGES of them. */
function limitedRefs(files: IAppDocsFiles, source: string): Array<string> {
    if (files.imageRefs.length > MAX_DOC_IMAGES) {
        consoleWarn(`${source}: the readme and the documentation reference ${files.imageRefs.length} images. Only the first ${MAX_DOC_IMAGES} are shown.`);
    }
    return files.imageRefs.slice(0, MAX_DOC_IMAGES);
}

/** Put the parts together. A part the app does not ship is left out. */
function docsAnswer(files: IAppDocsFiles, release: IParsedAppRelease | undefined, images: Array<IAppReleaseImage>): IAppDocs {
    const parse = (file: IAppFile): IAppDocPage => parseAppDocPage(file, (message) => consoleWarn(`Documentation page "${file.name}" has ${message}`));
    return {
        ...(files.readme ? { readme: parse(files.readme) } : {}),
        ...(files.pages ? { documentation: { pages: files.pages.map(parse) } } : {}),
        ...(release ? { release } : {}),
        images,
    };
}

/** A package mistake (a declared path that is missing) as the error the page shows. */
function packageError<T>(read: () => T): T {
    try {
        return read();
    } catch (e) {
        throw new AppError('badData', e instanceof Error ? e.message : String(e));
    }
}

function isTextFile(value: unknown): value is { name: string; content: string } {
    return !!value && typeof value === 'object'
        && typeof (value as { name?: unknown }).name === 'string'
        && typeof (value as { content?: unknown }).content === 'string';
}

function textOf(file: IAppFile): string {
    return file.encoding === 'base64' ? Buffer.from(file.content, 'base64').toString('utf8') : file.content;
}

function base64Of(file: IAppFile): string {
    return file.encoding === 'base64' ? file.content : Buffer.from(file.content, 'utf8').toString('base64');
}
