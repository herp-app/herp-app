import HerpApp from "herp-app";
import { registerEInvoiceNode } from "./nodes/eInvoiceNode.js";
import { registerPaymentQrNode } from "./payment/paymentQrNode.js";
import { registerCreateDefaultTemplatesTask, registerCreateGermanTemplatesTask } from "./pdfTemplates/createDefaultTemplatesTask.js";

/**
 * @file The invoice app process: the e-invoice node (ZUGFeRD / XRechnung), the payment QR code node
 * and the tasks that create the invoice PDF template in English or in German.
 */

export interface IConfiguration {
}

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// next to this source and read from the working directory at startup.
const app = new HerpApp<IConfiguration>();

// Nodes must exist before the first request: fastify freezes routing once it serves.
registerEInvoiceNode(app);
registerPaymentQrNode(app);
// The new version of a changed template is named after the app version that brings it.
registerCreateDefaultTemplatesTask(app, app.connector.content, app.manifest.version);
registerCreateGermanTemplatesTask(app, app.connector.content, app.manifest.version);

try {
    await app.app.start();
} catch (error) {
    console.error("invoice app failed to start", error);
    process.exit(1);
}
