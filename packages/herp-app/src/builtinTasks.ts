import type HerpConnect from "herp-connect";
import type HerpAppInstance from "./runtime/HerpAppInstance.js";

/**
 * @file The tasks every app gets without declaring them.
 * "Restart" ends the process, so the container runtime starts it again.
 * "Clear Cache" empties the GET cache of the connector. It only exists when the cache is on.
 */

/** Register the built-in tasks on the running app. */
export function registerBuiltinTasks(app: HerpAppInstance, connector: HerpConnect, cacheEnabled: boolean): void {
    const restartTask = app.task({
        name: "restart",
        title: "Restart",
        path: "/restart",
        confirmDialogText: "Do you really want to restart the app?",
        confirmDialogButtonText: "Restart",
    });

    restartTask.onStart(async () => {
        process.exit(0);
    });

    if (cacheEnabled) {
        const clearCacheTask = app.task({
            name: "clear-cache",
            title: "Clear Cache",
            path: "/clear-cache",
        });

        clearCacheTask.onStart(async () => {
            connector.clearCache();
            return { data: null, done: true };
        });
    }
}
