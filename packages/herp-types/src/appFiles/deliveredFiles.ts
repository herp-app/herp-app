import * as yaml from 'js-yaml';
import type { IAppInstallationData } from "../IApp.js";
import type { IAppMigration } from "../IMigration.js";
import type { IAppRelease } from "../IAppRelease.js";
import type { IAppManifest, IAppManifestPermission } from "../IAppManifest.js";
import type { AppDirectoryReader, IAppFile } from "./appFile.js";
import { DEFAULT_PATHS, MANIFEST_FILE } from "./appFile.js";
import { sidecarBlockOf } from "./manifestSidecars.js";
import { SEMVER_PATTERN, semverGreater } from "./semver.js";
import { assertNoAliasBomb } from "./yamlAliasGuard.js";

/**
 * @file What an app delivers at install, read from its folders.
 * `installationDataFromManifest` is the entry. It collects the configurations,
 * migrations and release notes and adds what the manifest itself declares (its permissions,
 * what it gives the default user role, its asks).
 * The three parsers for the folders are here too.
 */

/** Files that live in a configuration tree without being a configuration themselves. */
const NON_CONFIG_PATTERNS: Array<RegExp> = [
    /\.migration\.ya?ml$/,
    /(^|\/)indexes\.ya?ml$/,
];

const isYaml = (name: string): boolean => name.endsWith('.yml') || name.endsWith('.yaml');


/**
 * Everything an app delivers at install, from the folders its manifest points at.
 *
 * The three areas resolve by one rule, which is the whole of the contract: a path the manifest
 * declares must exist, a default folder that happens not to exist is silence. Declaring is an
 * intent — "my configuration is over there" — and an intent that cannot be met is a broken package,
 * caught before an install rather than during one. Not declaring is no intent at all, and an app
 * that ships no migrations should not have to say so.
 *
 * Malformed *content* in a folder that is present always throws, whichever way the path resolved.
 * Shipping half a bundle is worse than not shipping.
 */
export function installationDataFromManifest(
    manifest: IAppManifest,
    readDirectory: AppDirectoryReader,
): IAppInstallationData {
    const area = <T>(name: keyof typeof DEFAULT_PATHS, parse: (files: Array<IAppFile>) => Array<T>): Array<T> => {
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

    const migrations = [...(manifest.migrations ?? []), ...area('migrations', parseMigrations)];

    // Version sanity at the one place both sources (inline + folder) pass through. Every rule here
    // guards against a *silent* core-side degradation: a non-semver migration is never selected, and
    // one beyond the manifest version is unreachable dead weight the author almost certainly
    // mis-numbered — most likely by forgetting to raise the manifest version alongside it.
    for (const migration of migrations) {
        if (!SEMVER_PATTERN.test(migration.version)) {
            throw new Error(`Migration "${migration.label}" carries version "${migration.version}", which is not semantic (MAJOR.MINOR.PATCH) — the core would silently never run it`);
        }
        if (semverGreater(migration.version, manifest.version)) {
            throw new Error(`Migration "${migration.label}" belongs to version ${migration.version}, but the manifest ships ${manifest.version} — no update can ever reach it. Raise the manifest version or fix the migration's.`);
        }
    }

    // A permission as the core's install validation takes it: the manifest-only `required` flag
    // and any other key are left out, since the validation rejects unknown keys on an entry.
    const plainPermission = (permission: IAppManifestPermission): NonNullable<IAppInstallationData["permissions"]>[number] => ({
        label: permission.label,
        type: permission.type,
        schema: permission.schema,
        actions: permission.actions,
        ...(permission.fields ? { fields: permission.fields } : {}),
        ...(permission.filter !== undefined ? { filter: permission.filter } : {}),
    });

    return {
        permissions: manifest.permissions?.map(plainPermission),
        // What every user gets on the app's content. Inside the consented payload, and only when
        // the manifest has some, so the digest of every app without them stays what it was.
        ...(manifest.userRolePermissions?.length ? { userRolePermissions: manifest.userRolePermissions.map(plainPermission) } : {}),
        configurations: [...(manifest.configurations ?? []), ...area('config', parseConfigurations)],
        migrations,
        releases: [...(manifest.releases ?? []), ...area('releases', parseReleases)],
        // Inside the consented payload, so the operator's review covers it; only when asked for, so
        // the digest of every app that does not ask stays what it was.
        ...(manifest.actAsUser === true ? { actAsUser: true } : {}),
        ...(manifest.publicApi !== undefined ? { publicApi: { prefix: manifest.publicApi.prefix } } : {}),
        // The same for the sidecars and volumes: inside the payload, so the consent covers them.
        ...sidecarBlockOf(manifest),
    };
}


/**
 * The bundle configuration an app ships.
 *
 * Every yml is parsed with `loadAll`, so one file may hold several documents — the layout is the
 * developer's to choose, and the core only ever sees a flat list of config objects. Files the
 * configuration tree also treats as non-configuration (migrations, index definitions) are skipped
 * silently; anything else without a `type` is a mistake and says so.
 */
export function parseConfigurations(files: Array<IAppFile>): NonNullable<IAppInstallationData["configurations"]> {
    const configurations: NonNullable<IAppInstallationData["configurations"]> = [];

    for (const file of files) {
        if (!isYaml(file.name) || NON_CONFIG_PATTERNS.some((pattern) => pattern.test(file.name))) {
            continue;
        }

        assertNoAliasBomb(file.content, file.name);
        const documents = yaml.loadAll(file.content) as Array<Record<string, unknown>>;
        for (const document of documents) {
            if (!document || typeof document !== 'object') {
                continue; // empty document, e.g. a trailing --- separator
            }
            if (typeof document.type !== 'string' || typeof document._hid !== 'string') {
                throw new Error(`"${file.name}" holds a document without type or _hid`);
            }
            configurations.push(document as NonNullable<IAppInstallationData["configurations"]>[number]);
        }
    }

    return configurations;
}


/**
 * The migrations an app ships, in filename order.
 *
 * These stay plain yml files, the exact output of `export-bundle-migration`. So an app author
 * can copy, move and diff them like any other configuration file instead of maintaining a generated
 * blob inside the source. Filename order is preserved so several migrations of one version keep
 * their sequence; ordering *between* versions is the core's job, which compares them as semver.
 */
export function parseMigrations(files: Array<IAppFile>): Array<IAppMigration> {
    return files
        .filter((file) => isYaml(file.name))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((file) => {
            assertNoAliasBomb(file.content, file.name);
            const parsed = yaml.load(file.content) as IAppMigration & { _mid?: unknown; source?: unknown; sequence?: unknown };

            // A malformed migration must fail loudly: silently shipping nothing would look like a
            // successful install that configured half a bundle.
            if (!parsed || typeof parsed !== 'object' || !parsed.bundle || !Array.isArray(parsed.operations)) {
                throw new Error(`"${file.name}" is not an app migration (expected bundle, version, label, operations)`);
            }

            // Without a version the core cannot tell whether this migration is already applied, and
            // a mutative operation that runs a second time does not fail silently — it corrupts.
            if (typeof parsed.version !== 'string' || !parsed.version.trim()) {
                throw new Error(`"${file.name}" has no version — a migration must state which app version it belongs to`);
            }

            // The whole point of this format is that a core-written migration file can be copied
            // into the app as it is — and such a file carries the core's own bookkeeping. That
            // is the *installation's* identity, not the package's: the receiving core mints fresh
            // ones, and the install validation rightly refuses unknown keys. Stripped here, so the
            // documented copy workflow actually works.
            const { _mid, source, sequence, ...shipped } = parsed;

            return { ...shipped, label: shipped.label ?? file.name.replace(/\.ya?ml$/, '') };
        });
}


/**
 * The release notes an app ships, one per version.
 *
 * Deliberately the least strict of the three: the file name becomes the version and the content is
 * passed on byte for byte, unread. The others throw on malformed content because a half-applied
 * bundle is worse than none — prose has no such failure mode, so nothing here can make an app
 * unusable over a typo in its own changelog.
 */
export function parseReleases(files: Array<IAppFile>): Array<IAppRelease> {
    return files
        .filter((file) => file.name.endsWith('.md'))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((file) => ({
            version: file.name.replace(/\.md$/, ''),
            notes: file.content,
        }));
}
