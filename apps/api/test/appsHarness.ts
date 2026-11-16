import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Os from 'os';
import * as Path from 'path';
import nconf from 'nconf';
import * as yaml from 'js-yaml';
import type { IAppFile } from 'herp-types/app';
import type { IApp } from '../src/system/apps/model/App.js';
import AppService from '../src/system/apps/AppService.js';
import ContainerRuntimeService from '../src/system/apps/runtime/ContainerRuntimeService.js';
import FakeContainerRuntime from '../src/system/apps/runtime/FakeContainerRuntime.js';
import MigrationService from '../src/system/migrations/MigrationService.js';
import UserService from '../src/system/user/UserService.js';
import EventLogService from '../src/system/eventLogs/EventLogService.js';
import type EventLog from '../src/system/eventLogs/EventLog.js';
import TestSetup from './TestSetup.js';

/**
 * @file What every apps spec needs before it can say anything: a fresh service, a fake docker, and
 * an image that holds a package.
 *
 * The flows live in their own files now, and so do their tests — but they all work on the same one
 * app, added the same way. Rather than each spec building it again (and drifting in what "an
 * installed app" means), the shared arrangement lives here and the specs stay about behaviour.
 *
 * Everything that registers jest hooks does so where it is called, so a spec calls it inside its
 * own `describe` and gets the setup for exactly that block. `watchAppStates` records the
 * `app:state` events a lifecycle step sends, so a spec can check that the browser hears of it.
 */

export const IMAGE = 'ghcr.io/acme/shipping:1.0.0';
export const WORKDIR = '/repo/apps/apps/shipping';
export const APP_HID = 'App.5e464570b8bb5fe826742222';

/** A fresh service per test — the singleton would otherwise carry one test's apps into the next. */
export function isolateAppService(): void {
    // @ts-ignore — replacing the singleton accessor is the point.
    AppService.getInstance = jest.fn().mockImplementation(() => new AppService());
}

/**
 * The database, the system configuration and the app records a spec starts from.
 *
 * Returns the TestSetup so a spec can still add its own spies; the lifecycle hooks are registered
 * here, in the order jest expects them.
 */
export function setupApps(configurations: Array<IApp> = []): TestSetup {
    const test = new TestSetup();

    beforeAll(async () => {
        for (const configuration of configurations) {
            test.addConfiguration(configuration);
        }
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    return test;
}

/** A fake docker for the enclosing describe. Call the returned accessor inside a test. */
export function useFakeRuntime(): () => FakeContainerRuntime {
    let runtime: FakeContainerRuntime;

    beforeEach(() => {
        runtime = new FakeContainerRuntime();
        ContainerRuntimeService.getInstance().setRuntime(runtime);
    });

    afterEach(() => {
        ContainerRuntimeService.getInstance().setRuntime(undefined);
        ContainerRuntimeService.getInstance().setHostReachable(undefined);
    });

    return () => runtime;
}

/**
 * The host folder a managed app's credentials are written to, plus the container runtime config
 * that points at it. Returns an accessor, because the path is new for every test.
 */
export function useAppDataPath(extra: Record<string, unknown> = {}): () => string {
    let dataPath: string;

    beforeEach(() => {
        dataPath = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'herp-apps-'));
        nconf.set('containerRuntime', { provider: 'docker', appDataPath: dataPath, ...extra });
    });

    afterEach(() => {
        nconf.set('containerRuntime', undefined);
        Fs.rmSync(dataPath, { recursive: true, force: true });
    });

    return () => dataPath;
}

/** Fill an image with what an app package holds: a manifest, and whatever folders it names. */
export function packageImage(
    runtime: FakeContainerRuntime,
    manifest: Record<string, unknown> = {},
    folders: Record<string, Array<IAppFile>> = {},
    image = IMAGE,
): void {
    runtime.workingDirectories.set(image, WORKDIR);

    const contents = new Map<string, Array<IAppFile>>();
    contents.set(`${WORKDIR}/manifest.yml`, [{
        name: 'manifest.yml',
        content: yaml.dump({
            name: 'shipping-svc',
            label: 'Shipping',
            hid: APP_HID,
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            version: '1.0.0',
            ...manifest,
        }),
    }]);
    for (const [folder, files] of Object.entries(folders)) {
        contents.set(`${WORKDIR}/${folder}`, files);
    }
    runtime.imageFiles.set(image, contents);
}

/** What an app says about itself when it registers — the unauthenticated endpoint's payload. */
export function registration(host: string): IApp {
    return {
        _hid: APP_HID,
        label: 'Shipping',
        name: 'shipping-svc',
        type: 'app',
        bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
        host,
        port: 6100,
        version: 'v1',
        endpoints: [],
    } as IApp;
}

/** How {@link addApp} adds its app — every option defaults to the one shipping app all specs share. */
export interface IAddAppOptions {
    /** `false` adds without filling the image first, for specs that package it themselves. */
    package?: boolean;
    /** The image reference; {@link IMAGE} by default. */
    image?: string;
    /** The app's name, in the package manifest and in the add request; `shipping-svc` by default. */
    name?: string;
    /** Manifest fields over the default package's — a second app needs its own `hid` and `label`. */
    manifest?: Record<string, unknown>;
    /** The service to add to. A second app must go through the first one's: `isolateAppService`
     *  hands out a new service on every `getInstance()`. */
    service?: AppService;
}

/** Add the app the way an operator does — pull, read, record — and wait for the background job. */
export async function addApp(runtime: FakeContainerRuntime, options: IAddAppOptions = {}): Promise<{ app: AppService; id: string }> {
    const image = options.image ?? IMAGE;
    const name = options.name ?? 'shipping-svc';
    if (options.package !== false) {
        packageImage(runtime, { name, ...options.manifest }, {}, image);
    }
    const app = options.service ?? AppService.getInstance();
    const { provisioningId } = app.addManagedApp({ image, name });
    await app.awaitProvisioning(provisioningId);

    const added = app.getApps().data.find((entry) => entry.name === name)!;
    return { app, id: added._hid.toString() };
}

/** An added managed app sitting at 1.0.0 as if it had been installed — without running one. */
export async function installedApp(runtime: FakeContainerRuntime, options: IAddAppOptions = {}): Promise<{ app: AppService; id: string }> {
    const { app, id } = await addApp(runtime, options);
    const added = app.getAppById(id)!;
    added.values.installed = true;
    added.values.installedVersion = '1.0.0';
    return { app, id };
}

/**
 * The environment-local migration tracker, without a Mongo behind it — plus an executor that
 * claims every action, since the test setup registers no adapters.
 */
export function trackerStub(): { versions: Map<string, string>; restore: () => void } {
    const versions = new Map<string, string>();
    const trackerSpy = jest.spyOn(MigrationService.getInstance(), 'tracker', 'get').mockReturnValue({
        getAppVersion: async (name: string) => versions.get(name),
        setAppVersion: async (name: string, version: string) => { versions.set(name, version); },
        isApplied: async () => false,
        markApplied: async () => undefined,
    } as unknown as MigrationService['tracker']);
    const executorSpy = jest.spyOn(MigrationService.getInstance(), 'executor', 'get').mockReturnValue({
        supportsAction: () => true,
        classifyOperations: async (operations: Array<unknown>) => operations.map(() => 'unchanged'),
    } as unknown as MigrationService['executor']);

    return { versions, restore: () => { trackerSpy.mockRestore(); executorSpy.mockRestore(); } };
}

/** The handed-over credentials file, as an install on THIS host leaves it. */
export function writeCredentialsFile(dataPath: string, alias = 'shipping-svc'): void {
    const directory = Path.join(dataPath, alias, 'configuration');
    Fs.mkdirSync(directory, { recursive: true });
    Fs.writeFileSync(Path.join(directory, 'config.json'), JSON.stringify({ app: { connection: { apiKey: 'k' } } }));
}

/**
 * Make the update's candidate container report the version it is supposed to bring.
 *
 * The gate the swap waits on is a registration, not a probe — so a test that wants the update to
 * succeed has to play the app coming up. Wrapping `run` is what keeps that honest: the report only
 * happens once the candidate actually started.
 */
export function registerOnCandidate(runtime: FakeContainerRuntime, app: AppService, version: string): void {
    const originalRun = runtime.run.bind(runtime);
    runtime.run = async (spec) => {
        const info = await originalRun(spec);
        if (spec.name.endsWith('-next')) {
            // Signed with the app's own key, as an installed app's SDK does.
            setTimeout(() => { void app.registerApp({ ...registration('ignored'), version }, 'shipping-svc@herp.app'); }, 50);
        }
        return info;
    };
}

/** A record as a deployed yml leaves it: claims installed, carries the consent that travelled. */
export async function deployedRecord(runtime: FakeContainerRuntime): Promise<{ app: AppService; id: string }> {
    const { app, id } = await addApp(runtime);

    // The consent as the test environment armed it — then the yml travelled. Re-fetched after
    // arming: the arming persists through setConfiguration, which replaces the list entry.
    await app.getInstallInfo(id);
    const record = app.getAppById(id)!;
    record.values.installed = true;
    record.values.installedVersion = '1.0.0';
    return { app, id };
}

/**
 * The user-facing side effects of an install, stubbed.
 *
 * An install creates the app's user and role and counts existing ones — all of which need a
 * database the flow tests deliberately do not stand up. Any spec that runs a real install calls
 * this; anything it asserts about users, it asserts on these spies.
 */
export function stubInstallUsers(test: TestSetup): void {
    beforeEach(() => {
        test.spy(UserService.getInstance(), 'createRole').mockImplementation(() => null);
        test.spy(UserService.getInstance(), 'createUser').mockImplementation(() => null);
        // The user step counts existing users under the app address before creating one; a fresh
        // install finds none.
        test.spy(UserService.getInstance(), 'countUsersWithEmail').mockImplementation(async () => 0);
        test.spy(UserService.getInstance(), 'hasUserWithEmail').mockImplementation(async () => true);
        test.spy(UserService.getInstance(), 'setAppRolePermissions').mockImplementation(async () => false);
    });
}

/**
 * Records the hids of the `app:state` events sent while a test runs, in order. The listener is
 * added before each test and removed after it, so one test never sees the events of another.
 */
export function watchAppStates(): () => Array<string> {
    const seen: Array<string> = [];
    const listener = (event: EventLog) => { seen.push(String(event.payload?.content ?? '')); };
    beforeEach(() => {
        seen.length = 0;
        EventLogService.getInstance().on(['app'], ['state'], listener);
    });
    afterEach(() => {
        EventLogService.getInstance().off(listener);
    });
    return () => [...seen];
}
