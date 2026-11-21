import HerpApp from "herp-app";
import { createEndpointRegistry } from "./endpointRegistry.js";
import { registerGatewayRoutes } from "./routes.js";

/**
 * @file Entry of the API Gateway app: builds the endpoint registry on the app's own connector,
 * puts the gateway's routes on the core-facing listener (the core's proxy, and through it herp
 * Cloud, is the only way in) and starts the app.
 */

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// next to this source and read from the working directory at startup.
const app = new HerpApp();
const endpoints = createEndpointRegistry(app.connector.content);

app.routes((instance) => {
    registerGatewayRoutes(instance, {
        userConnector: (request) => app.userConnector(request),
        loadEndpoints: () => endpoints.loadEnabled(),
        version: app.manifest.version,
    });
});

const start = async () => {
    try {
        await app.app.start();
        console.log("API Gateway app started");
    } catch (error) {
        console.error("Failed to start the API Gateway app:", error instanceof Error ? error.message : String(error));
    }
};
start();
