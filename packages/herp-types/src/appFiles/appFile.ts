import type { IAppManifest } from "../IAppManifest.js";

/**
 * @file The basic words for the files an app ships.
 * One shipped file, the reader for a folder, the name of the manifest file
 * and the default folders. Also where an app keeps its own configuration.
 */

/** One shipped file: its name relative to the directory it was read from, and its content. */
export interface IAppFile {
    name: string;
    content: string;
    /** How `content` is encoded. Absent means utf8 text; `base64` carries binary (a png icon). */
    encoding?: 'base64';
}

/**
 * Read one of the app's directories. Returns `undefined` when the directory does not exist —
 * which is a different answer from an empty array, and the difference decides whether a declared
 * path counts as broken.
 */
export type AppDirectoryReader = (directory: string) => Array<IAppFile> | undefined;

/** The file an app is described by. */
export const MANIFEST_FILE = 'manifest.yml';

/**
 * Folder each *delivered* area falls back to when the manifest declares no path for it.
 *
 * The docs folder is not one of them on purpose (see `docsPathOf`): every image read for an install,
 * a review or an update reads these folders, and a large docs folder would break all three.
 */
export const DEFAULT_PATHS = {
    config: 'config',
    migrations: 'migrations',
    releases: 'releases',
} as const;

/** Folder an app writes its instance configuration to, when the manifest names none. */
export const DEFAULT_CONFIGURATION_PATH = 'configuration';

/**
 * Where an app reads and writes its own configuration, relative to its working directory.
 *
 * Deliberately apart from {@link DEFAULT_PATHS}: those three are read once at startup and a declared
 * one that is missing is a packaging mistake. This one is written to, so it is created when absent —
 * and both the app and the core resolve it through this function, which is what keeps the mount
 * and the file in the same place.
 */
export function configurationPathOf(manifest: IAppManifest): string {
    return manifest.paths?.configuration || DEFAULT_CONFIGURATION_PATH;
}
