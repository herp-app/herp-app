import HerpApp from "herp-app";
import { DocumentService } from "./documents/documentService.js";
import { HerpDocumentSource } from "./documents/herpSource.js";
import { registerCreatePdfNode } from "./nodes/createPdfNode.js";
import { registerPreviewRoutes } from "./routes/previewRoutes.js";
import { gotenbergRenderer } from "./pdf/gotenberg.js";
import type { IPdfConfiguration } from "./settings/gotenbergOptions.js";
import { describeGotenberg, gotenbergOptionsFrom, resolveGotenberg } from "./settings/gotenbergOptions.js";
import { PdfSettingsStore } from "./settings/settingsStore.js";
import { pdfDocument } from "./template/documentType.js";

/**
 * @file The pdf app: wires the document pipeline, the createPdf node and the preview routes, and
 * declares the document type of a PDF template (the blocks its renderer draws) for the core. The
 * Gotenberg options are resolved again for every document from the app settings in memory, so a
 * setting an admin saves works for the next document without a restart. When the change call of
 * the core gets lost, the store reads the settings again after a minute by itself.
 */

// Identity, version, permissions, settings, the gotenberg sidecar and the folders this app ships are
// declared in manifest.yml, next to this source and read from the working directory at startup.
const app = new HerpApp<IPdfConfiguration>();

const settings = new PdfSettingsStore(app);

/** The app block of config.json, read again each time: the old way to set the Gotenberg url. */
const configuration = (): IPdfConfiguration => app.configuration.get().app;

/** Read the settings again and say which Gotenberg the app uses now. Never a password. */
async function readSettings(): Promise<void> {
    await settings.refresh();
    console.info(`pdf: renders with ${describeGotenberg(resolveGotenberg(settings.current, configuration(), process.env))}`);
}

const documents = new DocumentService(
    new HerpDocumentSource(app.connector.content, app.connector.rest),
    // A sibling container in the app network, not a bundled browser: the image stays small and the
    // Chromium that decides pagination is upgraded deliberately, not by rebuilding this app. The
    // options are read per document: no closure keeps an old url or password.
    gotenbergRenderer(gotenbergOptionsFrom(settings, configuration, process.env)),
);

// At start once the credentials are there, and each time an admin saves the settings in herp.
app.onReady(readSettings);
app.onSettingsChanged(readSettings);

// Routes and nodes must exist before the first request: fastify freezes routing once it serves.
registerCreatePdfNode(app, documents);
app.routes((fastify) => registerPreviewRoutes(fastify, documents));

// What the renderer draws, for the core: it travels with the registration at start.
app.documentType(pdfDocument);

try {
    // The widget bundle (build/ui/widgets/widgets.js), reached by the web app through the core's
    // app proxy as /apps/pdf-herp-app/ui/widgets/widgets.js.
    await app.static({ root: "build/ui/widgets" });
    await app.app.start();
} catch (error) {
    console.error("pdf app failed to start", error);
    process.exit(1);
}
