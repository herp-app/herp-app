import HerpApp from "herp-app";
import { wireRoutes } from "./wireRoutes.js";

/**
 * @file Entry of the MCP Admin app: puts the MCP endpoint on the public listener and starts the app.
 */

// Identity, version and the ingress port are declared in manifest.yml, next to this source and read
// from the working directory at startup. The app has no settings and ships no configuration.
const app = new HerpApp();

wireRoutes(app);

const start = async () => {
    try {
        await app.app.start();
        console.log("MCP Admin app started");
    } catch (error) {
        console.error("Failed to start the MCP Admin app:", error instanceof Error ? error.message : String(error));
    }
};
start();
