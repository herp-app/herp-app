import HerpApp from "herp-app";
import { DocumentService } from "./documents/documentService.js";
import { HerpDocumentSource } from "./documents/herpSource.js";
import { registerCreatePdfNode } from "./nodes/createPdfNode.js";
import { registerPreviewRoutes } from "./routes/previewRoutes.js";
import { gotenbergRenderer } from "./pdf/gotenberg.js";

export interface IConfiguration {
    /** Base url of the Gotenberg container that runs Chromium. */
    gotenbergUrl?: string;
    /** Render budget per document. */
    gotenbergTimeoutMs?: number;
}

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// next to this source and read from the working directory at startup.
const app = new HerpApp<IConfiguration>();

const settings = app.configuration.get().app;
const documents = new DocumentService(
    new HerpDocumentSource(app.connector.content, app.connector.rest),
    gotenbergRenderer({
        // A sibling container in the app network, not a bundled browser: the image stays small and
        // the Chromium that decides pagination is upgraded deliberately, not by rebuilding this app.
        url: settings.gotenbergUrl ?? process.env.GOTENBERG_URL ?? "http://gotenberg:3000",
        ...(settings.gotenbergTimeoutMs !== undefined ? { timeoutMs: settings.gotenbergTimeoutMs } : {}),
    }),
);

// Routes and nodes must exist before the first request: fastify freezes routing once it serves.
registerCreatePdfNode(app, documents);
app.routes((fastify) => registerPreviewRoutes(fastify, documents));

try {
    // The widget bundle (build/ui/widgets/widgets.js), reached by the web app through the core's
    // app proxy as /apps/pdf-herp-app/ui/widgets/widgets.js.
    await app.static({ root: "build/ui/widgets" });
    await app.app.start();
} catch (error) {
    console.error("pdf app failed to start", error);
    process.exit(1);
}
