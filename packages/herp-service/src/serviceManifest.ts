import type { IServiceIcon, IServiceInstallationData, IServiceManifest, IServiceRelease, IServiceReleaseImage } from "herp-types";
import type { IServiceFile } from "herp-types/service";
import { DEFAULT_PATHS, iconCandidatesOf, installationDataFromManifest, MANIFEST_FILE, MAX_RELEASE_IMAGES, parseManifest, releaseImageRefsOf, validateReleaseImage, validateServiceIcon } from "herp-types/service";
import * as Path from 'path';
import * as Fs from 'fs';

export { MANIFEST_FILE };

/**
 * Read and validate the manifest of the service running in `workdir`.
 *
 * A missing file is fatal, and deliberately so: everything that identifies a service — its hid, the
 * bundle it owns, the version the core compares against what is installed — lives here, and a
 * service that starts without it would register as something else or as nothing at all. Failing at
 * startup puts that in the container's log, where a packaging mistake belongs; the alternative is an
 * operator wondering why an installed service never appears.
 */
export function readManifest(workdir: string): IServiceManifest {
    const file = Path.join(workdir, MANIFEST_FILE);

    if (!Fs.existsSync(file)) {
        throw new Error(
            `No ${MANIFEST_FILE} in "${workdir}". A service is described by that file — it holds the`
            + ` name, hid, bundle and version the core registers it under.`,
        );
    }

    return parseManifest(Fs.readFileSync(file, 'utf8'), file);
}


/**
 * Everything the service delivers at install, read from the folders the manifest points at.
 *
 * What the files *mean* is decided in herp-types, by the same code the core runs when it reads them
 * out of an image instead. Only the reading is here.
 */
export function loadInstallationData(manifest: IServiceManifest, workdir: string): IServiceInstallationData {
    return installationDataFromManifest(manifest, (directory) => {
        const root = Path.resolve(workdir, directory);
        return Fs.existsSync(root) ? readFilesRecursively(root, root) : undefined;
    });
}


/**
 * The service's icon, read from next to the manifest — `icon.svg` / `icon.png` by convention, or
 * the path the manifest declares. Validated by the same shared gate the core applies to an image:
 * type, size, no script — a broken icon fails here, at the author's own startup, not at the
 * operator's review. A service without one simply has none.
 */
export function loadServiceIcon(manifest: IServiceManifest, workdir: string): IServiceIcon | undefined {
    for (const candidate of iconCandidatesOf(manifest)) {
        const file = Path.resolve(workdir, candidate);
        if (!Fs.existsSync(file)) {
            continue;
        }
        return validateServiceIcon(Path.basename(candidate), Fs.readFileSync(file).toString('base64'), file);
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
export function loadReleaseImages(manifest: IServiceManifest, workdir: string, releases: Array<IServiceRelease>): Array<IServiceReleaseImage> {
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
 * Every file below a directory, named relative to it.
 *
 * Recursive because the configuration layout is the developer's to choose: subfolders are there for
 * their benefit and mean nothing to anyone reading the files.
 */
function readFilesRecursively(directory: string, root: string): Array<IServiceFile> {
    const files: Array<IServiceFile> = [];

    for (const entry of Fs.readdirSync(directory, { withFileTypes: true })) {
        const fullPath = Path.join(directory, entry.name);

        if (entry.isDirectory()) {
            files.push(...readFilesRecursively(fullPath, root));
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
