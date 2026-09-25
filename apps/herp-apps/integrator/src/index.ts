import type { IService } from "./interfaces/interfaces.js";
import type { ISyncTableStatus } from "./sync/Sync.js";
import type { IClusterRunStatus, IClusterRulesModule } from "./cluster/clusterRun.js";
import HerpApp from "herp-app";
import * as Path from "node:path";
import Sync from "./sync/Sync.js";
import { createHerpClientFromApp } from "./sync/HerpClient.js";
import { clusterTaskPath, loadClusterRules, runClustering } from "./cluster/clusterRun.js";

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

syncAllTask.onStatus(async () => {
    const status = await sync.status();
    // `done` is sourced from a single authoritative flag instead of guessing
    // from per-table statuses, which would mis-report tables that don't have
    // a toHerp block (fromHerp-only exports) or that never ran yet.
    return {
        done: !sync.isRunning,
        percentage: sync.overallPercentage(),
        data: status,
    };
});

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
 * One task per loaded sync table (C5 base registration): lets an operator run
 * a single table without a full syncAll. Registered after sync.init() — the
 * table list only exists once the yml definitions are loaded — and before
 * app.app.start(), because task registration adds fastify routes.
 */
const registerTableTasks = () => {
    for (const table of sync.tables) {
        const tableName = table.name;
        // Tasks are parameterless, so the dry-run variant is its own task: full
        // mapping/hook/report pipeline, but no writes and no hash updates.
        for (const dryRun of [false, true]) {
            const suffix = dryRun ? "-dry-run" : "";
            const task = app.task<ISyncTableStatus | undefined>({
                name: `sync-${tableName}${suffix}`,
                title: dryRun ? `Sync ${tableName} (dry run)` : `Sync ${tableName}`,
                path: `/sync/table/${tableName}${suffix}`,
                confirmDialogText: dryRun
                    ? `Dry-run the "${tableName}" sync? Nothing is written; reports are produced.`
                    : `Do you really want to sync the "${tableName}" table?`,
                confirmDialogTitle: dryRun ? `Sync ${tableName} (dry run)` : `Sync ${tableName}`,
                confirmDialogButtonText: "Start",
            });

            // Per-task in-flight guard: Sync.isRunning only tracks syncAll, so a
            // single-table run tracks its own promise for the done flag. A second
            // start while a run is in flight reports status instead of stacking
            // another run.
            let running: Promise<void> | undefined;

            task.onStart(async () => {
                if (!running) {
                    running = sync
                        .syncByTable(tableName, { dryRun })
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
 * C2 dry-run task: cluster ALL source rows (active and inactive) into
 * product-proposal groups and write one CSV report — the working basis for
 * manually creating Products/ProductTypes (plan §1.4/B4). Read-only: paged
 * SELECTs straight through the source adapter, no AdapterTable/CDC, no hash
 * writes, no herp writes.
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
