import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import type { IConfigChange, IMigrationOperationEvent } from 'herp-types';
import FileAdapter from '../../src/adapters/FileAdapter.js';
import { appConfigurationChanges } from '../../src/system/apps/configuration/appConfigurationChanges.js';
import type { ServiceConfiguration } from '../../src/system/apps/configuration/appConfigurationGroups.js';
import { applyAppConfigurations } from '../../src/system/apps/configuration/applyAppConfigurations.js';
import { validateAppMigrations } from '../../src/system/apps/configuration/applyAppMigrations.js';
import type {
    IDeliveryContext, IDeliveryPlan, IOtherAppPackage, IOtherAppRecord, IRefusedPackage, IUnitScope,
} from '../../src/system/apps/configuration/deliveryContext.js';
import { planDelivery, readDeliveryInstance, type IDeliveredPackage } from '../../src/system/apps/configuration/deliveryPlan.js';
import { validateAppConfigurations } from '../../src/system/apps/configuration/validateAppConfigurations.js';
import type { IAppInstallation } from '../../src/system/apps/package/consent.js';
import type { DeliveryRun, IDeliveryInstance, IDeliverySelection } from '../../src/system/features/deliverySelection.js';
import ConfigTypeRegistry from '../../src/system/configTypes/ConfigTypeRegistry.js';
import ConfigurationDAO from '../../src/system/configurations/ConfigurationDAO.js';
import ConfigurationReloadService from '../../src/system/configurations/ConfigurationReloadService.js';
import ConfigurationService from '../../src/system/configurations/ConfigurationService.js';
import CounterService from '../../src/system/counters/CounterService.js';
import type { IValues } from '../../src/system/fields/BaseCollection.js';
import ConfigMigrationAdapter from '../../src/system/migrations/ConfigMigrationAdapter.js';
import type { MigrationProgress } from '../../src/system/migrations/MigrationExecutor.js';
import MigrationService from '../../src/system/migrations/MigrationService.js';
import Resolver from '../../src/system/resolver/Resolver.js';
import TestSetup from '../TestSetup.js';
import { readDocuments, readTree, tempBase, writeTree, type TreeFiles } from '../configTree/treeFiles.js';

/**
 * @file The delivery harness: an app delivery from the package to the running registries, on a
 * configuration tree in the OS temp folder. A spec calls `useDeliveryTree(prefix)` inside its
 * `describe` and gets, per test:
 * - a fresh temp tree, and a MigrationService whose config adapter writes into it and whose
 *   configurations path is it (MigrationService.featureYmlsInTree reads it);
 * - `ConfigurationService.getConfigurationsByType` read from the tree, over the TestSetup ones;
 * - `ConfigurationDAO.getAll` as a snapshot that only `loadConfigurations` refreshes. A reload
 *   refreshes it, an apply does not. So after a failed apply the snapshot is stale until the next
 *   reload, as it is in production;
 * - `ConfigurationDAO.set` written back into its yml in place, as the DAO does it;
 * - `deliver` (apply, then reload every registry), `apply` alone, `review` and `validate`, each of
 *   a selection with the whole package when one is given, and the readers `instance`, `files`,
 *   `ymlKey` and `heldKey`.
 * `recordOperations` and `breakAfter` are progress callbacks for the apply. `breakAfter` throws after
 * one operation is done. The executor reports `done` outside its try, so the group stops right
 * there, with everything before it written (MigrationExecutor._runOperations).
 *
 * A reload of the harness (`reload`, and the one after each test) refuses while a spy it relies on
 * is restored, for example by jest.restoreAllMocks: it would read the configuration folder of the
 * server and write generated hids back into its files. A spec restores only the spies it made.
 *
 * With the option `reloadOnApply` the configuration folder of the DAO is the temp tree, so an apply
 * reloads every registry and the snapshot after each group, as a running instance does
 * (MigrationService._reloadConfiguration). A second app then sees what the first one delivered.
 *
 * For a delivery across apps at function level it has a fake delivery context, `otherApps`: it
 * reads the instance once per context, as a plan reads it (readDeliveryInstance), lists the apps a
 * spec names, and answers their packages under a consent the spec states. `planInContext` and `validateMigrationsInScope` call planDelivery
 * and validateAppMigrations with the context and the unit scope of the run, the latter also with
 * where the strict lines go that do not refuse the run.
 */

/** The app that delivers: its name for the messages, the bundle of its manifest as its own. */
export interface IDeliveringApp {
    name: string;
    bundle: string;
}

/** What a test of the harness gets. Call it inside a test, never at the top of a describe. */
export interface IDeliveryTree {
    /** The TestSetup of the describe: the one handed in, or the harness's own. */
    readonly test: TestSetup;
    /** The root of the temp tree of this test. */
    root(): string;
    /** Writes files into the tree and refreshes the DAO snapshot, as a boot that finds them there. */
    seed(files: TreeFiles): Promise<void>;
    /** Every file of the tree by its path, sorted. */
    files(): Promise<Map<string, string>>;
    /** What ConfigurationDAO.getAll answers now: the snapshot of the last load. */
    instance(): Promise<Array<IValues>>;
    /**
     * Applies a package and answers the operations that ran, in their order. No reload.
     * `wholePackage` is the package `configurations` is a selection of: the roles come from it.
     */
    apply(configurations: Array<ServiceConfiguration>, app: IDeliveringApp, onOperation?: MigrationProgress, wholePackage?: ReadonlyArray<ServiceConfiguration>): Promise<Array<string>>;
    /** A delivery as an install runs it: the apply, then the reload of every registry. */
    deliver(configurations: Array<ServiceConfiguration>, app: IDeliveringApp, onOperation?: MigrationProgress, wholePackage?: ReadonlyArray<ServiceConfiguration>): Promise<Array<string>>;
    /** The reload of every registry, the DAO snapshot first. */
    reload(): Promise<void>;
    /** The operations the last apply or delivery ran, also when it threw. */
    lastRan(): Array<string>;
    /** What the review says the package would do. `wholePackage` as for `apply`. */
    review(configurations: Array<ServiceConfiguration>, ownBundle: string, wholePackage?: ReadonlyArray<ServiceConfiguration>): Promise<Array<IConfigChange>>;
    /**
     * Every problem the validation names, one line each. None when it passes. `wholePackage` is the
     * package `configurations` is a selection of (the run call sites pass it): the roles and the
     * structural checks come from it.
     */
    validate(configurations: Array<ServiceConfiguration>, ownBundle: string, wholePackage?: ReadonlyArray<ServiceConfiguration>): Promise<Array<string>>;
    /** The key `feature` of the document in a yml: its value with its place, or 'no key', or 'no file'. */
    ymlKey(file: string): Promise<string>;
    /** The key `feature` of a document as its registry holds it: its value, or 'no key', or 'not held'. */
    heldKey(type: string, document: { _hid: unknown; name?: unknown }): Promise<unknown>;
}

/** How `useDeliveryTree` is set up. */
export interface IDeliveryTreeOptions {
    /**
     * A TestSetup whose hooks the caller registers already (appsHarness.setupApps). Without one the
     * harness makes its own and registers its hooks.
     */
    test?: TestSetup;
    /**
     * An apply reloads every registry and the snapshot after each group, as a running instance
     * does: the configuration folder of the DAO is the temp tree. Off by default, so the snapshot
     * stays stale after an apply until a reload.
     */
    reloadOnApply?: boolean;
}

/** The error `breakAfter` throws: a break on purpose, named by the operation it follows. */
export class BrokenOnPurpose extends Error {
    constructor(operation: string) {
        super(`broken on purpose after ${operation}`);
        this.name = 'BrokenOnPurpose';
    }
}

/** An operation as one line: its action and its target. */
function lineOf(event: IMigrationOperationEvent): string {
    return `${event.action} ${event.target}`;
}

/**
 * A recorder of the operations an apply runs, as `<action> <target>` in their order. Every event
 * counts, a failed one too. `also` runs after each record, so a break still finds it recorded.
 */
export function recordOperations(also?: MigrationProgress): { ran: Array<string>; onOperation: MigrationProgress } {
    const ran: Array<string> = [];
    return {
        ran,
        onOperation: (event: IMigrationOperationEvent) => {
            ran.push(lineOf(event));
            also?.(event);
        },
    };
}

/**
 * A progress callback that throws right after an operation is done: the first done event of
 * `action` whose target starts with `targetPrefix`. What ran before it stays written, and the rest
 * of its group never runs.
 */
export function breakAfter(action: string, targetPrefix: string): MigrationProgress {
    return (event: IMigrationOperationEvent) => {
        if (event.status === 'done' && event.action === action && event.target.startsWith(targetPrefix)) {
            throw new BrokenOnPurpose(lineOf(event));
        }
    };
}

/**
 * The spies a reload of the harness relies on that are no mocks any more. A spec that restored them
 * (jest.restoreAllMocks, say) would let a reload load the configuration folder of the server and
 * write generated hids back into its files.
 */
function restoredSpies(): Array<string> {
    const spies: Array<[string, unknown]> = [
        ['ConfigurationService.loadConfigurations', ConfigurationService.getInstance().loadConfigurations],
        ['ConfigurationDAO.getAll', ConfigurationDAO.getInstance().getAll],
        ['ConfigurationDAO.set', ConfigurationDAO.getInstance().set],
    ];
    return spies.filter(([, method]) => !jest.isMockFunction(method)).map(([name]) => name);
}

/** The reload of every registry. It refuses while a spy it relies on is restored. */
async function reloadRegistries(): Promise<void> {
    const restored = restoredSpies();
    if (restored.length > 0) {
        throw new Error(`The delivery harness refuses a reload: a spec restored ${restored.join(', ')}, so the reload would read and write `
            + 'the configuration folder of the server. Restore only the spies the spec made itself.');
    }
    await ConfigurationReloadService.getInstance().reload();
}

/** The problems of a refused validation, one per line. None when it passes. */
function problemLinesOf(error: unknown): Array<string> {
    const message = error instanceof Error ? error.message : String(error);
    return message.split('\n- ').slice(1);
}

/**
 * A delivery tree for every test of the enclosing describe. Its jest hooks are registered where it
 * is called. Answers the harness; use it inside a test.
 */
export function useDeliveryTree(prefix: string, options: IDeliveryTreeOptions = {}): IDeliveryTree {
    const owned = options.test === undefined;
    const test = options.test ?? new TestSetup();
    let root = '';
    /** The tree the DAO loads from; none after a test, so the last reload drops what it delivered. */
    let loadsFrom: string | undefined;
    let snapshot: Array<IValues> = [];
    let ran: Array<string> = [];
    let mockedMigrations: MigrationService | undefined;
    let restore: Array<() => void> = [];
    let restoreFolder: () => void = () => undefined;

    /** The documents of the tree as ConfigurationDAO loads them: soft-deleted ones left out. */
    async function load(): Promise<void> {
        snapshot = loadsFrom ? (await readDocuments(loadsFrom, true)) as Array<IValues> : [];
    }

    /**
     * A load that writes a document back writes it into its yml in place. ConfigurationDAO.set finds
     * the file by bundle, name and type and writes through the FileAdapter. This does the same in
     * the tree of the test. A document without a yml in the tree belongs to the test setup and is
     * written nowhere. Like the DAO, it keeps its snapshot in step with what it wrote.
     */
    async function writeBack(document: IValues): Promise<void> {
        const identifiers = ['bundle', 'name', 'type'];
        const files = await FileAdapter.getInstance().readFilesInDirectory<IValues>(root, ['yml', 'yaml'], true);
        const file = files.find((candidate) => identifiers.every((identifier) => String(candidate.data?.[identifier]) === String(document[identifier])));
        if (!file) {
            return;
        }
        await FileAdapter.getInstance().writeFile(document, file.path, file.filename, file.fileFormat, identifiers, false);
        const index = snapshot.findIndex((held) => identifiers.every((identifier) => String(held[identifier]) === String(document[identifier])));
        if (index >= 0) {
            snapshot[index] = document;
        }
    }

    /** The configuration is what the test setup holds. With a tree, what the tree holds comes on top. */
    function readConfigurationFrom(tree?: string): void {
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementation(async (type: string) => {
            const written = tree ? (await readDocuments(tree, true)).filter((document) => document.type === type) as Array<IValues> : [];
            const hids = new Set(written.map((document) => String(document._hid)));
            return [...test.configurations.filter((item) => item.type === type && !hids.has(String(item._hid))), ...written];
        });
    }

    beforeAll(async () => {
        if (owned) {
            await test.beforeAll();
        }
        const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        // A reload reads the configuration through getConfigurationsByType. It must not read the
        // configuration folder of the server: the load refreshes the snapshot from the temp tree.
        const loader = jest.spyOn(ConfigurationService.getInstance(), 'loadConfigurations').mockImplementation(load);
        const all = jest.spyOn(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async (type?: string) => (
            type === undefined ? [...snapshot] : snapshot.filter((document) => document.type === type)
        ));
        restore = [() => log.mockRestore(), () => loader.mockRestore(), () => all.mockRestore()];
    });

    afterAll(async () => {
        restore.forEach((undo) => undo());
        if (owned) {
            await test.afterAll();
        }
    });

    beforeEach(async () => {
        if (owned) {
            await test.beforeEach();
        }
        root = await Fs.promises.mkdtemp(Path.join(tempBase(), `herp-${prefix}-`));
        loadsFrom = root;
        snapshot = [];
        ran = [];

        mockedMigrations = MigrationService.getInstance();
        Reflect.set(MigrationService, 'instance', undefined);
        MigrationService.getInstance().registerAdapter(new ConfigMigrationAdapter(root));
        // The tree of the service is the tree of its config adapter, as after init() in a running
        // instance. featureYmlsInTree reads it, and an app migration is written into it.
        Reflect.set(MigrationService.getInstance(), '_configurationsPath', root);
        if (options.reloadOnApply === true) {
            const folder = jest.spyOn(ConfigurationDAO.getInstance(), 'configurationDir', 'get').mockReturnValue(root);
            restoreFolder = () => folder.mockRestore();
        }

        readConfigurationFrom(root);
        test.mocks.ConfigurationDAO.set.mockImplementation(writeBack);
    });

    afterEach(async () => {
        restoreFolder();
        restoreFolder = () => undefined;
        Reflect.set(MigrationService, 'instance', mockedMigrations);
        test.mocks.ConfigurationDAO.set.mockImplementation(async () => undefined);
        readConfigurationFrom(undefined);
        loadsFrom = undefined;
        try {
            // Every registry drops what the test delivered.
            await reloadRegistries();
        } finally {
            Resolver.clearCache();
            if (owned) {
                await test.afterEach();
            }
            await Fs.promises.rm(root, { recursive: true, force: true });
        }
    });

    async function apply(
        configurations: Array<ServiceConfiguration>,
        app: IDeliveringApp,
        onOperation?: MigrationProgress,
        wholePackage?: ReadonlyArray<ServiceConfiguration>,
    ): Promise<Array<string>> {
        const recorder = recordOperations(onOperation);
        ran = recorder.ran;
        await applyAppConfigurations(app, configurations, recorder.onOperation, wholePackage === undefined ? {} : { package: wholePackage });
        return [...recorder.ran];
    }

    async function reload(): Promise<void> {
        await reloadRegistries();
    }

    return {
        test,
        root: () => root,
        seed: async (files: TreeFiles) => {
            await writeTree(root, files);
            await load();
        },
        files: () => readTree(root),
        instance: () => ConfigurationDAO.getInstance().getAll(),
        apply,
        deliver: async (configurations, app, onOperation, wholePackage) => {
            const done = await apply(configurations, app, onOperation, wholePackage);
            await reload();
            return done;
        },
        reload,
        lastRan: () => [...ran],
        review: (configurations, ownBundle, wholePackage) => appConfigurationChanges(
            configurations, ownBundle, MigrationService.getInstance().executor, wholePackage === undefined ? {} : { package: wholePackage },
        ),
        validate: async (configurations, ownBundle, wholePackage) => {
            try {
                await validateAppConfigurations(configurations, ownBundle, wholePackage === undefined ? {} : { package: wholePackage });
                return [];
            } catch (e) {
                return problemLinesOf(e);
            }
        },
        ymlKey: async (file: string) => {
            const content = (await readTree(root)).get(file);
            if (content === undefined) {
                return 'no file';
            }
            const stored = yaml.load(content) as IValues;
            if (!('feature' in stored)) {
                return 'no key';
            }
            const keys = Object.keys(stored);
            return `${String(stored.feature)} after ${keys[keys.indexOf('feature') - 1]}`;
        },
        heldKey: async (type: string, document: { _hid: unknown; name?: unknown }) => {
            // A counter has no registry: its service reads the definition on every call, by its name.
            if (type === 'counter') {
                const definition = await CounterService.getInstance().getDefinition(String(document.name));
                if (!definition) {
                    return 'not held';
                }
                return 'feature' in definition ? definition.feature : 'no key';
            }
            const held = (await (await ConfigTypeRegistry.getInstance().runtimeOf(type)).getById(String(document._hid)))?.cloneValues();
            if (!held) {
                return 'not held';
            }
            return 'feature' in held ? held.feature : 'no key';
        },
    };
}


/** The plan of a run as the function-level specs read it: the selection, and what the delivery context adds. */
export type IPlanInContext = IDeliverySelection & Partial<Pick<IDeliveryPlan, 'coActivations' | 'scope'>>;

/**
 * planDelivery with the delivery context of the run as its last argument: the plan reads the
 * instance and the other apps through it, and answers the activations and the unit scope.
 */
export const planInContext: (
    installation: IDeliveredPackage,
    ownBundle: string,
    run: DeliveryRun,
    chosen: unknown,
    context: IDeliveryContext,
) => Promise<IPlanInContext> = planDelivery;

/**
 * validateAppMigrations with the unit scope of the run, as the runs call it, and where the strict
 * lines go that the scope does not let refuse the run (`warn`).
 */
export const validateMigrationsInScope: (
    migrations: Parameters<typeof validateAppMigrations>[0],
    delivered: Parameters<typeof validateAppMigrations>[1],
    scope: IUnitScope | undefined,
    warn?: (lines: Array<string>) => void,
) => Promise<void> = validateAppMigrations;

/** An app of the fake delivery context. */
export interface IOtherAppEntry {
    /** The hid of the app. */
    hid: string;
    label: string;
    /** The bundle hid its manifest names. */
    bundle: string;
    installed: boolean;
    /** Its package as its consent covers it. None ships no document. */
    package?: ReadonlyArray<ServiceConfiguration>;
    /** The installed version, the one its consent was recorded under. 1.0.0 by default. */
    version?: string;
    /** How its package compares with its consent: it matches, it changed, or it cannot be read. */
    consent: 'matches' | 'changed' | 'unreadable';
    /** The newer version that waits, for a package that changed. */
    pending?: string;
    /** Why the package cannot be read, for an unreadable one. */
    reason?: string;
    /** Its run lock is held, as a run context reports a candidate it cannot lock. */
    busy?: boolean;
}

/** What the fake delivery context knows: the app whose run plans, and the other apps. */
export interface IOtherAppsOptions {
    /** The hid of the app whose run plans. */
    runner: string;
    apps: ReadonlyArray<IOtherAppEntry>;
}

/** The fake delivery context, with what a spec reads of its use. */
export interface IFakeDeliveryContext extends IDeliveryContext {
    /** How often the instance was read: 0 or 1. */
    reads(): number;
    /** The hids of the apps whose package was asked for, in order. */
    asked(): Array<string>;
}

/**
 * The package of another app as its consent covers it. The image reader types its documents the
 * same way (installationSource.ts): a document without a name, a translation, is one too.
 */
function installationOf(configurations: ReadonlyArray<ServiceConfiguration>): IAppInstallation {
    return { configurations: configurations.map((document) => ({ ...document })) as IAppInstallation['configurations'], permissions: [] };
}

/**
 * A delivery context for a plan at function level. It reads the instance at most once, on the first
 * call, with the reader of the plan, and answers the same read to every later one. It lists the
 * apps of a bundle as given, the runner left out. It answers the package of an app under the
 * consent the spec states. A refusal is the tail of its line, as the lines of a changed and of an
 * unreadable package end: the plan puts `<U> needs feature <F> of app <X>, ` in front. An app that
 * is not installed answers `which is not installed`. Nothing is locked: `busy` is reported as given.
 */
export function otherApps(options: IOtherAppsOptions): IFakeDeliveryContext {
    let read: Promise<IDeliveryInstance> | undefined;
    let reads = 0;
    const asked: Array<string> = [];

    const recordOf = (entry: IOtherAppEntry): IOtherAppRecord => ({
        hid: entry.hid,
        label: entry.label,
        bundle: entry.bundle,
        installed: entry.installed,
        ...entry.busy === true ? { busy: true } : {},
    });

    return {
        runner: options.runner,
        instance: () => {
            if (read === undefined) {
                reads += 1;
                read = readDeliveryInstance();
            }
            return read;
        },
        appsOfBundle: (bundle) => options.apps.filter((entry) => entry.bundle === bundle && entry.hid !== options.runner).map(recordOf),
        consentedPackage: async (app): Promise<IOtherAppPackage | IRefusedPackage> => {
            asked.push(app.hid);
            const entry = options.apps.find((candidate) => candidate.hid === app.hid);
            const label = JSON.stringify(app.label);
            if (entry === undefined || !entry.installed) {
                return { refused: 'which is not installed' };
            }
            if (entry.consent === 'changed') {
                return { refused: `whose package no longer matches what was installed — update ${label} first${entry.pending === undefined ? '' : ` (version ${entry.pending} is waiting)`}` };
            }
            if (entry.consent === 'unreadable') {
                return { refused: `whose package cannot be read: ${entry.reason ?? 'the image cannot be read'}` };
            }
            return { app: recordOf(entry), version: entry.version ?? '1.0.0', installation: installationOf(entry.package ?? []) };
        },
        reads: () => reads,
        asked: () => [...asked],
    };
}
