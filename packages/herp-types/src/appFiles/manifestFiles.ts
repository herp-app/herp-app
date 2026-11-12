import * as yaml from 'js-yaml';
import type { IAppIcon, IAppInstallationData, IAppReleaseImage } from "../IApp.js";
import type { IAppMigration } from "../IMigration.js";
import type { IAppRelease } from "../IAppRelease.js";
import type { IAppManifest } from "../IAppManifest.js";
import { hidPattern } from "../hid/index.js";
import { isCloudAppPrefix } from "../cloud/apps.js";

/**
 * @file What an app says it is, read from the files it ships.
 *
 * Shared between the app SDK and the core on purpose. Both have to make the same sense of the
 * same files, and they read them from different places: the SDK from its own working directory, the
 * core out of an image it has pulled but not started. Only the reading differs — everything about
 * what the files *mean* lives here, so the two can never drift into disagreeing about an app.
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

/** Folder each *delivered* area falls back to when the manifest declares no path for it. */
export const DEFAULT_PATHS = {
    config: 'config',
    migrations: 'migrations',
    releases: 'releases',
} as const;

/** Folder an app writes its instance configuration to, when the manifest names none. */
export const DEFAULT_CONFIGURATION_PATH = 'configuration';

/** The files an app's icon is looked for in, next to the manifest, in this order. */
export const ICON_FILES = ['icon.svg', 'icon.png'] as const;

/** What an icon may weigh. It renders at avatar size and travels inside installation reads. */
export const MAX_ICON_BYTES = 256 * 1024;

const ICON_MIME_BY_EXTENSION: Record<string, string> = {
    svg: 'image/svg+xml',
    png: 'image/png',
};

/**
 * The icon paths to try, relative to the working directory: the declared one alone — declaring is
 * an intent, and an intent that cannot be met is a broken package — or the conventions.
 */
export function iconCandidatesOf(manifest: IAppManifest): Array<string> {
    return manifest.icon ? [manifest.icon] : [...ICON_FILES];
}

/**
 * Validate a delivered icon, whichever way its bytes were obtained.
 *
 * The renderer is the real gate — an icon only ever renders through `<img>`, where svg script does
 * not execute — so what this enforces is the author-facing contract: svg or png, honest bytes
 * (a png must actually be one), a sane size, and no script in the svg at all. An app carrying
 * script in its icon is a mistake or an attempt; either way it is said out loud, at the author's
 * own startup or at the operator's add.
 */
export function validateAppIcon(filename: string, contentBase64: string, source: string): IAppIcon {
    const extension = filename.split('.').pop()?.toLowerCase() ?? '';
    const mimeType = ICON_MIME_BY_EXTENSION[extension];
    if (!mimeType) {
        throw new Error(`"${source}": an icon is svg or png — "${filename}" is neither`);
    }

    const bytes = Buffer.from(contentBase64, 'base64');
    if (bytes.length === 0) {
        throw new Error(`"${source}": icon "${filename}" is empty`);
    }
    if (bytes.length > MAX_ICON_BYTES) {
        throw new Error(`"${source}": icon "${filename}" weighs ${bytes.length} bytes — the limit is ${MAX_ICON_BYTES}. An icon renders at avatar size; ship it accordingly.`);
    }

    if (extension === 'svg') {
        if (svgCarriesScript(bytes.toString('utf8'))) {
            throw new Error(`"${source}": icon "${filename}" carries script (a <script> element, an on* handler, a javascript: reference or a <foreignObject>) — an icon is a plain image`);
        }
    } else if (!matchesMagic(bytes, 'png')) {
        throw new Error(`"${source}": icon "${filename}" is not actually a png`);
    }

    return { filename, mimeType, content: contentBase64 };
}

/**
 * The shapes script rides in an svg. `[\s/]on…` also catches the whitespace-free `<svg/onload=…>`
 * form; `javascript:` covers href payloads and `<foreignObject>` embedded-HTML ones. The net is
 * deliberately wide — a benign image has none of these shapes, and a false refusal names itself.
 */
function svgCarriesScript(text: string): boolean {
    return /<script[\s>]/i.test(text)
        || /[\s/]on[a-z]+\s*=/i.test(text)
        || /javascript\s*:/i.test(text)
        || /<foreignObject[\s>]/i.test(text);
}

/** The first bytes each raster format is required to open with. */
const MAGIC_BY_EXTENSION: Record<string, Array<number>> = {
    png: [0x89, 0x50, 0x4e, 0x47],
    jpg: [0xff, 0xd8],
    jpeg: [0xff, 0xd8],
    gif: [0x47, 0x49, 0x46, 0x38],
    webp: [0x52, 0x49, 0x46, 0x46],
};

function matchesMagic(bytes: Buffer, extension: string): boolean {
    const magic = MAGIC_BY_EXTENSION[extension];
    if (magic && !magic.every((byte, index) => bytes[index] === byte)) {
        return false;
    }
    // RIFF is a container, not a format: a wav opens the same way. The fourcc names the content.
    if (extension === 'webp') {
        return bytes.length > 11 && bytes.toString('latin1', 8, 12) === 'WEBP';
    }
    return true;
}

/** What one release-note image may weigh — a screenshot, not an art print. */
export const MAX_RELEASE_IMAGE_BYTES = 512 * 1024;

/**
 * How many images a package's notes may reference in total. Sized WITH the notes under the 8 MB an
 * image read allows for the whole releases folder — a budget the folder cannot fit through the
 * archive read would be a promise the core cannot keep.
 */
export const MAX_RELEASE_IMAGES = 12;

const RELEASE_IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
    svg: 'image/svg+xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
};

/**
 * The package-relative images a release note references.
 *
 * Only those are the package's to serve: external URLs are never fetched (a changelog must not
 * learn when an operator reads it) and stay the renderer's business, an absolute, escaping or
 * backslashed path points at nothing the package delivers, and CommonMark's `<…>` form is not
 * supported — the browser-side markdown renderer does not resolve it either, and the two parsers
 * must agree on what ships. Paths come back normalised, without a leading `./`.
 *
 * A hand-rolled scan instead of a regex, deliberately: this runs on the core against notes from
 * unconsented packages, and an unterminated `![…](…` in a crafted note sends a backtracking regex
 * quadratic. The scan is linear, with bounded windows for label and target.
 */
export function releaseImageRefsOf(markdown: string): Array<string> {
    const refs = new Set<string>();

    for (let index = markdown.indexOf('!['); index >= 0; index = markdown.indexOf('![', index + 2)) {
        // A label longer than the window is no image reference anyone wrote by hand.
        const labelEnd = markdown.slice(index + 2, index + 502).indexOf(']');
        if (labelEnd < 0 || markdown[index + 2 + labelEnd + 1] !== '(') {
            continue;
        }
        const targetStart = index + 2 + labelEnd + 2;
        const window = markdown.slice(targetStart, targetStart + 600);
        const closing = window.indexOf(')');
        if (closing < 0) {
            continue;
        }
        const target = window.slice(0, closing).trim().split(/\s+/)[0] ?? '';

        if (target.length === 0 || target.startsWith('<') || target.includes('\\')) {
            continue;
        }
        if (/^([a-z][a-z0-9+.-]*:|\/\/|#|\/)/i.test(target)) {
            continue;
        }
        const normalized = target.replace(/^\.\//, '');
        if (normalized.length === 0 || normalized.split('/').includes('..')) {
            continue;
        }
        refs.add(normalized);
    }
    return [...refs];
}

/**
 * Validate one referenced release-note image, whichever way its bytes were obtained.
 *
 * The same contract as {@link validateAppIcon}, widened to the formats a screenshot comes in:
 * honest bytes for the extension, a sane size, no script in an svg. Rendered only ever through an
 * `<img>` with a `data:` source — this gate is the author-facing half.
 */
export function validateReleaseImage(path: string, contentBase64: string, source: string): IAppReleaseImage {
    const extension = path.split('.').pop()?.toLowerCase() ?? '';
    const mimeType = RELEASE_IMAGE_MIME_BY_EXTENSION[extension];
    if (!mimeType) {
        throw new Error(`"${source}": a release-note image is svg, png, jpeg, gif or webp — "${path}" is none of them`);
    }

    const bytes = Buffer.from(contentBase64, 'base64');
    if (bytes.length === 0) {
        throw new Error(`"${source}": release-note image "${path}" is empty`);
    }
    if (bytes.length > MAX_RELEASE_IMAGE_BYTES) {
        throw new Error(`"${source}": release-note image "${path}" weighs ${bytes.length} bytes — the limit is ${MAX_RELEASE_IMAGE_BYTES}. It travels inside every review of this package; ship it accordingly.`);
    }

    if (extension === 'svg') {
        if (svgCarriesScript(bytes.toString('utf8'))) {
            throw new Error(`"${source}": release-note image "${path}" carries script (a <script> element, an on* handler, a javascript: reference or a <foreignObject>) — a note's image is a plain image`);
        }
    } else if (!matchesMagic(bytes, extension)) {
        throw new Error(`"${source}": release-note image "${path}" is not actually a ${extension}`);
    }

    return { path, mimeType, content: contentBase64 };
}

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

/** Fields without which an app cannot be registered, installed or updated. */
const REQUIRED_FIELDS: Array<keyof IAppManifest> = ['name', 'label', 'hid', 'bundle', 'version'];

/**
 * What an app name may look like: docker's container-name rules, lowercased, capped at the
 * system name length. The name becomes a container name, a network hostname and a folder on the
 * core's host — three places where anything looser is either rejected late (docker), unresolvable
 * (DNS) or dangerous (`../` walking out of the data folder).
 *
 * Exported because the same rule gates every way such a name can enter the system: the manifest
 * here, and the operator-chosen alias on the core's add route.
 */
export const APP_NAME_PATTERN = /^[a-z0-9][a-z0-9_.-]{0,31}$/;
const NAME_PATTERN = APP_NAME_PATTERN;

/** The two identities a manifest carries, in the only shape the core mints them in. */
const APP_HID_PATTERN = hidPattern("App");
const BUNDLE_HID_PATTERN = hidPattern("Bundle");

/**
 * Semantic version, MAJOR.MINOR.PATCH with optional pre-release/build. Checked at authoring time
 * because everything version-keyed degrades *silently* on the core side otherwise: a manifest at
 * `v1.1.0` installs cleanly and then never selects a migration or a release note again.
 */
const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

const semverParts = (version: string): { numbers: [number, number, number]; prerelease: Array<string> } => {
    const match = SEMVER_PATTERN.exec(version);
    return {
        numbers: match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0],
        prerelease: match?.[4] ? match[4].split('.') : [],
    };
};

/**
 * Full-precedence "a > b", pre-release identifiers included — the same order node-semver applies on
 * the core side. Numbers alone are not enough here: a manifest at `1.1.0-rc.1` shipping a migration
 * for `1.1.0` is numerically equal but the migration lies *beyond* the manifest, which is exactly
 * what this gate exists to catch.
 */
const semverGreater = (a: string, b: string): boolean => {
    const left = semverParts(a);
    const right = semverParts(b);

    for (let i = 0; i < 3; i++) {
        if (left.numbers[i] !== right.numbers[i]) return left.numbers[i] > right.numbers[i];
    }

    // Equal numbers: a release outranks any of its pre-releases.
    if (!left.prerelease.length) return right.prerelease.length > 0;
    if (!right.prerelease.length) return false;

    // Both pre-releases: identifier by identifier — numerics compare numerically and rank below
    // alphanumerics; when one runs out of identifiers first, the longer one is greater.
    for (let i = 0; i < Math.max(left.prerelease.length, right.prerelease.length); i++) {
        const l = left.prerelease[i];
        const r = right.prerelease[i];
        if (l === undefined) return false;
        if (r === undefined) return true;
        if (l === r) continue;

        const lNumeric = /^\d+$/.test(l);
        const rNumeric = /^\d+$/.test(r);
        if (lNumeric && rNumeric) return Number(l) > Number(r);
        if (lNumeric !== rNumeric) return !lNumeric;
        return l > r;
    }
    return false;
};

/** Files that live in a configuration tree without being a configuration themselves. */
const NON_CONFIG_PATTERNS: Array<RegExp> = [
    /\.migration\.ya?ml$/,
    /(^|\/)indexes\.ya?ml$/,
];

const isYaml = (name: string): boolean => name.endsWith('.yml') || name.endsWith('.yaml');

/**
 * Refuse a document whose anchor/alias density says "bomb" before the parser materialises it.
 *
 * js-yaml expands aliases eagerly, so a few kilobytes of nested anchors balloon to memory orders
 * of magnitude larger — inside the process doing the reading, which for an image is the core. The
 * byte cap upstream cannot catch that; a token count can, and no honest configuration comes
 * anywhere near this many anchors.
 */
const MAX_ALIAS_TOKENS = 100;

function assertNoAliasBomb(content: string, source: string): void {
    const tokens = content.match(/[&*][A-Za-z0-9_-]/g)?.length ?? 0;
    if (tokens > MAX_ALIAS_TOKENS) {
        throw new Error(`"${source}" carries ${tokens} yaml anchor/alias tokens — refusing to parse what looks like an expansion bomb`);
    }
}


/**
 * What a declared ingress port has to look like.
 *
 * Checked here rather than where a port is published, because this is the side that can still be
 * fixed by the author: a manifest that asks for port "http" or for 70000 is a packaging mistake,
 * and it should fail at their own startup instead of turning into an unexplained container that
 * refuses to be created on someone else's host. Only the *declaration* is validated — whether a
 * host port is free is an operator-side question and belongs to the mapping, not to the package.
 */
function assertIngress(manifest: IAppManifest, source: string): void {
    if (manifest.ingress === undefined) {
        return;
    }
    if (!Array.isArray(manifest.ingress)) {
        throw new Error(`"${source}": ingress must be a list of ports the app needs reachable from outside.`);
    }

    const seen = new Set<string>();
    for (const entry of manifest.ingress) {
        if (!entry || typeof entry !== 'object') {
            throw new Error(`"${source}": every ingress entry is a mapping with at least "port" and "label".`);
        }
        if (!Number.isInteger(entry.port) || entry.port < 1 || entry.port > 65535) {
            throw new Error(`"${source}": ingress port "${entry.port}" is not a port number (1-65535). It is the port INSIDE the container — the host port is the operator's.`);
        }
        if (typeof entry.label !== 'string' || !entry.label.trim()) {
            throw new Error(`"${source}": the ingress entry for port ${entry.port} needs a label — it is what the operator reads when deciding whether to open it.`);
        }
        if (entry.protocol !== undefined && entry.protocol !== 'tcp' && entry.protocol !== 'udp') {
            throw new Error(`"${source}": ingress protocol "${entry.protocol}" for port ${entry.port} is neither "tcp" nor "udp".`);
        }
        const key = `${entry.port}/${entry.protocol ?? 'tcp'}`;
        if (seen.has(key)) {
            throw new Error(`"${source}": ingress declares ${key} twice — one entry per port, with the label saying what it is for.`);
        }
        seen.add(key);
    }
}


/**
 * What `actAsUser` has to look like: a yml boolean, or left out.
 *
 * The flag asks the operator to let the app act as the user it works for, so a value that only
 * looks like a yes must fail at the author's startup rather than be read either way — js-yaml 4
 * reads `yes` and `"true"` as strings.
 */
function assertActAsUser(manifest: IAppManifest, source: string): void {
    const value: unknown = manifest.actAsUser;
    if (value !== undefined && typeof value !== 'boolean') {
        throw new Error(`"${source}": actAsUser must be true or false — "${String(value)}" is neither.`);
    }
}


/**
 * What `publicApi` has to look like: a mapping with a `prefix` that herp Cloud can route and that is
 * not reserved for herp, or left out.
 */
function assertPublicApi(manifest: IAppManifest, source: string): void {
    const value: unknown = manifest.publicApi;
    if (value === undefined) {
        return;
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`"${source}": publicApi must be a mapping with a prefix, e.g. "publicApi: {prefix: shop}".`);
    }
    const prefix: unknown = (value as { prefix?: unknown }).prefix;
    if (typeof prefix !== 'string' || !isCloudAppPrefix(prefix)) {
        throw new Error(`"${source}": publicApi.prefix "${String(prefix)}" is not usable — 1 to 32 lowercase letters, digits and inner hyphens, not starting with "_" and not a reserved name like "api" or "apps".`);
    }
}


/**
 * Validate what a manifest says, whichever way its content was obtained.
 *
 * `source` only ever appears in the error messages — it is the path or image the content came from,
 * so a packaging mistake names the thing that has to be fixed.
 */
export function parseManifest(content: string, source: string): IAppManifest {
    assertNoAliasBomb(content, source);
    const parsed = yaml.load(content);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(`"${source}" is empty or not a yml mapping`);
    }

    const manifest = parsed as IAppManifest;
    const missing = REQUIRED_FIELDS.filter((field) => {
        const value = manifest[field];
        return typeof value !== 'string' || !value.trim();
    });
    if (missing.length) {
        throw new Error(`"${source}" is missing: ${missing.join(', ')}`);
    }

    // Shape checks, each with the rule in the message — these fail at the author's own startup or
    // at the operator's add, and both deserve to be told what a valid value looks like.
    if (!NAME_PATTERN.test(manifest.name)) {
        throw new Error(`"${source}": name "${manifest.name}" is not usable — lowercase letters, digits, "_", ".", "-", starting with a letter or digit, at most 32 characters. It becomes the container name and a folder name.`);
    }
    if (!APP_HID_PATTERN.test(String(manifest.hid))) {
        throw new Error(`"${source}": hid "${manifest.hid}" is not an app id — expected "App." followed by 24 hex characters.`);
    }
    if (!BUNDLE_HID_PATTERN.test(String(manifest.bundle))) {
        throw new Error(`"${source}": bundle "${manifest.bundle}" is not a bundle id — expected "Bundle." followed by 24 hex characters.`);
    }
    if (!SEMVER_PATTERN.test(manifest.version)) {
        throw new Error(`"${source}": version "${manifest.version}" is not semantic (MAJOR.MINOR.PATCH). Updates, migrations and release notes are all keyed by it — a version the core cannot compare silently disables all three.`);
    }
    assertIngress(manifest, source);
    assertActAsUser(manifest, source);
    assertPublicApi(manifest, source);

    return manifest;
}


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
        migrations,
        releases: [...(manifest.releases ?? []), ...area('releases', parseReleases)],
        // Inside the consented payload, so the operator's review covers it; only when asked for, so
        // the digest of every app that does not ask stays what it was.
        ...(manifest.actAsUser === true ? { actAsUser: true } : {}),
        ...(manifest.publicApi !== undefined ? { publicApi: { prefix: manifest.publicApi.prefix } } : {}),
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
