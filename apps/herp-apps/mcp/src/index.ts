import HerpApp from "herp-app";
import { createTaskRegistry } from "./taskRegistry.js";
import { wireRoutes } from "./wireRoutes.js";

/**
 * @file Entry of the MCP app: builds the task registry, puts the MCP routes on their listeners and
 * starts the app. The app has no settings of its own in the app configuration.
 */

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// next to this source and read from the working directory at startup.
const app = new HerpApp();

wireRoutes(app, createTaskRegistry(app.connector.content));

const start = async () => {
    try {
        await app.app.start();
        console.log("MCP app started");
    } catch (error) {
        console.error("Failed to start the MCP app:", error instanceof Error ? error.message : String(error));
    }
};
start();
