import * as Fs from 'node:fs';
import * as Path from 'node:path';
import { isCloudPublicJwk } from 'herp-types/cloud';
import type { CloudPublicJwk } from 'herp-types/cloud';
import { cloudJwkThumbprint } from './cloudKeys.js';

/**
 * @file The trust anchor: where herp Cloud is, and the keys its entitlements are signed with.
 *
 * Compiled in and deliberately not configurable (plan §8.1). Whoever could point a core at another
 * cloud could forge its entitlements, and, worse, collect its fresh handshake tokens and replay them
 * at the real relay, which would then forward every consumer's Bearer secret to them. So the only
 * way past the compiled anchor is a development anchor file, read only while the core runs from its
 * TypeScript sources (`pnpm dev`, the cross-repo test): an image runs `build/`, and nothing an
 * operator can configure or mount makes it read the file. Services take the anchor through their
 * constructor, so specs never read a file at all.
 */

export interface ICloudAnchor {
    /** `production` for the compiled-in anchor, `development` for a development anchor file. */
    name: 'production' | 'development';
    /** cloud-api's origin; the core appends the `CLOUD_API_ROUTES`. */
    apiUrl: string;
    /** The relay's origin; the tunnel connects to the `CLOUD_RELAY_ROUTES` under it. */
    relayUrl: string;
    /** The keys cloud-api signs entitlements with, by `kid`: the RFC 7638 thumbprint of each. */
    keys: Readonly<Record<string, CloudPublicJwk>>;
}

/**
 * herp Cloud itself, with the public half of cloud-api's production signing key (the entry
 * herp-cloud's `secrets-1-generate.sh` writes as `anchor-entry.json`). A new signing key is added
 * here beside the old one first, and the old one leaves only once no core needs it any more: every
 * core pins these kids, so a key cloud-api signs with must reach the cores in a release beforehand.
 */
export const PRODUCTION_CLOUD_ANCHOR: ICloudAnchor = Object.freeze({
    name: 'production',
    apiUrl: 'https://api.cloud.herp.app',
    relayUrl: 'wss://relay.cloud.herp.app',
    keys: Object.freeze({
        '6JuU9RnViRMTP5fJkBYolmX6_4qACO9QhRGlM7M0KO4': Object.freeze({
            kty: 'EC',
            crv: 'P-256',
            x: 'EygFFIq-Nu7Du7Q0UKGbmJnVEPgueovYskcGY5q-6cQ',
            y: '9KwNYY4Rn6nlen_KcCmysWBzqQlXV2xPG7ZNpNz66XY',
        }),
    }),
});

/** The development anchor's file name in `cloud.dataPath`. */
export const DEV_ANCHOR_FILE = 'dev-anchor.json';

/**
 * Whether this module runs from its TypeScript sources (tsx, jest) rather than from the compiled
 * `build/` an image runs: the one gate of the development anchor. Not NODE_ENV, which only picks a
 * config profile here and which a compose file can set to anything.
 */
export const RUNNING_FROM_SOURCES = import.meta.url.endsWith('.ts');

const DEV_ANCHOR_MEMBERS = 'apiUrl,keys,relayUrl';

/** An origin of one of `protocols`: no credentials, path, query or fragment. Answers it normalised, or a reason. */
function readOrigin(value: unknown, protocols: ReadonlyArray<string>): { origin: string } | { reason: string } {
    if (typeof value !== 'string') {
        return { reason: 'is not a string' };
    }
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return { reason: 'is not a URL' };
    }
    if (!protocols.includes(url.protocol)) {
        return { reason: `does not use ${protocols.join(' or ')}` };
    }
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') {
        return { reason: 'is not a bare origin' };
    }
    return { origin: `${url.protocol}//${url.host}` };
}

/**
 * Checks an anchor's keys: at least one, each exactly a public P-256 JWK (a private one, with `d`,
 * is refused rather than reduced to its public half) filed under its own thumbprint.
 */
function readKeys(value: unknown): { keys: Record<string, CloudPublicJwk> } | { reason: string } {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return { reason: 'keys is not an object of kid to public key' };
    }
    const keys: Record<string, CloudPublicJwk> = {};
    for (const [kid, jwk] of Object.entries(value)) {
        if (!isCloudPublicJwk(jwk)) {
            return { reason: `the key ${kid} is not exactly a public EC P-256 JWK (kty, crv, x, y)` };
        }
        if (cloudJwkThumbprint(jwk) !== kid) {
            return { reason: `the key filed as ${kid} has another thumbprint` };
        }
        keys[kid] = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
    }
    if (Object.keys(keys).length === 0) {
        return { reason: 'it names no signing key' };
    }
    return { keys };
}

/**
 * Validates an anchor, compiled or read from a file: bare origins for cloud-api (http or https) and
 * the relay (ws, wss, http or https), and keys as `readKeys` wants them.
 */
export function checkCloudAnchor(anchor: { apiUrl: unknown; relayUrl: unknown; keys: unknown }): Omit<ICloudAnchor, 'name'> | { reason: string } {
    const api = readOrigin(anchor.apiUrl, ['https:', 'http:']);
    if ('reason' in api) {
        return { reason: `apiUrl ${api.reason}` };
    }
    const relay = readOrigin(anchor.relayUrl, ['wss:', 'ws:', 'https:', 'http:']);
    if ('reason' in relay) {
        return { reason: `relayUrl ${relay.reason}` };
    }
    const keys = readKeys(anchor.keys);
    if ('reason' in keys) {
        return { reason: keys.reason };
    }
    return { apiUrl: api.origin, relayUrl: relay.origin, keys: keys.keys };
}

/**
 * Parses a development anchor file: `{ apiUrl, relayUrl, keys }` and nothing else, so a misspelt
 * member fails instead of being ignored. `keys` takes the anchor entry of a development cloud's
 * signing key.
 */
export function parseDevAnchor(text: string): { anchor: ICloudAnchor } | { reason: string } {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return { reason: 'it is not JSON' };
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return { reason: 'it is not a JSON object' };
    }
    if (Object.keys(parsed).sort().join(',') !== DEV_ANCHOR_MEMBERS) {
        return { reason: 'it must hold exactly apiUrl, relayUrl and keys' };
    }
    const { apiUrl, relayUrl, keys } = parsed as Record<string, unknown>;
    const checked = checkCloudAnchor({ apiUrl, relayUrl, keys });
    if ('reason' in checked) {
        return checked;
    }
    return { anchor: { name: 'development', ...checked } };
}

export interface IResolveCloudAnchorOptions {
    /** Cloud Connect's data folder (`cloud.dataPath`), where a development anchor may lie. */
    dataPath: string;
    /** The compiled-in anchor; specs pass their own. */
    compiled?: ICloudAnchor;
    /** Whether the core runs from its TypeScript sources; specs pass it to test both sides of the gate. */
    fromSources?: boolean;
}

export interface ICloudAnchorResolution {
    /** The anchor to use; absent when none is usable, and `problems` says why. */
    anchor?: ICloudAnchor;
    /** Readable sentences for the status: why no anchor is usable, or that a development anchor is in use. */
    problems: Array<string>;
}

/**
 * The anchor this core uses. From the sources, a development anchor file in `dataPath` wins, and the
 * status says so; a broken one is refused rather than falling back to production, so a developer is
 * never quietly connected to the real cloud. From `build/`, the file is not even looked at. An
 * anchor without keys is no anchor: nothing it grants could be verified.
 */
export function resolveCloudAnchor(options: IResolveCloudAnchorOptions): ICloudAnchorResolution {
    if (options.fromSources ?? RUNNING_FROM_SOURCES) {
        const file = Path.join(options.dataPath, DEV_ANCHOR_FILE);
        let text: string | undefined;
        try {
            text = Fs.readFileSync(file, 'utf8');
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
                return { problems: [`The development cloud anchor ${file} cannot be read (${(error as NodeJS.ErrnoException).code ?? 'unknown error'}).`] };
            }
        }
        if (text !== undefined) {
            const parsed = parseDevAnchor(text);
            if ('reason' in parsed) {
                return { problems: [`The development cloud anchor ${file} is refused: ${parsed.reason}.`] };
            }
            return {
                anchor: parsed.anchor,
                problems: [`Development cloud anchor in use: ${parsed.anchor.apiUrl} and ${parsed.anchor.relayUrl}, from ${file}.`],
            };
        }
    }

    const compiled = options.compiled ?? PRODUCTION_CLOUD_ANCHOR;
    if (Object.keys(compiled.keys).length === 0) {
        return { problems: ['This core carries no herp Cloud signing key yet, so it could not verify what the cloud grants; pairing is unavailable until an update brings the key.'] };
    }
    const checked = checkCloudAnchor(compiled);
    if ('reason' in checked) {
        return { problems: [`The built-in cloud anchor is unusable: ${checked.reason}.`] };
    }
    return { anchor: compiled, problems: [] };
}
