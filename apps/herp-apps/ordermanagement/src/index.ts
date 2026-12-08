import HerpApp from "herp-app";
import { registerResolvePriceNode } from "./pricing/resolvePriceNode.js";
import { registerPriceRoutes } from "./routes/priceRoutes.js";
import { registerDocumentTotalsNode } from "./documents/documentTotalsNode.js";
import { registerDeriveTaxSchemeNode } from "./pricing/deriveTaxSchemeNode.js";
import { registerCreateDefaultTemplatesTask } from "./pdfTemplates/createDefaultTemplatesTask.js";
import { registerSetProvidedPriceNode } from "./pricing/setProvidedPriceNode.js";
import { createProviderSource, ProviderDirectory } from "./pricing/providerDirectory.js";

/**
 * @file The ordermanagement app process: the price, provided price and totals nodes, the routes of
 * the price widgets, the task that creates the default PDF templates, and the widget bundle.
 */

export interface IConfiguration {
}

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// next to this source and read from the working directory at startup.
const app = new HerpApp<IConfiguration>();

// Routes and nodes must exist before the first request: fastify freezes routing once it serves.
const client = app.connector.content;
// The installed apps that may provide prices and their order on a tie (the setting "Price
// providers in order"), read anew after an admin saved the settings.
const providers = new ProviderDirectory(createProviderSource(app.connector.rest, () => app.settings()));
app.onSettingsChanged(() => providers.invalidate());
registerResolvePriceNode(app, client, providers);
registerSetProvidedPriceNode(app);
registerDocumentTotalsNode(app);
registerDeriveTaxSchemeNode(app);
app.routes((fastify) => registerPriceRoutes(fastify, client, providers));
// The new version of a changed template is named after the app version that brings it.
registerCreateDefaultTemplatesTask(app, client, app.manifest.version);

try {
    // The widget bundle (build/ui/widgets/widgets.js), reached by the web app through the core's
    // app proxy as /apps/ordermanagement-herp-app/ui/widgets/widgets.js.
    await app.static({ root: "build/ui/widgets" });
    await app.app.start();
} catch (error) {
    console.error("ordermanagement app failed to start", error);
    process.exit(1);
}
