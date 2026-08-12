import type { IService } from "./interfaces/interfaces.js";
import type { ISyncTableStatus } from "./sync/Sync.js";
import HerpApp from "herp-app";
import * as Path from "node:path";
import Sync from "./sync/Sync.js";
import { createHerpClientFromApp } from "./sync/HerpClient.js";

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

const start = async () => {
    await sync.init();
    app.app.start();
};

start();
