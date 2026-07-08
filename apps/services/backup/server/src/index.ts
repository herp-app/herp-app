import HerpService from "herp-service";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import BackupStore from "./BackupStore.js";
import CommandQueue from "./CommandQueue.js";
import { registerClientRoutes } from "./routes/clients.js";
import { registerJobRoutes } from "./routes/jobs.js";
import type { RouteApp } from "./http.js";
import type { IBackupServiceConfig } from "./types.js";

const serviceInformation = {
    _hid: "Microservice.6a3a51ca9dc66fa53f62dd6f",
    name: "backup.herp.app",
    label: "Backup Manager",
    description: "Coordinates backup client containers: enrollment, backup definitions and job status reporting",
    bundle: "Bundle.6438f93c9893109d5aaa5aea",
    type: "microservice",
    version: "1.0.0",
    endpoints: [],
};

const installData = {
    permissions: [
        {
            label: "Backup",
            type: "allow",
            schema: "Content__backup",
            actions: ["all"],
        },
    ],
    configurations: [],
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = Path.dirname(__filename);

const service = new HerpService<IBackupServiceConfig>(serviceInformation, installData, {
    configurationPath: Path.join(__dirname, `../configuration/config${process.env.NODE_ENV ? "." + process.env.NODE_ENV : ""}.json`),
});

const serviceConfig = service.configuration.get().service as unknown as IBackupServiceConfig;
const store = new BackupStore(service.connector);
const commands = new CommandQueue();

service.routes((instance) => {
    registerClientRoutes(instance as unknown as RouteApp, store, commands, serviceConfig);
    registerJobRoutes(instance as unknown as RouteApp, store);
});

/**
 * Reconcile jobs whose client died mid-run: if a running/queued job has not
 * sent a heartbeat within the stale window, mark it incomplete so it does not
 * linger as "running" forever on the dashboard.
 */
const staleMinutes = serviceConfig.staleJobMinutes ?? 15;
let reconciling = false;
const reconcileStaleJobs = async () => {
    if (reconciling) return;
    reconciling = true;
    try {
        const cutoff = new Date(Date.now() - staleMinutes * 60_000).toISOString();
        const stale = await store.listStaleRunningJobs(cutoff);
        for (const job of stale) {
            await store.updateJob(job._hid.toString(), {
                status: ["incomplete"],
                reason: `No heartbeat for more than ${staleMinutes} minutes — marked incomplete by the backup service`,
                finishedAt: new Date().toISOString(),
            });
            console.log("Reconciled stale job", job._hid);
        }
    } catch (e) {
        console.warn("Stale-job reconcile failed", e);
    } finally {
        reconciling = false;
    }
};

const start = async () => {
    try {
        await service.service.start();
        console.log("Backup service started");
        setInterval(reconcileStaleJobs, 60_000);
    } catch (err) {
        console.error("Failed to start the backup service:", err);
    }
};

start();
