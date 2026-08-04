import { afterEach, describe, expect, it } from "@jest/globals";
import * as Fs from 'fs';
import * as Os from 'os';
import * as Path from 'path';
import { configurationPathOf } from "herp-types/service";
import { loadInstallationData, readManifest } from "./serviceManifest.js";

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
