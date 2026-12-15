import type { IAppDocsDelivery, IAppIcon, IAppInstallationData, IAppManifest, IAppRelease, IAppReleaseImage } from "herp-types";
import type { IAppFile } from "herp-types/app";
import { appDocsFromFiles, DEFAULT_PATHS, DOCS_INDEX_FILE, docsPathOf, iconCandidatesOf, installationDataFromManifest, MANIFEST_FILE, MAX_DOC_IMAGE_BYTES, MAX_DOC_IMAGES, MAX_RELEASE_IMAGES, migrationFeatureProblems, parseManifest, readmeCandidatesOf, releaseImageRefsOf, validateReleaseImage, validateAppIcon } from "herp-types/app";
import * as Path from 'path';
import * as Fs from 'fs';

export { MANIFEST_FILE };

/**
 * @file Read the files an app ships from its working directory: the manifest, what it delivers at
 * install (configuration, migrations, release notes), the icon, the images of the release notes,
 * and the readme and documentation it answers on `GET /install/docs` (loadAppDocs). What the files
 * mean is decided in herp-types, by the same code the core runs on an image. The SDK is strict: a
 * package mistake fails at the author's own startup, also a migration whose `feature` names no
 * feature yml of the package in its bundle.
 */

/**
 * Read and validate the manifest of the app running in `workdir`.
 *
 * A missing file is fatal, and deliberately so: everything that identifies an app — its hid, the
 * bundle it owns, the version the core compares against what is installed — lives here, and a
 * app that starts without it would register as something else or as nothing at all. Failing at
 * startup puts that in the container's log, where a packaging mistake belongs; the alternative is an
 * operator wondering why an installed app never appears.
 */
export function readManifest(workdir: string): IAppManifest {
    const file = Path.join(workdir, MANIFEST_FILE);

    if (!Fs.existsSync(file)) {
        throw new Error(
            `No ${MANIFEST_FILE} in "${workdir}". An app is described by that file — it holds the`
            + ` name, hid, bundle and version the core registers it under.`,
        );
    }

    return parseManifest(Fs.readFileSync(file, 'utf8'), file);
}


/**
 * Everything the app delivers at install, read from the folders the manifest points at.
 *
 * What the files *mean* is decided in herp-types, by the same code the core runs when it reads them
 * out of an image instead. Only the reading is here. On top, the SDK checks the key `feature` of
 * the migrations against the package: the core refuses a wrong one only at the operator's install,
 * and the author should hear about it at their own startup. All wrong lines come at once.
 */
export function loadInstallationData(manifest: IAppManifest, workdir: string): IAppInstallationData {
    const data = installationDataFromManifest(manifest, (directory) => {
        const root = Path.resolve(workdir, directory);
        return Fs.existsSync(root) ? readFilesRecursively(root, root) : undefined;
    });
    const problems = migrationFeatureProblems(data.migrations ?? [], data.configurations ?? []);
    if (problems.length > 0) {
        throw new Error(`The migrations of this package break the rules of feature:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
    }
    return data;
}


/**
 * The app's icon, read from next to the manifest — `icon.svg` / `icon.png` by convention, or
 * the path the manifest declares. Validated by the same shared gate the core applies to an image:
 * type, size, no script — a broken icon fails here, at the author's own startup, not at the
 * operator's review. An app without one simply has none.
 */
export function loadAppIcon(manifest: IAppManifest, workdir: string): IAppIcon | undefined {
    for (const candidate of iconCandidatesOf(manifest)) {
        const file = Path.resolve(workdir, candidate);
        if (!Fs.existsSync(file)) {
            continue;
        }
        return validateAppIcon(Path.basename(candidate), Fs.readFileSync(file).toString('base64'), file);
    }

    if (manifest.icon) {
        throw new Error(`"${MANIFEST_FILE}" declares icon as "${manifest.icon}", but that file does not exist`);
    }
    return undefined;
}


/**
 * The images the release notes reference, read from the releases folder.
 *
 * Only package-relative references count — an external URL is never fetched by any reader of these
 * notes, and stays the renderer's business. A referenced file that is missing fails here, at the
 * author's own startup, exactly like a declared icon: the reference is an intent, and an intent
 * that cannot be met is a broken package. Validated by the same shared gate the core applies to an
 * image read: honest bytes, sane size, no script in an svg.
 */
export function loadReleaseImages(manifest: IAppManifest, workdir: string, releases: Array<IAppRelease>): Array<IAppReleaseImage> {
    const releasesRoot = Path.resolve(workdir, manifest.paths?.releases ?? DEFAULT_PATHS.releases);
    const refs = [...new Set(releases.flatMap((release) => releaseImageRefsOf(release.notes ?? '')))];
    if (refs.length > MAX_RELEASE_IMAGES) {
        throw new Error(`The release notes reference ${refs.length} images — the limit is ${MAX_RELEASE_IMAGES}. They travel inside every review of this package.`);
    }

    return refs.map((ref) => {
        const file = Path.resolve(releasesRoot, ref);
        // The parser already refuses `..` and backslashes; this holds the line if it ever slips.
        if (!file.startsWith(releasesRoot + Path.sep)) {
            throw new Error(`A release note references "${ref}", which points outside the releases folder`);
        }
        if (!Fs.existsSync(file)) {
            throw new Error(`A release note references the image "${ref}", but that file does not exist in the releases folder`);
        }
        return validateReleaseImage(ref, Fs.readFileSync(file).toString('base64'), file);
    });
}


/**
 * The readme and the documentation, as the app answers them on `GET /install/docs`.
 *
 * Read once at startup, so a broken package fails at the author's own startup like a missing
 * release-note image. Only `*.md` files are read as text. The images the readme and the pages
 * reference are read as bytes, with a containment check, and validated by the shared gate with the
 * documentation limit. A declared docs folder without `index.md` fails too: declaring it is an
 * intent, and the core would show no documentation for it.
 */
export function loadAppDocs(manifest: IAppManifest, workdir: string): IAppDocsDelivery {
    const readmeCandidate = readmeCandidatesOf(manifest).find((candidate) => existsExactly(Path.resolve(workdir, candidate)));
    const readme = readmeCandidate
        ? { name: readmeCandidate, content: Fs.readFileSync(Path.resolve(workdir, readmeCandidate), 'utf8') }
        : undefined;

    const docsRoot = Path.resolve(workdir, docsPathOf(manifest));
    const docs = Fs.existsSync(docsRoot)
        ? readFilesRecursively(docsRoot, docsRoot, (name) => name.endsWith('.md'))
        : undefined;
    if (docs && manifest.paths?.docs && !docs.some((file) => file.name === DOCS_INDEX_FILE)) {
        throw new Error(`"${MANIFEST_FILE}" declares paths.docs as "${manifest.paths.docs}", but there is no ${DOCS_INDEX_FILE} in it`);
    }

    const files = appDocsFromFiles(manifest, { readme, docs });
    if (files.imageRefs.length > MAX_DOC_IMAGES) {
        throw new Error(`The readme and the documentation reference ${files.imageRefs.length} images. The limit is ${MAX_DOC_IMAGES}.`);
    }

    const images = files.imageRefs.map((scoped) => {
        const [scope, ...rest] = scoped.split('/');
        const ref = rest.join('/');
        const root = scope === 'docs' ? docsRoot : Path.resolve(workdir);
        const file = Path.resolve(root, ref);
        // The shared resolver already drops escapes; this holds the line if it ever slips.
        if (!file.startsWith(root + Path.sep)) {
            throw new Error(`The ${scope} references "${ref}", which points outside its folder`);
        }
        if (!Fs.existsSync(file)) {
            throw new Error(`The ${scope} references the image "${ref}", but that file does not exist`);
        }
        const image = validateReleaseImage(ref, Fs.readFileSync(file).toString('base64'), file, 'documentation image', MAX_DOC_IMAGE_BYTES);
        return { ...image, path: scoped };
    });

    return {
        ...(files.readme ? { readme: files.readme } : {}),
        ...(files.pages ? { pages: files.pages.map((page) => ({ name: page.name, content: page.content })) } : {}),
        images,
    };
}


/**
 * Whether a file exists under exactly this name. On a case-insensitive disk (macOS) `README.md`
 * would also find `Readme.md`, and the app would answer another name than it does in its container.
 */
function existsExactly(file: string): boolean {
    const directory = Path.dirname(file);
    return Fs.existsSync(directory) && Fs.readdirSync(directory).includes(Path.basename(file)) && Fs.statSync(file).isFile();
}


/**
 * Every file below a directory, named relative to it.
 *
 * Recursive because the configuration layout is the developer's to choose: subfolders are there for
 * their benefit and mean nothing to anyone reading the files. `include` keeps only the files whose
 * name it accepts (the docs folder reads only its markdown as text).
 */
function readFilesRecursively(directory: string, root: string, include?: (name: string) => boolean): Array<IAppFile> {
    const files: Array<IAppFile> = [];

    for (const entry of Fs.readdirSync(directory, { withFileTypes: true })) {
        const fullPath = Path.join(directory, entry.name);

        if (entry.isDirectory()) {
            files.push(...readFilesRecursively(fullPath, root, include));
            continue;
        }
        if (include && !include(entry.name)) {
            continue;
        }
        files.push({
            // Posix separators throughout, so a name reads the same whichever host produced it.
            name: Path.relative(root, fullPath).split(Path.sep).join('/'),
            content: Fs.readFileSync(fullPath, 'utf8'),
        });
    }

    return files;
}
