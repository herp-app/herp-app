import type { IService } from "./interfaces/interfaces.js";
import type { ISyncTableStatus, SyncAllOptions } from "./sync/Sync.js";
import type { IClusterRunStatus, IClusterRulesModule } from "./cluster/clusterRun.js";
import HerpApp from "herp-app";
import * as Path from "node:path";
import Sync from "./sync/Sync.js";
import { createHerpClientFromApp } from "./sync/HerpClient.js";
import { clusterTaskPath, loadClusterRules, runClustering } from "./cluster/clusterRun.js";
import { refuseProbeWhenBusy } from "./sync/probeGuard.js";

/**
 * @file Entry of the integrator app. It loads the sync tables and registers
 * the app's tasks. There are tasks to sync all (also without starting workflows
 * in herp, for the night sync), show the source status and
 * clear the cache. Each table gets a sync, a dry run and a probe task. The
 * cluster dry run is added only when configuration/cluster.cjs exists and
 * loads.
 */

export interface IConfiguration {
    services: Array<IService>;
    hashTable:
        | {
              dialect: "mysql" | "postgres" | "sqlite" | "mariadb" | "mssql" | "db2" | "snowflake" | "oracle";
              host: string;
              port?: string;
              username?: string;
              password?: string;
          }
        | {
              dialect: "sqlite";
              storage: string;
          };
}

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// read from the working directory at startup.
const app = new HerpApp<IConfiguration>();

const sync = new Sync(app.configuration.get().app, {
    configurationPath: Path.join(app.workdir, "configuration", "config.json"),
    herp: createHerpClientFromApp(app),
});

const syncAllTask = app.task<ISyncTableStatus[]>({
    name: "syncAll",
    title: "Sync everything",
    path: "/sync/all",
    confirmDialogText: "Do you really want to start a sync of all datasets to and from herp?",
    confirmDialogTitle: "Sync all data",
    confirmDialogButtonText: "Start",
});

syncAllTask.onStart(async () => {
    // Fire-and-forget: syncAll is idempotent, a second click while a run is
    // in flight reuses the existing promise instead of starting another one.
    sync.syncAll();
    return { done: false, data: await sync.status() };
});

/** The status of a syncAll run, for both syncAll tasks. */
const syncAllStatus = async () => {
    const status = await sync.status();
    // `done` is sourced from a single authoritative flag instead of guessing
    // from per-table statuses, which would mis-report tables that don't have
    // a toHerp block (fromHerp-only exports) or that never ran yet.
    return {
        done: !sync.isRunning,
        percentage: sync.overallPercentage(),
        data: status,
    };
};

syncAllTask.onStatus(syncAllStatus);

// The night sync: the same run, but herp starts no workflow for its writes. The nightly rebuilds the
// derived values afterwards on purpose. Needs Special__content__skipWorkflowTriggering (manifest).
const syncAllQuietTask = app.task<ISyncTableStatus[]>({
    name: "syncAllWithoutWorkflows",
    title: "Sync everything without workflows",
    path: "/sync/all-without-workflows",
    confirmDialogText:
        "Do you really want to sync all datasets without starting workflows in herp? Values that workflows derive (prices, totals) are not updated by this run.",
    confirmDialogTitle: "Sync all data without workflows",
    confirmDialogButtonText: "Start",
});

syncAllQuietTask.onStart(async () => {
    // Like syncAll: a run already in flight is reused, whatever option it was started with.
    sync.syncAll({ skipWorkflowTriggering: true });
    return { done: false, data: await sync.status() };
});

syncAllQuietTask.onStatus(syncAllStatus);

/** One entry per configured service: reachable or not, and what the adapter knows about its source. */
export interface ISourceStatus {
    name: string;
    adapter: string;
    ok: boolean;
    error?: string;
    info?: Record<string, unknown>;
}

const sourceStatus = async (): Promise<ISourceStatus[]> => {
    const services = app.configuration.get().app.services ?? [];
    return Promise.all(
        services.map(async (svc): Promise<ISourceStatus> => {
            const adapter = sync.adapter(svc.name);
            if (!adapter) return { name: svc.name, adapter: svc.adapter, ok: false, error: "no adapter (the source was down at boot)" };
            try {
                return { name: svc.name, adapter: svc.adapter, ok: true, info: await adapter.info() };
            } catch (e: unknown) {
                return { name: svc.name, adapter: svc.adapter, ok: false, error: (e as Error).message };
            }
        }),
    );
};

// Read-only: the nightly asks it whether the AvERP copy it is about to sync from is fresh.
const sourceStatusTask = app.task<ISourceStatus[]>({
    name: "sourceStatus",
    title: "Source databases",
    path: "/sources/status",
    confirmDialogText: "Query every source database for its file and creation time?",
    confirmDialogTitle: "Source databases",
    confirmDialogButtonText: "Query",
});

sourceStatusTask.onStart(async () => ({ done: true, data: await sourceStatus() }));
sourceStatusTask.onStatus(async () => ({ done: true, data: await sourceStatus() }));

const clearHashesTask = app.task<{ cc: string }>({
    name: "clearHashtable",
    title: "Clear Sync Cache",
    path: "/clearHashTable",
    confirmDialogText:
        "Do you really want to clear the sync cache? Next synchronization run will take longer due to resync each entry completely.",
    confirmDialogTitle: "Clear Synchronization Cache",
    confirmDialogButtonText: "Clear Cache",
});

clearHashesTask.onStart(async () => {
    await sync.clearCache();
    return { done: true, data: { cc: "cleared" } };
});

/**
 * One task per loaded sync table, so an operator can run a single table
 * without a full syncAll. Registered after sync.init() — the
 * table list only exists once the yml definitions are loaded — and before
 * app.app.start(), because task registration adds fastify routes.
 */
/** One task variant per table: the real sync, its dry run and the probe. */
interface ITableTaskVariant {
    /** Appended to the task name and path (`sync-<table><suffix>`, `/sync/table/<table><suffix>`). */
    suffix: "" | "-dry-run" | "-probe";
    title: (tableName: string) => string;
    confirmDialogText: (tableName: string) => string;
    options: SyncAllOptions;
    /** Refuse to start while the table is busy with a run this task did not start (see probeGuard.ts). */
    refuseWhenBusy?: boolean;
}

const tableTaskVariants: ITableTaskVariant[] = [
    {
        suffix: "",
        title: (tableName) => `Sync ${tableName}`,
        confirmDialogText: (tableName) => `Do you really want to sync the "${tableName}" table?`,
        options: {},
    },
    // Tasks are parameterless, so the dry-run variant is its own task: full
    // mapping/hook/report pipeline, but no writes and no hash updates.
    {
        suffix: "-dry-run",
        title: (tableName) => `Sync ${tableName} (dry run)`,
        confirmDialogText: (tableName) =>
            `Dry-run the "${tableName}" sync? Nothing is written; reports are produced.`,
        options: { dryRun: true },
    },
    // Probe: a dry run WITHOUT the hash short-circuit, so every source row runs
    // through mapping and the hooks again (rules may have changed while the
    // rows did not), with `probe: true` in the hook params so the hooks can
    // report into a probe target instead of the real one. One run per table
    // at a time: while the table is busy (real sync, refresh, another probe)
    // the probe is refused and answers the running status with `done: true`
    // and `data.error` "table busy".
    {
        suffix: "-probe",
        title: (tableName) => `Probe ${tableName}`,
        confirmDialogText: (tableName) =>
            `Probe the "${tableName}" sync? Every row is re-evaluated; nothing is written.`,
        options: { dryRun: true, skipHashShortcut: true, hookParams: { probe: true } },
        refuseWhenBusy: true,
    },
];

const registerTableTasks = () => {
    for (const table of sync.tables) {
        const tableName = table.name;
        for (const variant of tableTaskVariants) {
            const { suffix } = variant;
            const title = variant.title(tableName);
            const task = app.task<ISyncTableStatus | undefined>({
                name: `sync-${tableName}${suffix}`,
                title,
                path: `/sync/table/${tableName}${suffix}`,
                confirmDialogText: variant.confirmDialogText(tableName),
                confirmDialogTitle: title,
                confirmDialogButtonText: "Start",
            });

            // Per-task in-flight guard: Sync.isRunning only tracks syncAll, so a
            // single-table run tracks its own promise for the done flag. A second
            // start while a run is in flight reports status instead of stacking
            // another run.
            let running: Promise<void> | undefined;

            task.onStart(async () => {
                if (variant.refuseWhenBusy) {
                    const refused = refuseProbeWhenBusy(await sync.statusByTable(tableName), running !== undefined);
                    if (refused) return { done: true, data: refused };
                }
                if (!running) {
                    running = sync
                        .syncByTable(tableName, variant.options)
                        .then(() => undefined)
                        .catch((e: unknown) =>
                            console.error(`sync-${tableName}${suffix} crashed:`, (e as Error).message),
                        )
                        .finally(() => {
                            running = undefined;
                        });
                }
                return { done: false, data: await sync.statusByTable(tableName) };
            });

            task.onStatus(async () => {
                const status = await sync.statusByTable(tableName);
                return {
                    done: running === undefined,
                    percentage: status?.donePercentage,
                    data: status,
                };
            });
        }
    }
};

/**
 * Cluster dry-run task. It clusters ALL source rows (active and inactive) into
 * product-proposal groups and writes one CSV report. People use the report as
 * the working basis when they create Products/ProductTypes by hand. Read-only:
 * paged SELECTs straight through the source adapter, no AdapterTable/CDC, no
 * hash writes, no herp writes.
 *
 * The engine is generic; every domain-specific piece (task identity, query,
 * columns, vocabulary, suggestion heuristics) comes from
 * configuration/cluster.cjs — unversioned domain configuration like sync.cjs.
 * Without that file the task is not registered at all.
 */
const registerClusterTask = () => {
    const rulesPath = Path.join(app.workdir, "configuration", "cluster.cjs");
    let rules: IClusterRulesModule | undefined;
    try {
        rules = loadClusterRules(rulesPath);
    } catch (e) {
        console.error(`[cluster] task not registered: ${(e as Error).message}`);
        return;
    }
    if (!rules) {
        console.log(
            `[cluster] no cluster rules at ${rulesPath} — task not registered (domain rules are deployment-provided)`,
        );
        return;
    }
    const clusterRules = rules;
    const serviceName = clusterRules.source.serviceName;
    // Task identity (name/path/label, log tag) comes from the rules module.
    const taskName = clusterRules.task.name;

    const task = app.task<IClusterRunStatus | undefined>({
        name: taskName,
        title: clusterRules.task.label,
        path: clusterTaskPath(taskName),
        confirmDialogText:
            "Read all source rows and write a product-proposal cluster report (CSV)? This is a read-only dry run — nothing is synced.",
        confirmDialogTitle: clusterRules.task.label,
        confirmDialogButtonText: "Start",
    });

    let running: Promise<void> | undefined;
    let lastStatus: IClusterRunStatus | undefined;

    task.onStart(async () => {
        if (!running) {
            running = (async () => {
                const adapter = sync.adapter(serviceName);
                if (!adapter) throw new Error(`Adapter "${serviceName}" is not configured`);
                const reportDir = Path.join(app.workdir, "configuration", "reports");
                const { status } = await runClustering(adapter, clusterRules, reportDir);
                lastStatus = status;
                console.log(
                    `[${taskName}] ${status.totalRows} rows -> ${status.clusterCount} clusters ` +
                        `(${status.singleMemberClusters} single-member): ${status.reportPath}`,
                );
            })()
                .catch((e: unknown) => {
                    const error = (e as Error).message;
                    console.error(`${taskName} crashed:`, error);
                    lastStatus = {
                        totalRows: 0,
                        clusterCount: 0,
                        singleMemberClusters: 0,
                        reportPath: "",
                        error,
                    };
                })
                .finally(() => {
                    running = undefined;
                });
        }
        return { done: false, data: lastStatus };
    });

    task.onStatus(async () => ({
        done: running === undefined,
        data: lastStatus,
    }));
};

const start = async () => {
    await sync.init();
    registerTableTasks();
    registerClusterTask();
    app.app.start();
};

start();
