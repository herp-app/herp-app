import HerpApp from "herp-app";
import { registerResolvePriceNode } from "./pricing/resolvePriceNode.js";
import { registerPriceRoutes } from "./routes/priceRoutes.js";
import { registerDocumentTotalsNode } from "./documents/documentTotalsNode.js";
import { registerDeriveTaxSchemeNode } from "./pricing/deriveTaxSchemeNode.js";

export interface IConfiguration {
}

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// next to this source and read from the working directory at startup.
const app = new HerpApp<IConfiguration>();

// Routes and nodes must exist before the first request: fastify freezes routing once it serves.
const client = app.connector.content;
registerResolvePriceNode(app, client);
registerDocumentTotalsNode(app);
registerDeriveTaxSchemeNode(app);
app.routes((fastify) => registerPriceRoutes(fastify, client));

try {
    // The widget bundle (build/ui/widgets/widgets.js), reached by the web app through the core's
    // app proxy as /apps/ordermanagement-herp-app/ui/widgets/widgets.js.
    await app.static({ root: "build/ui/widgets" });
    await app.app.start();
} catch (error) {
    console.error("ordermanagement app failed to start", error);
    process.exit(1);
}
