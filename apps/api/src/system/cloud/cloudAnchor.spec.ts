import { generateKeyPairSync } from 'node:crypto';
import * as Fs from 'node:fs';
import * as Os from 'node:os';
import * as Path from 'node:path';
import { CLOUD_JWK_THUMBPRINT_VECTOR, isCloudPublicJwk } from 'herp-core/cloud';
import type { CloudPublicJwk } from 'herp-core/cloud';
import { DEV_ANCHOR_FILE, PRODUCTION_CLOUD_ANCHOR, RUNNING_FROM_SOURCES, parseDevAnchor, resolveCloudAnchor } from './cloudAnchor.js';
import type { ICloudAnchor } from './cloudAnchor.js';
import { cloudJwkThumbprint, cloudPublicJwkOf } from './cloudKeys.js';

/**
 * @file Spec of the trust anchor: the compiled-in keys and addresses of herp Cloud and which anchor
 * a core uses.
 */

function newKey(): { kid: string; jwk: CloudPublicJwk } {
    const jwk = cloudPublicJwkOf(generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey);
    return { kid: cloudJwkThumbprint(jwk), jwk };
}

const KEY = newKey();
const DEV_ANCHOR = { apiUrl: 'http://127.0.0.1:8090', relayUrl: 'ws://127.0.0.1:8080', keys: { [KEY.kid]: KEY.jwk } };
const COMPILED: ICloudAnchor = { name: 'production', apiUrl: 'https://api.cloud.example', relayUrl: 'wss://relay.cloud.example', keys: { [KEY.kid]: KEY.jwk } };

describe('PRODUCTION_CLOUD_ANCHOR', () => {
    it('files every compiled-in key under its own thumbprint', () => {
        for (const [kid, jwk] of Object.entries(PRODUCTION_CLOUD_ANCHOR.keys)) {
            expect(isCloudPublicJwk(jwk)).toBe(true);
            expect(cloudJwkThumbprint(jwk)).toBe(kid);
        }
    });

    it('points at herp Cloud over TLS', () => {
        expect(PRODUCTION_CLOUD_ANCHOR.apiUrl).toBe('https://api.cloud.herp.app');
        expect(PRODUCTION_CLOUD_ANCHOR.relayUrl).toBe('wss://relay.cloud.herp.app');
        expect(PRODUCTION_CLOUD_ANCHOR.name).toBe('production');
    });

    it('cannot be changed at runtime', () => {
        expect(Object.isFrozen(PRODUCTION_CLOUD_ANCHOR)).toBe(true);
        expect(Object.isFrozen(PRODUCTION_CLOUD_ANCHOR.keys)).toBe(true);
    });
});

describe('resolveCloudAnchor', () => {
    let dataPath: string;

    beforeEach(() => {
        dataPath = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'cloud-connect-anchor-'));
    });

    afterEach(() => {
        Fs.rmSync(dataPath, { recursive: true, force: true });
    });

    const writeDevAnchor = (content: unknown): void => {
        Fs.writeFileSync(Path.join(dataPath, DEV_ANCHOR_FILE), typeof content === 'string' ? content : JSON.stringify(content));
    };

    it('knows that the specs run from the TypeScript sources', () => {
        expect(RUNNING_FROM_SOURCES).toBe(true);
    });

    it('offers no anchor while the compiled one carries no key, and says why', () => {
        const resolution = resolveCloudAnchor({ dataPath, fromSources: false, compiled: { ...COMPILED, keys: {} } });
        expect(resolution.anchor).toBeUndefined();
        expect(resolution.problems).toEqual([expect.stringContaining('no herp Cloud signing key')]);
    });

    it('offers the production anchor with its signing key to a core built for release', () => {
        expect(resolveCloudAnchor({ dataPath, fromSources: false })).toEqual({ anchor: PRODUCTION_CLOUD_ANCHOR, problems: [] });
        expect(Object.keys(PRODUCTION_CLOUD_ANCHOR.keys)).toEqual(['6JuU9RnViRMTP5fJkBYolmX6_4qACO9QhRGlM7M0KO4']);
    });

    it('takes a compiled anchor with keys as it is', () => {
        expect(resolveCloudAnchor({ dataPath, fromSources: false, compiled: COMPILED })).toEqual({ anchor: COMPILED, problems: [] });
    });

    it('refuses a compiled key filed under another kid', () => {
        const resolution = resolveCloudAnchor({ dataPath, fromSources: false, compiled: { ...COMPILED, keys: { [newKey().kid]: KEY.jwk } } });
        expect(resolution.anchor).toBeUndefined();
        expect(resolution.problems).toEqual([expect.stringContaining('another thumbprint')]);
    });

    it('never reads a development anchor when running from build/', () => {
        writeDevAnchor(DEV_ANCHOR);
        expect(resolveCloudAnchor({ dataPath, fromSources: false, compiled: COMPILED })).toEqual({ anchor: COMPILED, problems: [] });
    });

    it('uses a development anchor from the sources and shows it as a problem line', () => {
        writeDevAnchor({ ...DEV_ANCHOR, apiUrl: 'http://127.0.0.1:8090/' });
        const resolution = resolveCloudAnchor({ dataPath, fromSources: true, compiled: COMPILED });
        expect(resolution.anchor).toEqual({ name: 'development', ...DEV_ANCHOR });
        expect(resolution.problems).toEqual([expect.stringContaining('Development cloud anchor in use: http://127.0.0.1:8090')]);
    });

    it('falls back to the compiled anchor from the sources when there is no development anchor', () => {
        expect(resolveCloudAnchor({ dataPath, fromSources: true, compiled: COMPILED })).toEqual({ anchor: COMPILED, problems: [] });
    });

    it('refuses a broken development anchor instead of quietly using production', () => {
        writeDevAnchor({ ...DEV_ANCHOR, relayUrl: 'ftp://127.0.0.1:8080' });
        const resolution = resolveCloudAnchor({ dataPath, fromSources: true, compiled: COMPILED });
        expect(resolution.anchor).toBeUndefined();
        expect(resolution.problems).toEqual([expect.stringContaining('is refused: relayUrl does not use')]);
    });
});

describe('parseDevAnchor', () => {
    const reasonOf = (content: unknown): string | undefined => {
        const parsed = parseDevAnchor(typeof content === 'string' ? content : JSON.stringify(content));
        return 'reason' in parsed ? parsed.reason : undefined;
    };

    it('accepts a development anchor, with ws and http relays', () => {
        expect(reasonOf(DEV_ANCHOR)).toBeUndefined();
        expect(reasonOf({ ...DEV_ANCHOR, relayUrl: 'http://127.0.0.1:8080' })).toBeUndefined();
        expect(reasonOf({ ...DEV_ANCHOR, keys: { [CLOUD_JWK_THUMBPRINT_VECTOR.thumbprint]: CLOUD_JWK_THUMBPRINT_VECTOR.jwk } })).toBeUndefined();
    });

    it('refuses URLs that are no bare origin of the right scheme', () => {
        expect(reasonOf({ ...DEV_ANCHOR, apiUrl: 'ws://127.0.0.1:8090' })).toMatch(/^apiUrl/);
        expect(reasonOf({ ...DEV_ANCHOR, apiUrl: 'http://127.0.0.1:8090/v1' })).toMatch(/^apiUrl/);
        expect(reasonOf({ ...DEV_ANCHOR, apiUrl: 'http://user:secret@127.0.0.1:8090' })).toMatch(/^apiUrl/);
        expect(reasonOf({ ...DEV_ANCHOR, apiUrl: 'http://127.0.0.1:8090?x=1' })).toMatch(/^apiUrl/);
        expect(reasonOf({ ...DEV_ANCHOR, relayUrl: 'not a url' })).toMatch(/^relayUrl/);
        expect(reasonOf({ ...DEV_ANCHOR, relayUrl: 42 })).toMatch(/^relayUrl/);
    });

    it('refuses a private key, a kid mismatch and an anchor without keys', () => {
        const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
        const privateJwk = privateKey.export({ format: 'jwk' });
        const kid = cloudJwkThumbprint(cloudPublicJwkOf(privateKey));
        expect(reasonOf({ ...DEV_ANCHOR, keys: { [kid]: privateJwk } })).toMatch(/not exactly a public EC P-256 JWK/);
        expect(reasonOf({ ...DEV_ANCHOR, keys: { [newKey().kid]: KEY.jwk } })).toMatch(/another thumbprint/);
        expect(reasonOf({ ...DEV_ANCHOR, keys: {} })).toMatch(/no signing key/);
        expect(reasonOf({ ...DEV_ANCHOR, keys: [KEY.jwk] })).toMatch(/keys is not an object/);
    });

    it('refuses anything but exactly apiUrl, relayUrl and keys', () => {
        expect(reasonOf({ ...DEV_ANCHOR, relayURL: 'ws://127.0.0.1:8080' })).toMatch(/exactly apiUrl, relayUrl and keys/);
        expect(reasonOf({ apiUrl: DEV_ANCHOR.apiUrl, keys: DEV_ANCHOR.keys })).toMatch(/exactly apiUrl, relayUrl and keys/);
        expect(reasonOf([DEV_ANCHOR])).toMatch(/not a JSON object/);
        expect(reasonOf('{')).toMatch(/not JSON/);
    });
});
