import type { IAppManifest, IAppManifestIngress, IAppManifestSidecar, IAppManifestSidecarVolume, IAppManifestVolume } from "../IAppManifest.js";
import { assertIngressList } from "./manifestIngress.js";

/**
 * @file The sidecars and volumes of a manifest.
 * Checks them: only named volumes, a pinned image and no key that could give
 * a sidecar privileges, devices, the host network or a host folder.
 * Also builds the sidecar block that goes into the installation data.
 */

/**
 * What the name of a sidecar or a volume may look like. Lowercase, so that
 * `HERP_SIDECAR_<NAME>_HOST` in upper case is a valid env name, and short, because it becomes part
 * of a container name (`<alias>-<name>`) and of a volume name.
 */
export const SIDECAR_NAME_PATTERN = /^[a-z][a-z0-9_]{0,15}$/;

/** A sidecar named like this would collide with the update candidate `<alias>-next`. */
const RESERVED_SIDECAR_NAMES = new Set(['next']);

/** At most this many sidecars and volumes per app. */
export const MAX_SIDECARS = 8;
export const MAX_VOLUMES = 8;

/** The keys a sidecar entry may have. Every other key is refused, so nothing can ask for more. */
const SIDECAR_KEYS: ReadonlyArray<keyof IAppManifestSidecar> = [
    'name', 'label', 'description', 'image', 'port', 'env', 'command', 'user', 'volumes', 'ingress',
    'required', 'enabledByDefault', 'startAfterApp',
];
const VOLUME_KEYS: ReadonlyArray<keyof IAppManifestVolume> = ['name', 'path'];
const SIDECAR_VOLUME_KEYS: ReadonlyArray<keyof IAppManifestSidecarVolume> = ['name', 'path', 'readOnly'];

/** An env name: a letter or `_`, then letters, digits or `_`. */
const ENV_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** A user like `1000`, `1000:1000` or `nobody`. */
const USER_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}(:[A-Za-z0-9_][A-Za-z0-9_.-]{0,31})?$/;
/** An image reference without spaces, with a digest or with a tag after its last path part. */
const IMAGE_PATTERN = /^[a-z0-9][a-z0-9._\-/:@]*[a-z0-9]$/i;
const DIGEST_PATTERN = /@sha256:[a-f0-9]{64}$/;

/** The env keys an app reads the address of a sidecar from. */
export function sidecarEnvironmentKeys(name: string): { host: string; port: string } {
    const key = `HERP_SIDECAR_${name.toUpperCase()}`;
    return { host: `${key}_HOST`, port: `${key}_PORT` };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Refuse every key of an entry that is not in the allowed list, with the allowed list in the message. */
function assertOnlyKeys(entry: Record<string, unknown>, allowed: ReadonlyArray<string>, what: string, source: string): void {
    for (const key of Object.keys(entry)) {
        if (!allowed.includes(key)) {
            throw new Error(`"${source}": ${what} may not set "${key}". A sidecar gets no privileges, devices, host network or host folders. Allowed are: ${allowed.join(', ')}.`);
        }
    }
}

/** An absolute path inside a container that does not walk up and is not the root itself. */
function isContainerPath(value: unknown): boolean {
    return typeof value === 'string'
        && /^\/[A-Za-z0-9._\-/]+$/.test(value)
        && !value.split('/').includes('..');
}

/** Whether an image is pinned: a digest, or a tag that is not `latest`. */
function isPinnedImage(image: string): boolean {
    if (!IMAGE_PATTERN.test(image)) {
        return false;
    }
    if (DIGEST_PATTERN.test(image)) {
        return true;
    }
    const lastPart = image.slice(image.lastIndexOf('/') + 1);
    const colon = lastPart.indexOf(':');
    return colon > 0 && colon < lastPart.length - 1 && lastPart.slice(colon + 1) !== 'latest';
}

/** What `volumes` has to look like: named volumes only, each once, with an absolute path if any. */
export function assertVolumes(manifest: IAppManifest, source: string): void {
    const value: unknown = manifest.volumes;
    if (value === undefined) {
        return;
    }
    if (!Array.isArray(value) || value.length > MAX_VOLUMES) {
        throw new Error(`"${source}": volumes must be a list of at most ${MAX_VOLUMES} named volumes.`);
    }
    const seen = new Set<string>();
    for (const entry of value) {
        if (!isRecord(entry)) {
            throw new Error(`"${source}": every volume is a mapping with a "name".`);
        }
        assertOnlyKeys(entry, VOLUME_KEYS, 'a volume', source);
        const name = entry.name;
        if (typeof name !== 'string' || !SIDECAR_NAME_PATTERN.test(name)) {
            throw new Error(`"${source}": volume name "${String(name)}" is not usable. Use lowercase letters, digits and "_", starting with a letter, at most 16 characters. Only named volumes are possible, never a host folder.`);
        }
        if (seen.has(name)) {
            throw new Error(`"${source}": the volume "${name}" is declared twice.`);
        }
        seen.add(name);
        if (entry.path !== undefined && !isContainerPath(entry.path)) {
            throw new Error(`"${source}": the path "${String(entry.path)}" of volume "${name}" must be an absolute path inside the container, without "..".`);
        }
    }
}

/** What one sidecar has to look like. */
function assertSidecar(entry: unknown, volumes: Set<string>, seen: Set<string>, source: string): void {
    if (!isRecord(entry)) {
        throw new Error(`"${source}": every sidecar is a mapping with at least "name", "label" and "image".`);
    }
    const name = entry.name;
    if (typeof name !== 'string' || !SIDECAR_NAME_PATTERN.test(name)) {
        throw new Error(`"${source}": sidecar name "${String(name)}" is not usable. Use lowercase letters, digits and "_", starting with a letter, at most 16 characters, so HERP_SIDECAR_<NAME>_HOST is a valid env name.`);
    }
    const where = `sidecar "${name}"`;
    assertOnlyKeys(entry, SIDECAR_KEYS, `the ${where}`, source);
    if (RESERVED_SIDECAR_NAMES.has(name)) {
        throw new Error(`"${source}": the sidecar name "${name}" is reserved for update candidates.`);
    }
    if (seen.has(name)) {
        throw new Error(`"${source}": the sidecar "${name}" is declared twice.`);
    }
    seen.add(name);

    if (typeof entry.label !== 'string' || !entry.label.trim()) {
        throw new Error(`"${source}": the ${where} needs a label. The operator reads it at the review.`);
    }
    if (entry.description !== undefined && typeof entry.description !== 'string') {
        throw new Error(`"${source}": the description of the ${where} must be text.`);
    }
    if (typeof entry.image !== 'string' || !isPinnedImage(entry.image)) {
        throw new Error(`"${source}": the image "${String(entry.image)}" of the ${where} must be pinned to a tag (not "latest") or a digest, like "gotenberg/gotenberg:8.12.0".`);
    }
    if (entry.port !== undefined && (!Number.isInteger(entry.port) || Number(entry.port) < 1 || Number(entry.port) > 65535)) {
        throw new Error(`"${source}": the port "${String(entry.port)}" of the ${where} is not a port number (1-65535).`);
    }
    if (entry.env !== undefined) {
        if (!isRecord(entry.env)) {
            throw new Error(`"${source}": the env of the ${where} must be a mapping of names to values.`);
        }
        for (const [key, value] of Object.entries(entry.env)) {
            if (!ENV_NAME_PATTERN.test(key)) {
                throw new Error(`"${source}": "${key}" in the env of the ${where} is not an env name.`);
            }
            if (typeof value !== 'string') {
                throw new Error(`"${source}": the env value of "${key}" of the ${where} must be a string. Put numbers and yes/no in quotes.`);
            }
        }
    }
    if (entry.command !== undefined && (!Array.isArray(entry.command) || !entry.command.length || entry.command.some((part) => typeof part !== 'string'))) {
        throw new Error(`"${source}": the command of the ${where} must be a list of strings, like ["gotenberg", "--api-timeout=60s"].`);
    }
    if (entry.user !== undefined && (typeof entry.user !== 'string' || !USER_PATTERN.test(entry.user))) {
        throw new Error(`"${source}": the user "${String(entry.user)}" of the ${where} is not a user. Use a name or an id, like "1000" or "1000:1000".`);
    }
    if (entry.volumes !== undefined) {
        if (!Array.isArray(entry.volumes)) {
            throw new Error(`"${source}": the volumes of the ${where} must be a list.`);
        }
        const paths = new Set<string>();
        for (const mount of entry.volumes) {
            if (!isRecord(mount)) {
                throw new Error(`"${source}": every volume of the ${where} is a mapping with "name" and "path".`);
            }
            assertOnlyKeys(mount, SIDECAR_VOLUME_KEYS, `a volume of the ${where}`, source);
            if (typeof mount.name !== 'string' || !volumes.has(mount.name)) {
                throw new Error(`"${source}": the ${where} mounts the volume "${String(mount.name)}", which is not declared under volumes. Only named volumes of the app are possible.`);
            }
            if (!isContainerPath(mount.path)) {
                throw new Error(`"${source}": the ${where} mounts "${mount.name}" at "${String(mount.path)}". It must be an absolute path inside the container, without "..".`);
            }
            if (paths.has(String(mount.path))) {
                throw new Error(`"${source}": the ${where} mounts two volumes at "${String(mount.path)}".`);
            }
            paths.add(String(mount.path));
            if (mount.readOnly !== undefined && typeof mount.readOnly !== 'boolean') {
                throw new Error(`"${source}": readOnly of a volume of the ${where} must be true or false.`);
            }
        }
    }
    assertIngressList(entry.ingress as Array<IAppManifestIngress> | undefined, `${source} (${where})`);
    for (const flag of ['required', 'enabledByDefault', 'startAfterApp'] as const) {
        if (entry[flag] !== undefined && typeof entry[flag] !== 'boolean') {
            throw new Error(`"${source}": ${flag} of the ${where} must be true or false.`);
        }
    }
    if (entry.enabledByDefault !== undefined && entry.required !== false) {
        throw new Error(`"${source}": enabledByDefault of the ${where} only applies to an optional sidecar (required: false).`);
    }
}

/** What `sidecars` has to look like. */
export function assertSidecars(manifest: IAppManifest, source: string): void {
    const value: unknown = manifest.sidecars;
    if (value === undefined) {
        return;
    }
    if (!Array.isArray(value) || value.length > MAX_SIDECARS) {
        throw new Error(`"${source}": sidecars must be a list of at most ${MAX_SIDECARS} containers.`);
    }
    const volumes = new Set((manifest.volumes ?? []).map((volume) => volume.name));
    const seen = new Set<string>();
    for (const entry of value) {
        assertSidecar(entry, volumes, seen, source);
    }
}

/**
 * Check a sidecar block that did not come out of a manifest, like the installation answer of an
 * app endpoint. The same rules as in {@link parseManifest}, so no source can skip them.
 */
export function assertSidecarBlock(block: { sidecars?: unknown; volumes?: unknown }, source: string): void {
    const manifest = { volumes: block.volumes, sidecars: block.sidecars } as Pick<IAppManifest, 'volumes' | 'sidecars'>;
    assertVolumes(manifest as IAppManifest, source);
    assertSidecars(manifest as IAppManifest, source);
}

/**
 * The sidecars and volumes of a manifest, in the one form that goes into the installation data.
 * Only the known keys, in a fixed order, and only when there are some. So the same block always
 * gives the same consent checksum, and a manifest without sidecars hashes as it always did.
 * The manifest must have passed {@link parseManifest}.
 */
export function sidecarBlockOf(manifest: IAppManifest): { sidecars?: Array<IAppManifestSidecar>; volumes?: Array<IAppManifestVolume> } {
    const pick = <T extends object>(entry: T, keys: ReadonlyArray<keyof T>): T => {
        const picked: Partial<T> = {};
        for (const key of keys) {
            if (entry[key] !== undefined) {
                picked[key] = entry[key];
            }
        }
        return picked as T;
    };
    const sidecars = (manifest.sidecars ?? []).map((sidecar) => ({
        ...pick(sidecar, SIDECAR_KEYS),
        ...(sidecar.volumes ? { volumes: sidecar.volumes.map((mount) => pick(mount, SIDECAR_VOLUME_KEYS)) } : {}),
    }));
    const volumes = (manifest.volumes ?? []).map((volume) => pick(volume, VOLUME_KEYS));
    return {
        ...(sidecars.length ? { sidecars } : {}),
        ...(volumes.length ? { volumes } : {}),
    };
}
