import HerpApp from "herp-app";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { SyncResult, WebsiteAppConfig } from "./types.js";
import { SyncManager } from "./sync.js";

const appInformation = {
    _hid: "App.6a100c00471722d3b912dd55",
    name: "website.herp.app",
    label: "Website Builder",
    description:
        "Reads site and page entities from hERP and pushes them to the herp-website-proxy.",
    bundle: "Bundle.6a02d30f235e24205379b540",
    type: "app" as const,
    version: "0.0.1",
    endpoints: [],
};

const installData = {
    permissions: [
        {
            label: "Website",
            type: "allow",
            schema: "Content__website",
            actions: ["read"],
        },
    ],
    configurations: [],
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = Path.dirname(__filename);

const app = new HerpApp<WebsiteAppConfig>(
    appInformation,
    installData,
    {
        configurationPath: Path.join(
            __dirname,
            `../configuration/config${process.env.NODE_ENV ? "." + process.env.NODE_ENV : ""}.json`,
        ),
    },
);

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
