import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Os from 'os';
import * as Path from 'path';
import nconf from 'nconf';
import type { ISystemLogMessage } from 'herp-types';
import TestSetup from '../../../test/TestSetup.js';
import CoreIdentityService from './CoreIdentityService.js';
import MigrationService from '../migrations/MigrationService.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import ContainerRuntimeService from '../apps/runtime/ContainerRuntimeService.js';
import FakeContainerRuntime from '../../../test/FakeContainerRuntime.js';

/**
 * @file Specs for CoreIdentityService: which version and which image the running core says it is.
 */

// Each test works on a fresh, un-inited instance — identity is boot-state, and the tests are the boots.
// @ts-ignore
CoreIdentityService.getInstance = jest.fn().mockImplementation(() => {
    return new CoreIdentityService();
});

const CORE_MANIFEST = (version: string): string => [
    'name: herp',
    'label: herp',
    'hid: App.6b0000000000000000000001',
    'bundle: Bundle.60225c7f7b6d3248e45a5f00',
    `version: ${version}`,
].join('\n');

describe('CoreIdentityService', () => {
    const test = new TestSetup();
    const tempDirs: Array<string> = [];
    let logSpy: ReturnType<typeof jest.spyOn>;

    const tempRoot = (files: Record<string, string>): string => {
        const dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'core-identity-'));
        for (const [name, content] of Object.entries(files)) {
            Fs.writeFileSync(Path.join(dir, name), content);
        }
        tempDirs.push(dir);
        return dir;
    };

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        MigrationService.getInstance().tracker.init();
    });

    beforeEach(async () => {
        await test.beforeEach();
        logSpy = jest.spyOn(SystemLogMessageService.getInstance(), 'log').mockImplementation((options): ISystemLogMessage => ({
            id: 'test-log',
            message: options.message,
            category: options.category ?? 'administration',
            variant: options.variant,
            readableOnUi: true,
            source: options.source,
            timestamp: new Date().toISOString(),
        }));
    });

    afterEach(async () => {
        logSpy.mockRestore();
        ContainerRuntimeService.getInstance().setRuntime(undefined);
        nconf.set('containerRuntime', undefined);
        await test.afterEach();
    });

    afterAll(async () => {
        for (const dir of tempDirs) {
            Fs.rmSync(dir, { recursive: true, force: true });
        }
        await test.afterAll();
    });

    it('reads its version from the own manifest and stamps _herp_meta', async () => {
        const root = tempRoot({ 'manifest.yml': CORE_MANIFEST('1.2.0') });
        const identity = CoreIdentityService.getInstance();

        await identity.init({ appRoots: [root] });
        // init is read-only — the stamp is a separate step, made only after the shipped
        // migrations had their chance to select against the previous value.
        expect(await MigrationService.getInstance().tracker.getVersionManifest()).toBeNull();
        await identity.stampVersion();

        expect(identity.version).toBe('1.2.0');
        expect(identity.previousVersion).toBeUndefined();
        const manifest = await MigrationService.getInstance().tracker.getVersionManifest();
        expect(manifest?.herp).toBe('1.2.0');
    });

    it('falls back to package.json in dev and prefers the manifest when both exist', async () => {
        const packageOnly = tempRoot({ 'package.json': JSON.stringify({ version: '0.9.0' }) });
        const both = tempRoot({
            'manifest.yml': CORE_MANIFEST('2.0.0'),
            'package.json': JSON.stringify({ version: '0.9.0' }),
        });

        const fallback = CoreIdentityService.getInstance();
        await fallback.init({ appRoots: [packageOnly] });
        expect(fallback.version).toBe('0.9.0');

        const manifestWins = CoreIdentityService.getInstance();
        await manifestWins.init({ appRoots: [both] });
        expect(manifestWins.version).toBe('2.0.0');
    });

    it('reports no version (and stamps nothing) when the manifest is broken', async () => {
        const root = tempRoot({ 'manifest.yml': 'name: herp\nversion: not-semver' });
        const identity = CoreIdentityService.getInstance();

        await identity.init({ appRoots: [root] });
        await identity.stampVersion();

        expect(identity.version).toBeUndefined();
        expect(identity.getVersionInfo()).toEqual({ version: undefined, managed: false });
        expect(await MigrationService.getInstance().tracker.getVersionManifest()).toBeNull();
    });

    it('detects a completed update: previous stamp differs, a log message is written', async () => {
        await MigrationService.getInstance().tracker.setVersionManifest({
            herp: '1.0.0',
            bundles: { shipping: '1.1.0' },
            apps: {},
        });
        const root = tempRoot({ 'manifest.yml': CORE_MANIFEST('1.1.0') });
        const identity = CoreIdentityService.getInstance();

        await identity.init({ appRoots: [root] });
        await identity.stampVersion();

        expect(identity.previousVersion).toBe('1.0.0');
        expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({
            message: expect.stringContaining('1.0.0 → 1.1.0'),
            variant: 'success',
        }));
        const manifest = await MigrationService.getInstance().tracker.getVersionManifest();
        expect(manifest?.herp).toBe('1.1.0');
        // The stamp must not throw away the rest of the manifest.
        expect(manifest?.bundles).toEqual({ shipping: '1.1.0' });
    });

    it('says so when the version moved backwards instead of calling it an update', async () => {
        await MigrationService.getInstance().tracker.setVersionManifest({ herp: '2.0.0', bundles: {}, apps: {} });
        const root = tempRoot({ 'manifest.yml': CORE_MANIFEST('1.5.0') });
        const identity = CoreIdentityService.getInstance();

        await identity.init({ appRoots: [root] });
        await identity.stampVersion();

        expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({ variant: 'warning' }));
        expect((await MigrationService.getInstance().tracker.getVersionManifest())?.herp).toBe('1.5.0');
    });

    it('finds its own container via the configured name and follows its image', async () => {
        const runtime = new FakeContainerRuntime();
        await runtime.run({ image: 'herpapp/herp-app:latest', name: 'herp-app' });
        ContainerRuntimeService.getInstance().setRuntime(runtime);
        nconf.set('containerRuntime', { provider: 'docker', core: { containerName: 'herp-app' } });

        const root = tempRoot({ 'manifest.yml': CORE_MANIFEST('1.2.0') });
        const identity = CoreIdentityService.getInstance();
        await identity.init({ appRoots: [root] });

        expect(identity.getVersionInfo()).toEqual({
            version: '1.2.0',
            managed: true,
            image: 'herpapp/herp-app:latest',
        });
    });

    it('is not managed on a host-run core, and a configured image overrides the container reference', async () => {
        const hostRun = CoreIdentityService.getInstance();
        const root = tempRoot({ 'manifest.yml': CORE_MANIFEST('1.2.0') });
        // No runtime injected, provider defaults to none → runtime unavailable.
        await hostRun.init({ appRoots: [root] });
        expect(hostRun.getVersionInfo().managed).toBe(false);

        const runtime = new FakeContainerRuntime();
        await runtime.run({ image: 'herpapp/herp-app:latest', name: 'herp-app' });
        ContainerRuntimeService.getInstance().setRuntime(runtime);
        nconf.set('containerRuntime', {
            provider: 'docker',
            core: { containerName: 'herp-app', image: 'registry.example.com/herp/core:stable' },
        });

        const overridden = CoreIdentityService.getInstance();
        await overridden.init({ appRoots: [root] });
        expect(overridden.followedImage()).toBe('registry.example.com/herp/core:stable');
    });
});
