import { afterEach, describe, expect, it } from "@jest/globals";
import * as Fs from 'fs';
import * as Os from 'os';
import * as Path from 'path';
import { configurationPathOf } from "herp-types/app";
import { loadAppDocs, loadInstallationData, loadReleaseImages, loadAppIcon, readManifest } from "./appManifest.js";

/**
 * @file Specs of reading an app's manifest and what it delivers at install (folders, migrations and
 * the feature they name, permissions, the actAsUser request, the public api request, icon and
 * release images), and of the readme and documentation it answers on `GET /install/docs` (loadAppDocs).
 *
 * The manifest is what an app *is*, so this is written against real files in a temp directory:
 * the whole point of the file is that it can be read without a build, and a mocked filesystem would
 * test the mock's idea of "exists" rather than the one the container has.
 */
describe("appManifest", () => {

    const directories: Array<string> = [];

    afterEach(() => {
        for (const directory of directories.splice(0)) {
            Fs.rmSync(directory, { recursive: true, force: true });
        }
    });

    /** An app folder on disk. `files` are written relative to it, directories created as needed. */
    function appFolder(files: Record<string, string>): string {
        const workdir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'herp-app-'));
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
        'hid: App.69142a7f5571cd8f533539a8',
        'bundle: Bundle.691304f599c1f62ba23b1d61',
        'version: 1.1.0',
    ].join('\n');


    describe("readManifest", () => {

        it("reads what the app says it is", () => {
            const manifest = readManifest(appFolder({ 'manifest.yml': MANIFEST }));

            expect(manifest.name).toBe('shipping.herp.app');
            expect(manifest.hid).toBe('App.69142a7f5571cd8f533539a8');
            expect(manifest.version).toBe('1.1.0');
        });


        // Without the file the app has no identity to register under. Starting anyway would put
        // a nameless app on the network and leave the operator looking for it.
        it("refuses to start without a manifest", () => {
            expect(() => readManifest(appFolder({}))).toThrow(/No manifest\.yml/);
        });


        it("names every field it is missing at once", () => {
            const workdir = appFolder({ 'manifest.yml': 'name: shipping.herp.app\nlabel: Shipping' });

            expect(() => readManifest(workdir)).toThrow(/missing: hid, bundle, version/);
        });


        // A version that yml reads as a number (1.1) would reach the core as `1.1` and compare
        // against the installed version as one — quoting is the author's job, saying so is ours.
        it("rejects a version that is not a string", () => {
            const workdir = appFolder({ 'manifest.yml': MANIFEST.replace('1.1.0', '1.1') });

            expect(() => readManifest(workdir)).toThrow(/missing: version/);
        });


        it("rejects a file that holds no mapping", () => {
            expect(() => readManifest(appFolder({ 'manifest.yml': '' }))).toThrow(/empty or not a yml mapping/);
        });


        // The name becomes the container name, a network hostname and a folder on the core's host.
        // "../etc" fits none of those roles and one of them dangerously so.
        it("rejects a name that cannot be a container, host and folder name", () => {
            const workdir = appFolder({ 'manifest.yml': MANIFEST.replace('shipping.herp.app', '../../../home/user') });

            expect(() => readManifest(workdir)).toThrow(/name .* is not usable/);
        });


        it("rejects an hid or bundle outside the shape the core mints", () => {
            expect(() => readManifest(appFolder({ 'manifest.yml': MANIFEST.replace('App.69142a7f5571cd8f533539a8', 'my-app') })))
                .toThrow(/hid .* is not an app id/);
            expect(() => readManifest(appFolder({ 'manifest.yml': MANIFEST.replace('Bundle.691304f599c1f62ba23b1d61', 'shipping') })))
                .toThrow(/bundle .* is not a bundle id/);
        });


        // js-yaml expands anchors eagerly — a kilobyte of nested aliases balloons in the parsing
        // process, which for an image read is the core. Density is refused before parsing.
        it("refuses a yaml document that looks like an expansion bomb", () => {
            const bomb = `${MANIFEST}\nlol:\n  - &a [1, 2]\n${Array.from({ length: 120 }, (_, i) => `  - &b${i} [*a, *a]`).join('\n')}\n`;

            expect(() => readManifest(appFolder({ 'manifest.yml': bomb }))).toThrow(/expansion bomb/);
        });


        // Everything version-keyed — updates, migrations, release notes — degrades *silently* on
        // the core side when the version is outside semver. The author hears it here instead.
        it("rejects a version that is not semantic", () => {
            const workdir = appFolder({ 'manifest.yml': MANIFEST.replace('version: 1.1.0', 'version: v1.1.0') });

            expect(() => readManifest(workdir)).toThrow(/not semantic/);
        });


        it("reads the ports the app asks to have reachable", () => {
            const workdir = appFolder({
                'manifest.yml': `${MANIFEST}\ningress:\n  - port: 6100\n    label: WebDAV endpoint\n  - port: 6200\n    label: Metrics\n    protocol: udp\n    required: false\n`,
            });

            expect(readManifest(workdir).ingress).toEqual([
                { port: 6100, label: 'WebDAV endpoint' },
                { port: 6200, label: 'Metrics', protocol: 'udp', required: false },
            ]);
        });


        // The author can still fix this; the operator, staring at a container that refuses to be
        // created on their host, cannot.
        it("rejects an ingress port that is not a port", () => {
            const workdir = appFolder({ 'manifest.yml': `${MANIFEST}\ningress:\n  - port: 70000\n    label: Nope\n` });

            expect(() => readManifest(workdir)).toThrow(/is not a port number/);
        });


        // The label is the whole of what an operator has to decide on — a port number alone says
        // nothing about whether opening it is a good idea.
        it("rejects an ingress entry without a label", () => {
            const workdir = appFolder({ 'manifest.yml': `${MANIFEST}\ningress:\n  - port: 6100\n` });

            expect(() => readManifest(workdir)).toThrow(/needs a label/);
        });


        it("rejects the same port declared twice and an unknown protocol", () => {
            const twice = appFolder({ 'manifest.yml': `${MANIFEST}\ningress:\n  - port: 6100\n    label: One\n  - port: 6100\n    label: Two\n` });
            expect(() => readManifest(twice)).toThrow(/declares 6100\/tcp twice/);

            const protocol = appFolder({ 'manifest.yml': `${MANIFEST}\ningress:\n  - port: 6100\n    label: One\n    protocol: sctp\n` });
            expect(() => readManifest(protocol)).toThrow(/neither "tcp" nor "udp"/);
        });


        it("reads the request to act as the user", () => {
            expect(readManifest(appFolder({ 'manifest.yml': `${MANIFEST}\nactAsUser: true\n` })).actAsUser).toBe(true);
            expect(readManifest(appFolder({ 'manifest.yml': `${MANIFEST}\nactAsUser: false\n` })).actAsUser).toBe(false);
            expect(readManifest(appFolder({ 'manifest.yml': MANIFEST })).actAsUser).toBeUndefined();
        });


        // js-yaml 4 reads `yes` and a quoted "true" as strings. A flag that asks the operator to let
        // the app act as the user must never be read either way — the author hears the rule instead.
        it("rejects an actAsUser that is not a yml boolean", () => {
            expect(() => readManifest(appFolder({ 'manifest.yml': `${MANIFEST}\nactAsUser: yes\n` })))
                .toThrow(/actAsUser must be true or false — "yes" is neither/);
            expect(() => readManifest(appFolder({ 'manifest.yml': `${MANIFEST}\nactAsUser: "true"\n` })))
                .toThrow(/actAsUser must be true or false/);
        });
    });


    describe("publicApi", () => {

        it("reads the request for a public api with its prefix", () => {
            expect(readManifest(appFolder({ 'manifest.yml': `${MANIFEST}\npublicApi:\n  prefix: shop\n` })).publicApi).toEqual({ prefix: 'shop' });
            expect(readManifest(appFolder({ 'manifest.yml': MANIFEST })).publicApi).toBeUndefined();
        });

        // The prefix becomes the first segment of a public address; one that is reserved for herp, or
        // that herp Cloud could not route, must fail at the author's startup.
        it("rejects a prefix that is malformed or reserved, and a publicApi without one", () => {
            for (const prefix of ['_herp', 'api', 'apps', 'Shop', 'shop/']) {
                expect(() => readManifest(appFolder({ 'manifest.yml': `${MANIFEST}\npublicApi:\n  prefix: "${prefix}"\n` })))
                    .toThrow(/publicApi.prefix/);
            }
            expect(() => readManifest(appFolder({ 'manifest.yml': `${MANIFEST}\npublicApi: true\n` }))).toThrow(/publicApi/);
        });

        // Like actAsUser, the request rides inside the consented payload, so the operator's review covers it.
        it("carries publicApi into the installation data only when asked for", () => {
            const asking = appFolder({ 'manifest.yml': `${MANIFEST}\npublicApi:\n  prefix: shop\n` });
            const silent = appFolder({ 'manifest.yml': MANIFEST });

            expect(loadInstallationData(readManifest(asking), asking).publicApi).toEqual({ prefix: 'shop' });
            expect(loadInstallationData(readManifest(silent), silent)).not.toHaveProperty('publicApi');
        });
    });


    describe("loadInstallationData", () => {

        const FIELD = 'type: field\n_hid: Field__string.abc\nname: carrier\n';
        const MIGRATION = 'bundle: shipping\nversion: 1.1.0\noperations: []\n';

        it("reads the default folders when the manifest declares no paths", () => {
            const workdir = appFolder({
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


        // An app that ships no migrations should not have to say so.
        it("says nothing when a default folder is absent", () => {
            const workdir = appFolder({ 'manifest.yml': MANIFEST });

            const data = loadInstallationData(readManifest(workdir), workdir);

            expect(data).toMatchObject({ configurations: [], migrations: [], releases: [] });
        });


        it("reads a declared folder instead of the default one", () => {
            const workdir = appFolder({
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
            const workdir = appFolder({ 'manifest.yml': `${MANIFEST}\npaths:\n  migrations: db/changes\n` });

            expect(() => loadInstallationData(readManifest(workdir), workdir))
                .toThrow(/paths\.migrations as "db\/changes"/);
        });


        it("stops on malformed content in a folder that is there", () => {
            const workdir = appFolder({
                'manifest.yml': MANIFEST,
                'migrations/0001__backfill.migration.yml': 'bundle: shipping\noperations: []\n',
            });

            expect(() => loadInstallationData(readManifest(workdir), workdir)).toThrow(/has no version/);
        });


        // A migration the core cannot place on the version line is silently never selected — the
        // author must hear about it where every other packaging mistake lands: at startup.
        it("stops on a migration whose version is not semantic", () => {
            const workdir = appFolder({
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
            const workdir = appFolder({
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
            const workdir = appFolder({
                'manifest.yml': MANIFEST,
                'migrations/0001__backfill.migration.yml': 'bundle: shipping\nversion: 1.2.0\noperations: []\n',
            });

            expect(() => loadInstallationData(readManifest(workdir), workdir))
                .toThrow(/belongs to version 1\.2\.0, but the manifest ships 1\.1\.0/);
        });


        // Pre-release precedence matters here: 1.1.0 is numerically equal to 1.1.0-rc.1 but lies
        // beyond it, so an update ending at the rc would silently never select this migration.
        it("catches a migration beyond a pre-release manifest", () => {
            const workdir = appFolder({
                'manifest.yml': MANIFEST.replace('version: 1.1.0', 'version: 1.1.0-rc.1'),
                'migrations/0001__backfill.migration.yml': 'bundle: shipping\nversion: 1.1.0\noperations: []\n',
            });

            expect(() => loadInstallationData(readManifest(workdir), workdir))
                .toThrow(/belongs to version 1\.1\.0, but the manifest ships 1\.1\.0-rc\.1/);
        });


        // The manifest-only flag; the core's install endpoint rejects unknown keys on a permission.
        it("strips the required flag off a permission", () => {
            const workdir = appFolder({
                'manifest.yml': `${MANIFEST}\npermissions:\n  - label: Users\n    type: allow\n    schema: Content__system__users\n    actions: [read]\n    required: false\n`,
            });

            const data = loadInstallationData(readManifest(workdir), workdir);

            expect(data.permissions).toEqual([
                { label: 'Users', type: 'allow', schema: 'Content__system__users', actions: ['read'] },
            ]);
        });


        // The request rides inside the consented payload, so the operator's review covers it — and
        // only when asked for, so the digest of an app that does not ask stays what it was.
        it("carries actAsUser into the installation data only when it is true", () => {
            const asking = appFolder({ 'manifest.yml': `${MANIFEST}\nactAsUser: true\n` });
            const declining = appFolder({ 'manifest.yml': `${MANIFEST}\nactAsUser: false\n` });
            const silent = appFolder({ 'manifest.yml': MANIFEST });

            expect(loadInstallationData(readManifest(asking), asking).actAsUser).toBe(true);
            expect(loadInstallationData(readManifest(declining), declining)).not.toHaveProperty('actAsUser');
            expect(loadInstallationData(readManifest(silent), silent)).not.toHaveProperty('actAsUser');
        });


        // The one path that is written to rather than read. Both the app and the core resolve it
        // through the same helper, which is what keeps the bind-mount and the file in one place.
        it("resolves where the app keeps its own configuration", () => {
            const declared = readManifest(appFolder({ 'manifest.yml': `${MANIFEST}\npaths:\n  configuration: var/instance\n` }));
            const plain = readManifest(appFolder({ 'manifest.yml': MANIFEST }));

            expect(configurationPathOf(declared)).toBe('var/instance');
            expect(configurationPathOf(plain)).toBe('configuration');
        });


        describe("loadAppIcon", () => {
            const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>';

            it("finds the conventional icon and carries it as base64", () => {
                const workdir = appFolder({ 'manifest.yml': MANIFEST, 'icon.svg': SVG });

                const icon = loadAppIcon(readManifest(workdir), workdir);

                expect(icon).toMatchObject({ filename: 'icon.svg', mimeType: 'image/svg+xml' });
                expect(Buffer.from(icon!.content, 'base64').toString('utf8')).toBe(SVG);
            });


            it("has none when no icon ships — and fails when a declared one is missing", () => {
                const plain = appFolder({ 'manifest.yml': MANIFEST });
                expect(loadAppIcon(readManifest(plain), plain)).toBeUndefined();

                const declared = appFolder({ 'manifest.yml': `${MANIFEST}\nicon: art/logo.svg\n` });
                expect(() => loadAppIcon(readManifest(declared), declared)).toThrow(/declares icon as "art\/logo.svg"/);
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
                const workdir = appFolder({ 'manifest.yml': MANIFEST, 'icon.svg': svg });

                expect(() => loadAppIcon(readManifest(workdir), workdir)).toThrow(/carries script/);
            });


            it("refuses a png that is not one", () => {
                const workdir = appFolder({ 'manifest.yml': MANIFEST, 'icon.png': 'just text' });

                expect(() => loadAppIcon(readManifest(workdir), workdir)).toThrow(/not actually a png/);
            });
        });


        describe("loadReleaseImages", () => {

            /** What the loader answers for the folder's releases, in one call. */
            function imagesOf(workdir: string) {
                const manifest = readManifest(workdir);
                return loadReleaseImages(manifest, workdir, loadInstallationData(manifest, workdir).releases ?? []);
            }

            const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>';

            it("loads exactly the package-relative images the notes reference, bytes intact", () => {
                const workdir = appFolder({
                    'manifest.yml': MANIFEST,
                    'releases/1.2.0.md': 'See ![the list](./assets/list.svg) and ![shot](assets/shot.png).\n\n![ext](https://example.com/x.png)',
                    'releases/assets/list.svg': SVG,
                });
                const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);
                Fs.writeFileSync(Path.join(workdir, 'releases/assets/shot.png'), png);

                const images = imagesOf(workdir);

                expect(images.map((image) => [image.path, image.mimeType])).toEqual([
                    ['assets/list.svg', 'image/svg+xml'],
                    ['assets/shot.png', 'image/png'],
                ]);
                expect(Buffer.from(images[1].content, 'base64').equals(png)).toBe(true);
            });


            // The reference is an intent, like a declared icon: an intent the package cannot meet
            // fails at the author's own startup, not at the operator's review.
            it("fails when a note references an image the package does not ship", () => {
                const workdir = appFolder({ 'manifest.yml': MANIFEST, 'releases/1.2.0.md': '![gone](assets/gone.png)' });

                expect(() => imagesOf(workdir)).toThrow(/references the image "assets\/gone.png"/);
            });


            it("refuses a scripted svg and a png that is not one", () => {
                const scripted = appFolder({
                    'manifest.yml': MANIFEST,
                    'releases/1.2.0.md': '![x](assets/x.svg)',
                    'releases/assets/x.svg': '<svg/onload=alert(1)>',
                });
                expect(() => imagesOf(scripted)).toThrow(/carries script/);

                const fake = appFolder({
                    'manifest.yml': MANIFEST,
                    'releases/1.2.0.md': '![x](assets/x.png)',
                    'releases/assets/x.png': 'just text',
                });
                expect(() => imagesOf(fake)).toThrow(/not actually a png/);
            });


            // External URLs are the renderer's business (shown as alt text, never fetched); an
            // absolute, escaping or backslashed path points at nothing the package delivers, and
            // the `<…>` form is not resolved by the browser-side renderer — both parsers agree.
            it("ignores external, absolute, inline, escaping, backslashed and bracketed references", () => {
                const workdir = appFolder({
                    'manifest.yml': MANIFEST,
                    'releases/1.2.0.md': [
                        '![a](https://x/y.png) ![b](/etc/x.png) ![c](../icon.svg) ![d](data:image/png;base64,AAAA)',
                        '![e](..\\\\..\\\\icon.svg) ![f](<assets/x.png>)',
                    ].join('\n'),
                });

                expect(imagesOf(workdir)).toEqual([]);
            });


            // The parser runs on the core against notes from unconsented packages — a crafted,
            // never-closed reference must not send it quadratic.
            it("stays fast on a note built to stall a backtracking parser", () => {
                const workdir = appFolder({
                    'manifest.yml': MANIFEST,
                    'releases/1.2.0.md': '![](' + 'a'.repeat(400_000),
                });

                const start = Date.now();
                expect(imagesOf(workdir)).toEqual([]);
                expect(Date.now() - start).toBeLessThan(1000);
            });
        });


        it("merges what the manifest declares inline with what the folders hold", () => {
            const workdir = appFolder({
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


    // A migration of a feature runs only where the feature is installed, so `feature` must name a
    // feature yml of the package in the migration's bundle. The core refuses a wrong one at the
    // operator's install. The author hears about it at their own startup instead.
    describe("the feature of an app migration", () => {

        const BUNDLE_YML = 'type: bundle\n_hid: Bundle.691304f599c1f62ba23b1d61\nname: shipping\nlabel: Shipping\n';
        const BILLING = 'Feature.6b12a0766f38c5e88040e87a';
        const FEATURE_YML = `type: feature\n_hid: ${BILLING}\nbundle: Bundle.691304f599c1f62ba23b1d61\nname: billing\nlabel: Billing\n`;
        const migration = (feature: string, operations = 'operations: []', bundle = 'shipping'): string =>
            `bundle: ${bundle}\nversion: 1.1.0\nfeature: ${feature}\n${operations}\n`;

        it("takes a migration that names a feature of the package in its bundle", () => {
            const workdir = appFolder({
                'manifest.yml': MANIFEST,
                'config/shipping.bundle.yml': BUNDLE_YML,
                'config/features/billing/billing.feature.yml': FEATURE_YML,
                'migrations/0001__billing.migration.yml': migration(BILLING),
            });

            const data = loadInstallationData(readManifest(workdir), workdir);

            expect(data.migrations?.[0]).toMatchObject({ bundle: 'shipping', feature: BILLING });
        });


        // The bundle yml may already lie on the instance. Without it the package cannot say the
        // name of the feature's bundle, and the core checks that against the instance.
        it("takes it without the bundle yml in the package", () => {
            const workdir = appFolder({
                'manifest.yml': MANIFEST,
                'config/features/billing/billing.feature.yml': FEATURE_YML,
                'migrations/0001__billing.migration.yml': migration(BILLING, 'operations: []', 'anything'),
            });

            expect(() => loadInstallationData(readManifest(workdir), workdir)).not.toThrow();
        });


        it("stops on a feature that is no Feature hid", () => {
            const workdir = appFolder({
                'manifest.yml': MANIFEST,
                'config/features/billing/billing.feature.yml': FEATURE_YML,
                'migrations/0001__billing.migration.yml': migration('billing'),
            });

            expect(() => loadInstallationData(readManifest(workdir), workdir))
                .toThrow(/0001__billing\.migration \(1\.1\.0\): feature "billing" is no Feature hid/);
        });


        it("stops on a feature no feature yml of the package holds", () => {
            const workdir = appFolder({
                'manifest.yml': MANIFEST,
                'config/features/billing/billing.feature.yml': FEATURE_YML,
                'migrations/0001__other.migration.yml': migration('Feature.6b12a0766f38c5e88040e870'),
            });

            expect(() => loadInstallationData(readManifest(workdir), workdir))
                .toThrow(/feature Feature\.6b12a0766f38c5e88040e870 is no feature this package delivers/);
        });


        it("stops on a feature of another bundle than the migration's", () => {
            const workdir = appFolder({
                'manifest.yml': MANIFEST,
                'config/shipping.bundle.yml': BUNDLE_YML,
                'config/features/billing/billing.feature.yml': FEATURE_YML,
                'migrations/0001__billing.migration.yml': migration(BILLING, 'operations: []', 'masterdata'),
            });

            expect(() => loadInstallationData(readManifest(workdir), workdir))
                .toThrow(/feature "billing" belongs to bundle "shipping", not to "masterdata"/);
        });


        // The delivered configuration says what a document belongs to, and a feature is installed
        // by the selection only. The core refuses both, so the package does too.
        it("stops on an operation that carries feature or writes a feature", () => {
            const carrying = appFolder({
                'manifest.yml': MANIFEST,
                'migrations/0001__form.migration.yml': 'bundle: shipping\nversion: 1.1.0\noperations:\n  - action: ensureForm\n    params: { bundle: shipping, name: f, feature: null }\n',
            });
            const writing = appFolder({
                'manifest.yml': MANIFEST,
                'migrations/0001__feature.migration.yml': 'bundle: shipping\nversion: 1.1.0\noperations:\n  - action: ensureFeature\n    params: { bundle: shipping, name: billing }\n',
            });

            expect(() => loadInstallationData(readManifest(carrying), carrying))
                .toThrow(/"ensureForm" carries feature, which no app migration may ship/);
            expect(() => loadInstallationData(readManifest(writing), writing))
                .toThrow(/"ensureFeature" writes a feature/);
        });


        it("names every wrong migration at once", () => {
            const workdir = appFolder({
                'manifest.yml': MANIFEST,
                'config/features/billing/billing.feature.yml': FEATURE_YML,
                'migrations/0001__first.migration.yml': migration('first'),
                'migrations/0002__second.migration.yml': migration('second'),
            });

            expect(() => loadInstallationData(readManifest(workdir), workdir))
                .toThrow(/0001__first\.migration[\s\S]*0002__second\.migration/);
        });
    });


    describe("loadAppDocs", () => {

        const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);

        function docsOf(workdir: string) {
            return loadAppDocs(readManifest(workdir), workdir);
        }

        it("reads the readme and the docs pages, index first, with subfolders", () => {
            const workdir = appFolder({
                'manifest.yml': MANIFEST,
                'Readme.md': '# Shipping',
                'docs/index.md': '# Start',
                'docs/guide/setup.md': '# Setup',
                'docs/notes.txt': 'not a page',
            });

            const docs = docsOf(workdir);

            expect(docs.readme).toEqual({ name: 'Readme.md', content: '# Shipping' });
            expect(docs.pages?.map((page) => page.name)).toEqual(['index.md', 'guide/setup.md']);
            expect(docs.images).toEqual([]);
        });

        it("answers empty for an app without readme and docs", () => {
            expect(docsOf(appFolder({ 'manifest.yml': MANIFEST }))).toEqual({ images: [] });
        });

        it("has no pages for a docs folder without index.md", () => {
            const docs = docsOf(appFolder({ 'manifest.yml': MANIFEST, 'docs/setup.md': '# Setup' }));
            expect(docs.pages).toBeUndefined();
        });

        it("loads the images readme and pages reference, scoped and resolved relative to the page", () => {
            const workdir = appFolder({
                'manifest.yml': MANIFEST,
                'README.md': '![logo](assets/logo.png)',
                'docs/index.md': '![a](images/a.png)',
                'docs/guide/setup.md': '![a again](../images/a.png) ![ext](https://example.com/x.png)',
            });
            Fs.mkdirSync(Path.join(workdir, 'assets'));
            Fs.writeFileSync(Path.join(workdir, 'assets/logo.png'), PNG);
            Fs.mkdirSync(Path.join(workdir, 'docs/images'));
            Fs.writeFileSync(Path.join(workdir, 'docs/images/a.png'), PNG);

            const docs = docsOf(workdir);

            expect(docs.images?.map((image) => [image.path, image.mimeType])).toEqual([
                ['readme/assets/logo.png', 'image/png'],
                ['docs/images/a.png', 'image/png'],
            ]);
            expect(Buffer.from(docs.images?.[0].content ?? '', 'base64').equals(PNG)).toBe(true);
        });

        it("drops refs that leave the docs folder instead of reading them", () => {
            const workdir = appFolder({
                'manifest.yml': MANIFEST,
                'docs/index.md': '![x](../manifest.png) ![y](../../etc/passwd.png)',
                'manifest.png': 'never read',
            });

            expect(docsOf(workdir).images).toEqual([]);
        });

        it("is strict for the author: a missing image, a declared but missing readme or docs folder, a declared docs folder without index.md", () => {
            expect(() => docsOf(appFolder({ 'manifest.yml': MANIFEST, 'docs/index.md': '![gone](gone.png)' })))
                .toThrow(/references the image "gone.png"/);
            expect(() => docsOf(appFolder({ 'manifest.yml': `${MANIFEST}\nreadme: INFO.md\n` })))
                .toThrow(/declares readme/);
            expect(() => docsOf(appFolder({ 'manifest.yml': `${MANIFEST}\npaths:\n  docs: handbook\n` })))
                .toThrow(/declares paths.docs/);
            expect(() => docsOf(appFolder({ 'manifest.yml': `${MANIFEST}\npaths:\n  docs: handbook\n`, 'handbook/setup.md': '# Setup' })))
                .toThrow(/index.md/);
        });

        it("refuses a declared readme outside the app folder", () => {
            expect(() => docsOf(appFolder({ 'manifest.yml': `${MANIFEST}\nreadme: ../README.md\n` })))
                .toThrow(/inside the app folder/);
        });

        it("refuses a documentation image that is not what it says", () => {
            const workdir = appFolder({
                'manifest.yml': MANIFEST,
                'docs/index.md': '![x](x.png)',
                'docs/x.png': 'just text',
            });
            expect(() => docsOf(workdir)).toThrow(/documentation image "x.png" is not actually a png/);
        });
    });
});
