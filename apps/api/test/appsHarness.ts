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
import FakeContainerRuntime from './FakeContainerRuntime.js';
import MigrationService from '../src/system/migrations/MigrationService.js';
import MigrationTracker from '../src/system/migrations/MigrationTracker.js';
import UserService from '../src/system/user/UserService.js';
import EventLogService from '../src/system/eventLogs/EventLogService.js';
import type EventLog from '../src/system/eventLogs/EventLog.js';
import AppInstallDocumentService from '../src/system/apps/live/AppInstallDocument.js';
import TestSetup from './TestSetup.js';
import { BrokenOnPurpose } from './delivery/deliveryHarness.js';
import { DEPOT, DEPOT_APP_HID, dependentPackage, type DependentVariant, type DependentVersion } from './delivery/dependentPackage.js';
import { featurePackage, SAFETY, type FixtureVersion, type IFeaturePackageOptions } from './delivery/featurePackage.js';
import type { ServiceConfiguration } from '../src/system/apps/configuration/appConfigurationGroups.js';
import { installationChecksum } from '../src/system/apps/package/consent.js';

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
 *
 * For the features of an app: `packageFeatureImage` fills the image with a version of the feature
 * package (test/delivery/featurePackage.ts), `trackerOnlyStub` stubs the migration tracker (it
 * finds a marked migration by its key, as the real one does) and keeps the executor real, so a
 * flow classifies and applies on the tree of the delivery harness, and `breakInstallRunAfter` breaks an install or update run right after one operation. The
 * candidate of an update of such an image reports the bundle of its manifest (`registerOnCandidate`
 * with `{ bundle }`).
 *
 * For two apps that build on each other: `packageSafetyImage` fills the image of the safety app (X)
 * with a version of the feature package under the label "Safety net", and `packageDependentImage`
 * fills an image of its own with the dependent package of the depot app (A,
 * test/delivery/dependentPackage.ts). `installedPair` installs X with its consent and a choice and
 * only adds A through the same service. `registerOnCandidate` plays the candidate of any app by its
 * hid and name. `holdRunLock` holds the run lock of an app until it is released, as a run of it in
 * flight does. `recordOf` reads the record fields a run of another app must not touch,
 * `wholeRecordOf` copies every value of a record, and `recordInstalled` marks an added app
 * installed with the consent of the package in its image, without a review: an app installed
 * before the rules a spec pins.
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

/**
 * The environment-local migration tracker alone, without a Mongo behind it. Unlike
 * {@link trackerStub} the executor stays real: with the delivery harness (useDeliveryTree) it
 * classifies and applies on the temp tree. Call it after the harness swapped MigrationService, so
 * inside a test.
 */
export function trackerOnlyStub(): { versions: Map<string, string>; applied: Set<string>; restore: () => void } {
    const versions = new Map<string, string>();
    // The keys (_mid) of the marked migrations: the tracker marks a migration and finds it by its key.
    const applied = new Set<string>();
    const tracker = new MigrationTracker();
    jest.spyOn(tracker, 'getAppVersion').mockImplementation(async (name) => versions.get(name));
    jest.spyOn(tracker, 'setAppVersion').mockImplementation(async (name, version) => { versions.set(name, version); });
    jest.spyOn(tracker, 'isApplied').mockImplementation(async (mid) => applied.has(mid));
    jest.spyOn(tracker, 'markApplied').mockImplementation(async (migration) => { applied.add(migration._mid); });
    const trackerSpy = jest.spyOn(MigrationService.getInstance(), 'tracker', 'get').mockReturnValue(tracker);

    return { versions, applied, restore: () => trackerSpy.mockRestore() };
}

/**
 * Breaks the next install or update run right after one operation: the first done event of `action`
 * whose target starts with `targetPrefix` that the run reports (AppInstallDocumentService.operation,
 * the progress callback of performInstall and performUpdate). The run records the event, then the
 * break throws, so the group stops there with everything before it written.
 */
export function breakInstallRunAfter(action: string, targetPrefix: string): { restore: () => void } {
    const service = AppInstallDocumentService.getInstance();
    const original = service.operation.bind(service);
    const spy = jest.spyOn(service, 'operation').mockImplementation((appHid, event) => {
        original(appHid, event);
        if (event.status === 'done' && event.action === action && event.target.startsWith(targetPrefix)) {
            throw new BrokenOnPurpose(`${event.action} ${event.target}`);
        }
    });
    return { restore: () => spy.mockRestore() };
}

/** How {@link packageFeatureImage} fills the image. */
export interface IFeatureImageOptions {
    /**
     * `false` leaves out the migrations that name a feature, so the package ships the migrations
     * of the core only. By default every migration is in the image: the image reader takes the key
     * `feature` on a migration (AppInstallSchema).
     */
    featureMigrations?: boolean;
    /** Manifest fields over the default ones. */
    manifest?: Record<string, unknown>;
    /** The image reference; {@link IMAGE} by default. */
    image?: string;
    /** The options of the package version (featurePackage). */
    package?: IFeaturePackageOptions;
    /** Documents that replace the `config` folder of the package, one file each. */
    configurations?: ReadonlyArray<ServiceConfiguration>;
}

/** Documents as the `config` folder of an image: one file each, in their order. */
function configFilesOf(configurations: ReadonlyArray<ServiceConfiguration>): Array<IAppFile> {
    return configurations.map((document, index) => ({ name: `${String(index).padStart(4, '0')}.${String(document.type)}.yml`, content: yaml.dump(document) }));
}

/**
 * Fill an image with a version of the feature package: the manifest of the shipping app with the
 * bundle `safety` and the version of the package, and its `config` and `migrations` folders.
 */
export function packageFeatureImage(runtime: FakeContainerRuntime, version: FixtureVersion, options: IFeatureImageOptions = {}): void {
    const shipped = featurePackage(version, options.package);
    const migrations = shipped.folders.migrations.filter((file, index) => options.featureMigrations !== false || shipped.migrations[index].feature === undefined);
    packageImage(
        runtime,
        { bundle: SAFETY, version: shipped.version, ...options.manifest },
        { config: options.configurations === undefined ? shipped.folders.config : configFilesOf(options.configurations), migrations },
        options.image ?? IMAGE,
    );
}

/** The label of the safety app (X) when it runs next to the depot app: the lines of a refusal name it. */
export const SAFETY_APP_LABEL = 'Safety net';

/** Fill the image of the safety app (X): a version of the feature package, under the label "Safety net". */
export function packageSafetyImage(runtime: FakeContainerRuntime, version: FixtureVersion, options: IFeatureImageOptions = {}): void {
    packageFeatureImage(runtime, version, { ...options, manifest: { label: SAFETY_APP_LABEL, ...options.manifest } });
}

/** The image and the name of the depot app (A), which builds on the safety app. */
export const DEPOT_IMAGE = 'ghcr.io/acme/depot:1.0.0';
export const DEPOT_NAME = 'depot-svc';

/** How {@link packageDependentImage} fills the image. */
export interface IDependentImageOptions {
    /** A variant of the package (dependentPackage). */
    variant?: DependentVariant;
    /** Manifest fields over the default ones. */
    manifest?: Record<string, unknown>;
    /** The image reference; {@link DEPOT_IMAGE} by default. */
    image?: string;
    /** Documents that replace the `config` folder of the package, one file each. */
    configurations?: ReadonlyArray<ServiceConfiguration>;
}

/**
 * Fill an image with a version of the dependent package: the manifest of the depot app (its own
 * hid, name, label "Depot" and the bundle depot) and its `config` and `migrations` folders.
 */
export function packageDependentImage(runtime: FakeContainerRuntime, version: DependentVersion = 'a1', options: IDependentImageOptions = {}): void {
    const shipped = dependentPackage(version, options.variant);
    packageImage(
        runtime,
        { name: DEPOT_NAME, label: 'Depot', hid: DEPOT_APP_HID, bundle: DEPOT, version: shipped.version, ...options.manifest },
        { config: options.configurations === undefined ? shipped.folders.config : configFilesOf(options.configurations), migrations: shipped.folders.migrations },
        options.image ?? DEPOT_IMAGE,
    );
}

/** How {@link installedPair} sets up the two apps. */
export interface IInstalledPairOptions {
    /** The version of the feature package the safety app is installed at; v1 by default. */
    safetyVersion?: FixtureVersion;
    /** The options of that package version. */
    safetyPackage?: IFeaturePackageOptions;
    /** The choice the safety app is installed with. Without one, its default: tracking. */
    safetyFeatures?: Array<string>;
    /** The version of the dependent package the image of the depot app holds; a1 by default. */
    depotVersion?: DependentVersion;
    /** A variant of that package. */
    depotVariant?: DependentVariant;
}

/** The two apps of {@link installedPair}, added to one service. */
export interface IInstalledPair {
    app: AppService;
    /** The safety app (X), installed. */
    xId: string;
    /** The depot app (A), added only. */
    aId: string;
}

/**
 * The safety app (X) installed the way an operator does (review with the choice, then install), and
 * the depot app (A) added through the same service but not installed. Seed the masterdata the
 * feature package docks into before.
 */
export async function installedPair(runtime: FakeContainerRuntime, options: IInstalledPairOptions = {}): Promise<IInstalledPair> {
    packageSafetyImage(runtime, options.safetyVersion ?? 'v1', { package: options.safetyPackage });
    const { app, id: xId } = await addApp(runtime, { package: false });
    await app.getInstallInfo(xId, options.safetyFeatures);
    await app.installApp(xId, options.safetyFeatures === undefined ? undefined : { features: options.safetyFeatures });

    packageDependentImage(runtime, options.depotVersion ?? 'a1', { variant: options.depotVariant });
    const { id: aId } = await addApp(runtime, { package: false, image: DEPOT_IMAGE, name: DEPOT_NAME, service: app });
    return { app, xId, aId };
}

/**
 * Hold the run lock of an app, as an install or update of it in flight does, until `release`. A run
 * of the app is refused meanwhile, and a review is not.
 */
export function holdRunLock(app: AppService, id: string): { release: () => Promise<void> } {
    let open: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { open = resolve; });
    const run = app.exclusively(id, () => held);
    return {
        release: async () => {
            open();
            await run;
        },
    };
}

/** Every value of the record, as a copy: what a run of another app leaves exactly as it was. */
export function wholeRecordOf(app: AppService, id: string): IApp {
    return structuredClone(app.requireAppById(id).values);
}

/** The record fields a run of another app must not touch: identity, versions, install state and consents. */
export function recordOf(app: AppService, id: string): Record<string, unknown> {
    const values = app.requireAppById(id).values;
    return {
        label: values.label,
        bundle: values.bundle,
        installed: values.installed === true,
        version: values.version,
        installedVersion: values.installedVersion,
        installationChecksum: values.installationChecksum,
        updateChecksum: values.updateChecksum,
    };
}

/**
 * Mark an added app installed at the version of its image, with the consent of the package in it,
 * without a review: an app installed before the rules a spec pins. Its documents are not delivered:
 * the spec delivers by hand what such an install left in the tree.
 */
export async function recordInstalled(app: AppService, id: string): Promise<void> {
    const record = app.requireAppById(id);
    const { data } = await app.readInstallation(record);
    const version = String(record.values.version ?? '');
    // Through the service: a record holds its consent and install state from when it was built.
    await app.writeApp(record, { installationChecksum: installationChecksum(data, version), installed: true, installedVersion: version });
}

/** The handed-over credentials file, as an install on THIS host leaves it. */
export function writeCredentialsFile(dataPath: string, alias = 'shipping-svc'): void {
    const directory = Path.join(dataPath, alias, 'configuration');
    Fs.mkdirSync(directory, { recursive: true });
    Fs.writeFileSync(Path.join(directory, 'config.json'), JSON.stringify({ app: { connection: { apiKey: 'k' } } }));
}

/** Which app a candidate container plays: its hid and its name. The shipping app by default. */
export interface ICandidateIdentity {
    hid?: string;
    name?: string;
}

/**
 * Make the update's candidate container report the version it is supposed to bring.
 *
 * The gate the swap waits on is a registration, not a probe — so a test that wants the update to
 * succeed has to play the app coming up. Wrapping `run` is what keeps that honest: the report only
 * happens once the candidate actually started. `registered` overrides fields of the report: an
 * image whose manifest names another bundle (packageFeatureImage) reports that bundle. `identity`
 * names the app that comes up, {@link APP_HID} and `shipping-svc` by default: the depot app of a
 * pair comes up with its own.
 */
export function registerOnCandidate(runtime: FakeContainerRuntime, app: AppService, version: string, registered: Partial<IApp> = {}, identity: ICandidateIdentity = {}): void {
    const hid = identity.hid ?? APP_HID;
    const name = identity.name ?? 'shipping-svc';
    const originalRun = runtime.run.bind(runtime);
    runtime.run = async (spec) => {
        const info = await originalRun(spec);
        if (spec.name.endsWith('-next')) {
            // Signed with the app's own key, as an installed app's SDK does.
            setTimeout(() => { void app.registerApp({ ...registration('ignored'), _hid: hid, name, version, ...registered }, `${name}@herp.app`); }, 50);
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
