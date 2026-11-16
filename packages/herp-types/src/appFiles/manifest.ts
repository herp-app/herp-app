import * as yaml from 'js-yaml';
import type { IAppManifest } from "../IAppManifest.js";
import { hidPattern } from "../hid/index.js";
import { isCloudAppPrefix } from "../cloud/apps.js";
import { assertIngress } from "./manifestIngress.js";
import { assertSidecars, assertVolumes } from "./manifestSidecars.js";
import { SEMVER_PATTERN } from "./semver.js";
import { assertNoAliasBomb } from "./yamlAliasGuard.js";

/**
 * @file Reads and checks the manifest of an app.
 * `parseManifest` is the entry. It checks the required fields, the name, the ids
 * and the version, then actAsUser, publicApi, ingress, volumes and sidecars.
 * The SDK and the core both use it, so they read a manifest the same way.
 */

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
    assertVolumes(manifest, source);
    assertSidecars(manifest, source);

    return manifest;
}
