import * as yaml from 'js-yaml';
import type { IServiceInstallationData } from "../IMicroservice.js";
import type { IServiceMigration } from "../IMigration.js";
import type { IServiceRelease } from "../IServiceRelease.js";
import type { IServiceManifest } from "../IServiceManifest.js";

/**
 * @file What a service says it is, read from the files it ships.
 *
 * Shared between the service SDK and the core on purpose. Both have to make the same sense of the
 * same files, and they read them from different places: the SDK from its own working directory, the
 * core out of an image it has pulled but not started. Only the reading differs — everything about
 * what the files *mean* lives here, so the two can never drift into disagreeing about a service.
 */

/** One shipped file: its name relative to the directory it was read from, and its content. */
export interface IServiceFile {
    name: string;
    content: string;
}

/**
 * Read one of the service's directories. Returns `undefined` when the directory does not exist —
 * which is a different answer from an empty array, and the difference decides whether a declared
 * path counts as broken.
 */
export type ServiceDirectoryReader = (directory: string) => Array<IServiceFile> | undefined;

/** The file a service is described by. */
export const MANIFEST_FILE = 'manifest.yml';

/** Folder each *delivered* area falls back to when the manifest declares no path for it. */
export const DEFAULT_PATHS = {
    config: 'config',
    migrations: 'migrations',
    releases: 'releases',
} as const;

/** Folder a service writes its instance configuration to, when the manifest names none. */
export const DEFAULT_CONFIGURATION_PATH = 'configuration';

/**
 * Where a service reads and writes its own configuration, relative to its working directory.
 *
 * Deliberately apart from {@link DEFAULT_PATHS}: those three are read once at startup and a declared
 * one that is missing is a packaging mistake. This one is written to, so it is created when absent —
 * and both the service and the core resolve it through this function, which is what keeps the mount
 * and the file in the same place.
 */
export function configurationPathOf(manifest: IServiceManifest): string {
    return manifest.paths?.configuration || DEFAULT_CONFIGURATION_PATH;
}

/** Fields without which a service cannot be registered, installed or updated. */
const REQUIRED_FIELDS: Array<keyof IServiceManifest> = ['name', 'label', 'hid', 'bundle', 'version'];

/** Files that live in a configuration tree without being a configuration themselves. */
const NON_CONFIG_PATTERNS: Array<RegExp> = [
    /\.migration\.ya?ml$/,
    /(^|\/)indexes\.ya?ml$/,
];

const isYaml = (name: string): boolean => name.endsWith('.yml') || name.endsWith('.yaml');


/**
 * Validate what a manifest says, whichever way its content was obtained.
 *
 * `source` only ever appears in the error messages — it is the path or image the content came from,
 * so a packaging mistake names the thing that has to be fixed.
 */
export function parseManifest(content: string, source: string): IServiceManifest {
    const parsed = yaml.load(content);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(`"${source}" is empty or not a yml mapping`);
    }

    const manifest = parsed as IServiceManifest;
    const missing = REQUIRED_FIELDS.filter((field) => {
        const value = manifest[field];
        return typeof value !== 'string' || !value.trim();
    });
    if (missing.length) {
        throw new Error(`"${source}" is missing: ${missing.join(', ')}`);
    }

    return manifest;
}


/**
 * Everything a service delivers at install, from the folders its manifest points at.
 *
 * The three areas resolve by one rule, which is the whole of the contract: a path the manifest
 * declares must exist, a default folder that happens not to exist is silence. Declaring is an
 * intent — "my configuration is over there" — and an intent that cannot be met is a broken package,
 * caught before an install rather than during one. Not declaring is no intent at all, and a service
 * that ships no migrations should not have to say so.
 *
 * Malformed *content* in a folder that is present always throws, whichever way the path resolved.
 * Shipping half a bundle is worse than not shipping.
 */
export function installationDataFromManifest(
    manifest: IServiceManifest,
    readDirectory: ServiceDirectoryReader,
): IServiceInstallationData {
    const area = <T>(name: keyof typeof DEFAULT_PATHS, parse: (files: Array<IServiceFile>) => Array<T>): Array<T> => {
        const declared = manifest.paths?.[name];
        const directory = declared ?? DEFAULT_PATHS[name];
        const files = readDirectory(directory);

        if (files) {
            return parse(files);
        }
        if (declared) {
            throw new Error(`"${MANIFEST_FILE}" declares paths.${name} as "${declared}", but that directory does not exist`);
        }
        return [];
    };

    return {
        // Strip the manifest-only `required` flag before it reaches the core's install validation,
        // which rejects unknown keys on a permission entry.
        permissions: manifest.permissions?.map((permission) => ({
            label: permission.label,
            type: permission.type,
            schema: permission.schema,
            actions: permission.actions,
            ...(permission.fields ? { fields: permission.fields } : {}),
            ...(permission.filter !== undefined ? { filter: permission.filter } : {}),
        })),
        configurations: [...(manifest.configurations ?? []), ...area('config', parseConfigurations)],
        migrations: [...(manifest.migrations ?? []), ...area('migrations', parseMigrations)],
        releases: [...(manifest.releases ?? []), ...area('releases', parseReleases)],
    };
}


/**
 * The bundle configuration a service ships.
 *
 * Every yml is parsed with `loadAll`, so one file may hold several documents — the layout is the
 * developer's to choose, and the core only ever sees a flat list of config objects. Files the
 * configuration tree also treats as non-configuration (migrations, index definitions) are skipped
 * silently; anything else without a `type` is a mistake and says so.
 */
export function parseConfigurations(files: Array<IServiceFile>): NonNullable<IServiceInstallationData["configurations"]> {
    const configurations: NonNullable<IServiceInstallationData["configurations"]> = [];

    for (const file of files) {
        if (!isYaml(file.name) || NON_CONFIG_PATTERNS.some((pattern) => pattern.test(file.name))) {
            continue;
        }

        const documents = yaml.loadAll(file.content) as Array<Record<string, unknown>>;
        for (const document of documents) {
            if (!document || typeof document !== 'object') {
                continue; // empty document, e.g. a trailing --- separator
            }
            if (typeof document.type !== 'string' || typeof document._hid !== 'string') {
                throw new Error(`"${file.name}" holds a document without type or _hid`);
            }
            configurations.push(document as NonNullable<IServiceInstallationData["configurations"]>[number]);
        }
    }

    return configurations;
}


/**
 * The migrations a service ships, in filename order.
 *
 * Keeping these as plain yml files — the exact output of `capture-bundle` — means a service author
 * can copy, move and diff them like any other configuration file instead of maintaining a generated
 * blob inside the source. Filename order is preserved so several migrations of one version keep
 * their sequence; ordering *between* versions is the core's job, which compares them as semver.
 */
export function parseMigrations(files: Array<IServiceFile>): Array<IServiceMigration> {
    return files
        .filter((file) => isYaml(file.name))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((file) => {
            const parsed = yaml.load(file.content) as IServiceMigration;

            // A malformed migration must fail loudly: silently shipping nothing would look like a
            // successful install that configured half a bundle.
            if (!parsed || typeof parsed !== 'object' || !parsed.bundle || !Array.isArray(parsed.operations)) {
                throw new Error(`"${file.name}" is not a service migration (expected bundle, version, label, operations)`);
            }

            // Without a version the core cannot tell whether this migration is already applied, and
            // a mutative operation that runs a second time does not fail silently — it corrupts.
            if (typeof parsed.version !== 'string' || !parsed.version.trim()) {
                throw new Error(`"${file.name}" has no version — a migration must state which service version it belongs to`);
            }

            return { ...parsed, label: parsed.label ?? file.name.replace(/\.ya?ml$/, '') };
        });
}


/**
 * The release notes a service ships, one per version.
 *
 * Deliberately the least strict of the three: the file name becomes the version and the content is
 * passed on byte for byte, unread. The others throw on malformed content because a half-applied
 * bundle is worse than none — prose has no such failure mode, so nothing here can make a service
 * unusable over a typo in its own changelog.
 */
export function parseReleases(files: Array<IServiceFile>): Array<IServiceRelease> {
    return files
        .filter((file) => file.name.endsWith('.md'))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((file) => ({
            version: file.name.replace(/\.md$/, ''),
            notes: file.content,
        }));
}
