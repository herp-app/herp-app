import { afterEach, describe, expect, it } from "@jest/globals";
import * as Fs from 'fs';
import * as Os from 'os';
import * as Path from 'path';
import { configurationPathOf } from "herp-types/service";
import { loadInstallationData, loadServiceIcon, readManifest } from "./serviceManifest.js";

/**
 * The manifest is what a service *is*, so this is written against real files in a temp directory:
 * the whole point of the file is that it can be read without a build, and a mocked filesystem would
 * test the mock's idea of "exists" rather than the one the container has.
 */
describe("serviceManifest", () => {

    const directories: Array<string> = [];

    afterEach(() => {
        for (const directory of directories.splice(0)) {
            Fs.rmSync(directory, { recursive: true, force: true });
        }
    });

    /** A service folder on disk. `files` are written relative to it, directories created as needed. */
    function serviceFolder(files: Record<string, string>): string {
        const workdir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'herp-service-'));
        directories.push(workdir);

        for (const [name, content] of Object.entries(files)) {
            const file = Path.join(workdir, name);
            Fs.mkdirSync(Path.dirname(file), { recursive: true });
            Fs.writeFileSync(file, content);
        }
        return workdir;
    }

    const MANIFEST = [
        'name: shipping.herp.app',
        'label: Shipping Manager',
        'hid: Microservice.69142a7f5571cd8f533539a8',
        'bundle: Bundle.691304f599c1f62ba23b1d61',
        'version: 1.1.0',
    ].join('\n');


    describe("readManifest", () => {

        it("reads what the service says it is", () => {
            const manifest = readManifest(serviceFolder({ 'manifest.yml': MANIFEST }));

            expect(manifest.name).toBe('shipping.herp.app');
            expect(manifest.hid).toBe('Microservice.69142a7f5571cd8f533539a8');
            expect(manifest.version).toBe('1.1.0');
        });


        // Without the file the service has no identity to register under. Starting anyway would put
        // a nameless service on the network and leave the operator looking for it.
        it("refuses to start without a manifest", () => {
            expect(() => readManifest(serviceFolder({}))).toThrow(/No manifest\.yml/);
        });


        it("names every field it is missing at once", () => {
            const workdir = serviceFolder({ 'manifest.yml': 'name: shipping.herp.app\nlabel: Shipping' });

            expect(() => readManifest(workdir)).toThrow(/missing: hid, bundle, version/);
        });


        // A version that yml reads as a number (1.1) would reach the core as `1.1` and compare
        // against the installed version as one — quoting is the author's job, saying so is ours.
        it("rejects a version that is not a string", () => {
            const workdir = serviceFolder({ 'manifest.yml': MANIFEST.replace('1.1.0', '1.1') });

            expect(() => readManifest(workdir)).toThrow(/missing: version/);
        });


        it("rejects a file that holds no mapping", () => {
            expect(() => readManifest(serviceFolder({ 'manifest.yml': '' }))).toThrow(/empty or not a yml mapping/);
        });


        // The name becomes the container name, a network hostname and a folder on the core's host.
        // "../etc" fits none of those roles and one of them dangerously so.
        it("rejects a name that cannot be a container, host and folder name", () => {
            const workdir = serviceFolder({ 'manifest.yml': MANIFEST.replace('shipping.herp.app', '../../../home/user') });

            expect(() => readManifest(workdir)).toThrow(/name .* is not usable/);
        });


        it("rejects an hid or bundle outside the shape the core mints", () => {
            expect(() => readManifest(serviceFolder({ 'manifest.yml': MANIFEST.replace('Microservice.69142a7f5571cd8f533539a8', 'my-service') })))
                .toThrow(/hid .* is not a service id/);
            expect(() => readManifest(serviceFolder({ 'manifest.yml': MANIFEST.replace('Bundle.691304f599c1f62ba23b1d61', 'shipping') })))
                .toThrow(/bundle .* is not a bundle id/);
        });


        // js-yaml expands anchors eagerly — a kilobyte of nested aliases balloons in the parsing
        // process, which for an image read is the core. Density is refused before parsing.
        it("refuses a yaml document that looks like an expansion bomb", () => {
            const bomb = `${MANIFEST}\nlol:\n  - &a [1, 2]\n${Array.from({ length: 120 }, (_, i) => `  - &b${i} [*a, *a]`).join('\n')}\n`;

            expect(() => readManifest(serviceFolder({ 'manifest.yml': bomb }))).toThrow(/expansion bomb/);
        });


        // Everything version-keyed — updates, migrations, release notes — degrades *silently* on
        // the core side when the version is outside semver. The author hears it here instead.
        it("rejects a version that is not semantic", () => {
            const workdir = serviceFolder({ 'manifest.yml': MANIFEST.replace('version: 1.1.0', 'version: v1.1.0') });

            expect(() => readManifest(workdir)).toThrow(/not semantic/);
        });
    });


    describe("loadInstallationData", () => {

        const FIELD = 'type: field\n_hid: Field__string.abc\nname: carrier\n';
        const MIGRATION = 'bundle: shipping\nversion: 1.1.0\noperations: []\n';

        it("reads the default folders when the manifest declares no paths", () => {
            const workdir = serviceFolder({
                'manifest.yml': MANIFEST,
                'config/carrier.field.yml': FIELD,
                'migrations/0001__backfill.migration.yml': MIGRATION,
                'releases/1.1.0.md': '# 1.1.0',
            });

            const data = loadInstallationData(readManifest(workdir), workdir);

            expect(data.configurations).toHaveLength(1);
            expect(data.migrations).toEqual([{ bundle: 'shipping', version: '1.1.0', operations: [], label: '0001__backfill.migration' }]);
            expect(data.releases).toEqual([{ version: '1.1.0', notes: '# 1.1.0' }]);
        });


        // A service that ships no migrations should not have to say so.
        it("says nothing when a default folder is absent", () => {
            const workdir = serviceFolder({ 'manifest.yml': MANIFEST });

            const data = loadInstallationData(readManifest(workdir), workdir);

            expect(data).toMatchObject({ configurations: [], migrations: [], releases: [] });
        });


        it("reads a declared folder instead of the default one", () => {
            const workdir = serviceFolder({
                'manifest.yml': `${MANIFEST}\npaths:\n  config: bundle\n`,
                'bundle/carrier.field.yml': FIELD,
                'config/ignored.field.yml': 'type: field\n_hid: Field__string.xyz\n',
            });

            const data = loadInstallationData(readManifest(workdir), workdir);

            expect(data.configurations).toEqual([{ type: 'field', _hid: 'Field__string.abc', name: 'carrier' }]);
        });


        // Declaring a path is an intent, and an intent that cannot be met is a broken image: the
        // folder did not make it in, and the install would quietly configure nothing.
        it("stops when a declared folder is missing", () => {
            const workdir = serviceFolder({ 'manifest.yml': `${MANIFEST}\npaths:\n  migrations: db/changes\n` });

            expect(() => loadInstallationData(readManifest(workdir), workdir))
                .toThrow(/paths\.migrations as "db\/changes"/);
        });


        it("stops on malformed content in a folder that is there", () => {
            const workdir = serviceFolder({
                'manifest.yml': MANIFEST,
                'migrations/0001__backfill.migration.yml': 'bundle: shipping\noperations: []\n',
            });

            expect(() => loadInstallationData(readManifest(workdir), workdir)).toThrow(/has no version/);
        });


        // A migration the core cannot place on the version line is silently never selected — the
        // author must hear about it where every other packaging mistake lands: at startup.
        it("stops on a migration whose version is not semantic", () => {
            const workdir = serviceFolder({
                'manifest.yml': MANIFEST,
                'migrations/0001__backfill.migration.yml': 'bundle: shipping\nversion: "1.1"\noperations: []\n',
            });

            expect(() => loadInstallationData(readManifest(workdir), workdir)).toThrow(/not semantic/);
        });


        // The documented authoring path is copying a core-written migration file as it is — and
        // such a file carries the core's bookkeeping (_mid, source, sequence), which the install
        // validation rightly refuses as unknown keys. The parser strips it: that identity belongs
        // to the installation that wrote the file, and the receiving core mints its own.
        it("strips the core's bookkeeping off a copied migration file", () => {
            const workdir = serviceFolder({
                'manifest.yml': MANIFEST,
                'migrations/0002__rename.migration.yml': [
                    '_mid: Migration.shipping.35',
                    'source: rest-api',
                    'sequence: 35',
                    'bundle: shipping',
                    'label: Rename active',
                    'version: 1.1.0',
                    'operations:',
                    '  - action: renameField',
                    '    params: { entity: carrier, from: active, to: inUse, bundle: shipping }',
                ].join('\n'),
            });

            const data = loadInstallationData(readManifest(workdir), workdir);

            expect(data.migrations).toHaveLength(1);
            expect(data.migrations?.[0]).toEqual({
                bundle: 'shipping',
                label: 'Rename active',
                version: '1.1.0',
                operations: [{ action: 'renameField', params: { entity: 'carrier', from: 'active', to: 'inUse', bundle: 'shipping' } }],
            });
        });


        // The classic slip: a migration for the next version committed without raising the
        // manifest's — no update range can ever include it, and nothing would ever say so.
        it("stops on a migration beyond the version the manifest ships", () => {
            const workdir = serviceFolder({
                'manifest.yml': MANIFEST,
                'migrations/0001__backfill.migration.yml': 'bundle: shipping\nversion: 1.2.0\noperations: []\n',
            });

            expect(() => loadInstallationData(readManifest(workdir), workdir))
                .toThrow(/belongs to version 1\.2\.0, but the manifest ships 1\.1\.0/);
        });


        // Pre-release precedence matters here: 1.1.0 is numerically equal to 1.1.0-rc.1 but lies
        // beyond it, so an update ending at the rc would silently never select this migration.
        it("catches a migration beyond a pre-release manifest", () => {
            const workdir = serviceFolder({
                'manifest.yml': MANIFEST.replace('version: 1.1.0', 'version: 1.1.0-rc.1'),
                'migrations/0001__backfill.migration.yml': 'bundle: shipping\nversion: 1.1.0\noperations: []\n',
            });

            expect(() => loadInstallationData(readManifest(workdir), workdir))
                .toThrow(/belongs to version 1\.1\.0, but the manifest ships 1\.1\.0-rc\.1/);
        });


        // The manifest-only flag; the core's install endpoint rejects unknown keys on a permission.
        it("strips the required flag off a permission", () => {
            const workdir = serviceFolder({
                'manifest.yml': `${MANIFEST}\npermissions:\n  - label: Users\n    type: allow\n    schema: Content__system__users\n    actions: [read]\n    required: false\n`,
            });

            const data = loadInstallationData(readManifest(workdir), workdir);

            expect(data.permissions).toEqual([
                { label: 'Users', type: 'allow', schema: 'Content__system__users', actions: ['read'] },
            ]);
        });


        // The one path that is written to rather than read. Both the service and the core resolve it
        // through the same helper, which is what keeps the bind-mount and the file in one place.
        it("resolves where the service keeps its own configuration", () => {
            const declared = readManifest(serviceFolder({ 'manifest.yml': `${MANIFEST}\npaths:\n  configuration: var/instance\n` }));
            const plain = readManifest(serviceFolder({ 'manifest.yml': MANIFEST }));

            expect(configurationPathOf(declared)).toBe('var/instance');
            expect(configurationPathOf(plain)).toBe('configuration');
        });


        describe("loadServiceIcon", () => {
            const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>';

            it("finds the conventional icon and carries it as base64", () => {
                const workdir = serviceFolder({ 'manifest.yml': MANIFEST, 'icon.svg': SVG });

                const icon = loadServiceIcon(readManifest(workdir), workdir);

                expect(icon).toMatchObject({ filename: 'icon.svg', mimeType: 'image/svg+xml' });
                expect(Buffer.from(icon!.content, 'base64').toString('utf8')).toBe(SVG);
            });


            it("has none when no icon ships — and fails when a declared one is missing", () => {
                const plain = serviceFolder({ 'manifest.yml': MANIFEST });
                expect(loadServiceIcon(readManifest(plain), plain)).toBeUndefined();

                const declared = serviceFolder({ 'manifest.yml': `${MANIFEST}\nicon: art/logo.svg\n` });
                expect(() => loadServiceIcon(readManifest(declared), declared)).toThrow(/declares icon as "art\/logo.svg"/);
            });


            // The renderer is the real gate (icons only ever render through <img>) — this is the
            // author hearing about a scripted icon at their own desk. The shapes cover the ways
            // script rides in an svg: element, handler (with and without a whitespace separator),
            // javascript: href, embedded HTML.
            it.each([
                ['an on* handler', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect/></svg>'],
                ['a separator-free handler', '<svg/onload=alert(1)>'],
                ['a script element', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
                ['a javascript: href', '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect/></a></svg>'],
                ['a foreignObject', '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><iframe src="https://x"/></foreignObject></svg>'],
            ])("refuses an svg that carries script via %s", (_shape, svg) => {
                const workdir = serviceFolder({ 'manifest.yml': MANIFEST, 'icon.svg': svg });

                expect(() => loadServiceIcon(readManifest(workdir), workdir)).toThrow(/carries script/);
            });


            it("refuses a png that is not one", () => {
                const workdir = serviceFolder({ 'manifest.yml': MANIFEST, 'icon.png': 'just text' });

                expect(() => loadServiceIcon(readManifest(workdir), workdir)).toThrow(/not actually a png/);
            });
        });


        it("merges what the manifest declares inline with what the folders hold", () => {
            const workdir = serviceFolder({
                'manifest.yml': `${MANIFEST}\nreleases:\n  - version: 1.0.0\n    notes: from the manifest\n`,
                'releases/1.1.0.md': '# 1.1.0',
            });

            const data = loadInstallationData(readManifest(workdir), workdir);

            expect(data.releases).toEqual([
                { version: '1.0.0', notes: 'from the manifest' },
                { version: '1.1.0', notes: '# 1.1.0' },
            ]);
        });
    });
});
