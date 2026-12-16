import HerpApp from "herp-app";
import type { SyncResult, WebsiteAppConfig } from "./types.js";
import { SyncManager } from "./sync.js";

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// read from the working directory at startup.
const app = new HerpApp<WebsiteAppConfig>();

const cfg = app.configuration.get().app;
const sync = new SyncManager(app.connector, cfg, app.app.fastify.log);

const syncAllTask = app.task<SyncResult[]>({
    name: "syncAll",
    title: "Sync all websites",
    path: "/sync/all",
    confirmDialogText:
        "Push all sites and their pages to the configured herp-website-proxy?",
    confirmDialogTitle: "Sync all websites",
    confirmDialogButtonText: "Sync",
});

syncAllTask.onStart(async () => {
    // Fire-and-forget pattern (analog to integrator's syncAll): a second click
    // during a running sync is debounced by SyncManager.isRunning.
    void sync.syncAll().catch((err) => {
        app.app.fastify.log.error(
            { err },
            "syncAll failed",
        );
    });
    return { done: false, data: [] };
});

syncAllTask.onStatus(async () => {
    return { done: !sync.isRunning, data: [] };
});

const start = async (): Promise<void> => {
    try {
        await app.app.start();
        app.app.fastify.log.info(
            { proxyUrl: cfg.proxyUrl },
            "herp-website-app started",
        );
    } catch (err) {
        app.app.fastify.log.error(
            { err },
            "failed to start herp-website-app",
        );
        process.exit(1);
    }
};

void start();
