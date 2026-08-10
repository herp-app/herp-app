import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Os from 'os';
import * as Path from 'path';
import TestSetup from '../../../test/TestSetup.js';
import CoreIdentityService from './CoreIdentityService.js';
import MigrationService from '../migrations/MigrationService.js';
import { applyCoreMigrations } from './coreMigrations.js';

const MIGRATION = (version: string, label: string): string => [
    'bundle: system',
    `version: ${version}`,
    `label: ${label}`,
    'operations:',
    '  - action: ensureEntity',
    '    params:',
    '      name: example',
].join('\n');

describe('applyCoreMigrations', () => {
    const test = new TestSetup();
    const tempDirs: Array<string> = [];
    let identity: CoreIdentityService;

    const shippedRoot = (migrations: Record<string, string>): string => {
        const root = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'core-migrations-'));
        Fs.mkdirSync(Path.join(root, 'migrations'));
        for (const [name, content] of Object.entries(migrations)) {
            Fs.writeFileSync(Path.join(root, 'migrations', name), content);
        }
        tempDirs.push(root);
        return root;
    };

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        MigrationService.getInstance().tracker.init();
    });

    beforeEach(async () => {
        await test.beforeEach();
        identity = new CoreIdentityService();
        jest.spyOn(CoreIdentityService, 'getInstance').mockReturnValue(identity);
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        for (const dir of tempDirs) {
            Fs.rmSync(dir, { recursive: true, force: true });
        }
        await test.afterAll();
    });

    const identifyAs = (version?: string) => {
        jest.spyOn(identity, 'version', 'get').mockReturnValue(version);
    };

    it('applies exactly the range (previous stamp, own version], tracked so a rerun skips it', async () => {
        await MigrationService.getInstance().tracker.setVersionManifest({ herp: '1.0.0', bundles: {}, services: {} });
        identifyAs('1.2.0');
        const root = shippedRoot({
            '0001__one.migration.yml': MIGRATION('1.1.0', 'one'),
            '0002__two.migration.yml': MIGRATION('1.2.0', 'two'),
            '0003__future.migration.yml': MIGRATION('1.3.0', 'future'),
        });

        expect(await applyCoreMigrations({ appRoots: [root] })).toBe(2);

        const applied = await MigrationService.getInstance().tracker.getAppliedMigrations();
        const mids = applied.map((entry) => entry._mid);
        expect(mids).toHaveLength(2);
        expect(mids.every((mid) => mid.startsWith('ServiceMigration.herp.'))).toBe(true);

        // The tracking is the resume: a second boot (or a retried update) applies nothing again.
        expect(await applyCoreMigrations({ appRoots: [root] })).toBe(0);
    });

    it('a fresh install runs no history — the shipped state already is the target', async () => {
        identifyAs('1.2.0');
        const root = shippedRoot({ '0001__one.migration.yml': MIGRATION('1.1.0', 'one') });

        expect(await applyCoreMigrations({ appRoots: [root] })).toBe(0);
    });

    it('does nothing without a version or without a migrations folder', async () => {
        identifyAs(undefined);
        expect(await applyCoreMigrations({ appRoots: ['/does/not/exist'] })).toBe(0);

        identifyAs('1.2.0');
        expect(await applyCoreMigrations({ appRoots: ['/does/not/exist'] })).toBe(0);
    });
});
