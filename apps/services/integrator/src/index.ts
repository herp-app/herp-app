import type { IService } from "./interfaces/interfaces.js";
import type { ISyncTableStatus } from "./sync/Sync.js";
import HerpService from "herp-service";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import Sync from "./sync/Sync.js";
import { createHerpClientFromService } from "./sync/HerpClient.js";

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

const serviceInformation = {
    _hid: "Microservice.637cb3403a08a75b4489f798",
    name: "integrator.herp.app",
    label: "Integrator",
    description: "integrates a live sync between herp and other databases",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    type: "microservice",
    version: "1.0.0",
    endpoints: [],
};

const installData = {
    permissions: [
        { label: "Ordermanagement", type: "allow", schema: "Content__ordermanagement", actions: ["all"] },
        { label: "Masterdata", type: "allow", schema: "Content__masterdata", actions: ["all"] },
        { label: "Users", type: "allow", schema: "Content__system__users", actions: ["read"] },
        { label: "CreatedFields", type: "allow", schema: "Special__content__createdFields", actions: ["update", "create", "all"] },
    ],
    configurations: [],
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = Path.dirname(__filename);
const service = new HerpService<IConfiguration>(serviceInformation, installData, {
    configurationPath: Path.join(
        __dirname,
        `../configuration/config${process.env.NODE_ENV ? "." + process.env.NODE_ENV : ""}.json`,
    ),
});

const sync = new Sync(service.configuration.get().service, {
    configurationPath: service.options?.configurationPath,
    herp: createHerpClientFromService(service),
});

const syncAllTask = service.task<ISyncTableStatus[]>({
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

const clearHashesTask = service.task<{ cc: string }>({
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
    service.service.start();
};

start();
