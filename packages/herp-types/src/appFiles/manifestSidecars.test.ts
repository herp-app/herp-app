import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as yaml from 'js-yaml';
import type { IAppManifest } from '../IAppManifest.js';
import {
    SIDECAR_NAME_PATTERN,
    assertSidecarBlock,
    installationDataFromManifest,
    parseManifest,
    sidecarBlockOf,
    sidecarEnvironmentKeys,
} from './index.js';

/**
 * @file The manifest rules for volumes and sidecars: the name pattern (so the env names of a sidecar
 * are valid), a pinned image, only named volumes, no privileges, devices, host network or host
 * folders, optional sidecars with a default, and that the sidecar block goes into the installation
 * data (so the consent checksum covers it) only when the manifest has one. A block from another
 * source, like the install answer of an endpoint, is held to the same rules.
 */

const BASE = {
    name: 'pdf.herp.app',
    label: 'PDF',
    hid: 'App.6aaceb5911d9cad223cae548',
    bundle: 'Bundle.6aaceb5a06354c0158ed3599',
    version: '1.0.0',
};

const GOTENBERG = {
    name: 'gotenberg',
    label: 'Gotenberg',
    image: 'gotenberg/gotenberg:8.12.0',
    port: 3000,
};

const SAMBA = {
    name: 'samba',
    label: 'File share',
    image: 'ghcr.io/servercontainers/samba:a3.20.2-s4.20.6-r0',
    volumes: [{ name: 'share', path: '/shares/files' }, { name: 'sambaconf', path: '/etc/samba/herp', readOnly: true }],
    ingress: [{ port: 445, label: 'SMB' }],
    required: false,
    enabledByDefault: true,
    startAfterApp: true,
};

/** Parse a manifest built from the base fields plus these. */
function parse(extra: Record<string, unknown>): IAppManifest {
    return parseManifest(yaml.dump({ ...BASE, ...extra }), 'manifest.yml');
}

describe('volumes', () => {
    it('reads named volumes, with or without a path in the app container', () => {
        const manifest = parse({ volumes: [{ name: 'share', path: '/data/share' }, { name: 'sambaconf' }] });
        assert.deepEqual(manifest.volumes, [{ name: 'share', path: '/data/share' }, { name: 'sambaconf' }]);
    });

    it('refuses a volume name that is not a name', () => {
        assert.throws(() => parse({ volumes: [{ name: '/srv/data' }] }), /volume name "\/srv\/data"/);
        assert.throws(() => parse({ volumes: [{ name: 'Share' }] }), /volume name "Share"/);
    });

    it('refuses a volume declared twice and a path that is not absolute or walks up', () => {
        assert.throws(() => parse({ volumes: [{ name: 'a' }, { name: 'a' }] }), /twice/);
        assert.throws(() => parse({ volumes: [{ name: 'a', path: 'data' }] }), /absolute path/);
        assert.throws(() => parse({ volumes: [{ name: 'a', path: '/data/../etc' }] }), /absolute path/);
        assert.throws(() => parse({ volumes: [{ name: 'a', path: '/' }] }), /absolute path/);
    });

    it('refuses a host folder', () => {
        assert.throws(() => parse({ volumes: [{ name: 'a', hostPath: '/srv' }] }), /may not set "hostPath"/);
    });
});

describe('sidecars', () => {
    it('reads a sidecar with its image, port and env', () => {
        const manifest = parse({ sidecars: [{ ...GOTENBERG, env: { LOG_LEVEL: 'info' }, command: ['gotenberg', '--api-timeout=60s'] }] });
        assert.equal(manifest.sidecars?.[0].name, 'gotenberg');
        assert.deepEqual(manifest.sidecars?.[0].command, ['gotenberg', '--api-timeout=60s']);
    });

    it('reads an optional sidecar with volumes, ingress and a start after the app', () => {
        const manifest = parse({ volumes: [{ name: 'share' }, { name: 'sambaconf', path: '/app/samba' }], sidecars: [SAMBA] });
        assert.equal(manifest.sidecars?.[0].required, false);
        assert.equal(manifest.sidecars?.[0].startAfterApp, true);
    });

    it('takes only names that make valid env names', () => {
        assert.equal(SIDECAR_NAME_PATTERN.test('gotenberg'), true);
        assert.equal(SIDECAR_NAME_PATTERN.test('smb_1'), true);
        for (const name of ['1smb', 'smb-share', 'Smb', 'a_very_long_sidecar_name', '']) {
            assert.equal(SIDECAR_NAME_PATTERN.test(name), false, name);
            assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, name }] }), /sidecar name/);
        }
    });

    it('names the env keys the app reads the address of a sidecar from', () => {
        assert.deepEqual(sidecarEnvironmentKeys('smb_1'), { host: 'HERP_SIDECAR_SMB_1_HOST', port: 'HERP_SIDECAR_SMB_1_PORT' });
    });

    it('refuses "next", it is the suffix of an update candidate', () => {
        assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, name: 'next' }] }), /reserved/);
    });

    it('refuses a sidecar declared twice, and one without a label', () => {
        assert.throws(() => parse({ sidecars: [GOTENBERG, GOTENBERG] }), /twice/);
        assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, label: '' }] }), /label/);
    });

    it('needs a pinned image', () => {
        assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, image: 'gotenberg/gotenberg' }] }), /pinned/);
        assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, image: 'gotenberg/gotenberg:latest' }] }), /pinned/);
        assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, image: 'gotenberg/gotenberg:8 --privileged' }] }), /pinned/);
        assert.doesNotThrow(() => parse({ sidecars: [{ ...GOTENBERG, image: `gotenberg/gotenberg@sha256:${'a'.repeat(64)}` }] }));
        assert.doesNotThrow(() => parse({ sidecars: [{ ...GOTENBERG, image: 'registry.example.com:5000/tools/gotenberg:8.12.0' }] }));
    });

    it('refuses privileges, capabilities, devices, the host network and host folders', () => {
        for (const key of ['privileged', 'cap_add', 'capabilities', 'devices', 'network_mode', 'hostNetwork', 'binds', 'pid']) {
            assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, [key]: true }] }), new RegExp(`may not set "${key}"`), key);
        }
    });

    it('mounts only volumes the manifest declares', () => {
        assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, volumes: [{ name: 'share', path: '/data' }] }] }), /not declared/);
        assert.throws(() => parse({ volumes: [{ name: 'share' }], sidecars: [{ ...GOTENBERG, volumes: [{ name: '/srv', path: '/data' }] }] }), /not declared/);
        assert.throws(() => parse({ volumes: [{ name: 'share' }], sidecars: [{ ...GOTENBERG, volumes: [{ name: 'share', path: 'data' }] }] }), /absolute path/);
    });

    it('refuses a bad port, env, command or user', () => {
        assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, port: 70000 }] }), /port/);
        assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, env: { 'BAD-KEY': 'x' } }] }), /env/);
        assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, env: { PORT: 3000 } }] }), /string/);
        assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, command: 'gotenberg --x' }] }), /command/);
        assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, user: 'root; rm' }] }), /user/);
    });

    it('checks the ingress of a sidecar like the ingress of the app', () => {
        assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, ingress: [{ port: 445 }] }] }), /label/);
    });

    it('takes a default only for an optional sidecar', () => {
        assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, enabledByDefault: false }] }), /optional/);
        assert.throws(() => parse({ sidecars: [{ ...GOTENBERG, required: 'no' }] }), /required/);
    });
});

describe('the sidecar block in the installation data', () => {
    it('is left out when the manifest has none, so the digest of other apps stays the same', () => {
        const data = installationDataFromManifest(parse({}), () => undefined);
        assert.equal('sidecars' in data, false);
        assert.equal('volumes' in data, false);
    });

    it('goes into the installation data, so the consent covers it', () => {
        const manifest = parse({ volumes: [{ name: 'share' }, { name: 'sambaconf', path: '/app/samba' }], sidecars: [GOTENBERG, SAMBA] });
        const data = installationDataFromManifest(manifest, () => undefined);
        assert.deepEqual(data.sidecars, sidecarBlockOf(manifest).sidecars);
        assert.deepEqual(data.volumes, [{ name: 'share' }, { name: 'sambaconf', path: '/app/samba' }]);
    });

    it('keeps only the known keys, so the same block always gives the same digest', () => {
        const manifest = parse({ sidecars: [{ ...GOTENBERG, description: 'Renders html' }] });
        assert.deepEqual(sidecarBlockOf(manifest).sidecars, [{ name: 'gotenberg', label: 'Gotenberg', description: 'Renders html', image: 'gotenberg/gotenberg:8.12.0', port: 3000 }]);
    });
});

describe('a sidecar block from another source', () => {
    it('is held to the same rules as the manifest', () => {
        assert.doesNotThrow(() => assertSidecarBlock({ sidecars: [GOTENBERG] }, 'install answer'));
        assert.throws(() => assertSidecarBlock({ sidecars: [{ ...GOTENBERG, privileged: true }] }, 'install answer'), /may not set "privileged"/);
        assert.throws(() => assertSidecarBlock({ volumes: [{ name: '/srv' }] }, 'install answer'), /volume name/);
    });
});
