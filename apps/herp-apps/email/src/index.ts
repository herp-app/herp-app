import { readFileSync } from "node:fs";
import HerpApp from "herp-app";
import { HerpMailSource } from "./mails/herpSource.js";
import { MailService, smtpTransport } from "./mails/mailService.js";
import { registerSendMailNode } from "./nodes/sendMailNode.js";
import { registerPreviewRoutes } from "./routes/previewRoutes.js";

/**
 * @file Entry of the E-Mail app: wires the mail service to herp and SMTP,
 * registers the sendMail node and the preview route, serves the widget bundle
 * and starts the app.
 */

export interface IConfiguration {
    /**
     * A PEM file of the certificate authority the mail server's certificate comes from — a company
     * server behind its own CA. Read once at startup; certificate checks stay on either way.
     */
    smtpCaFile?: string;
}

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// next to this source and read from the working directory at startup.
const app = new HerpApp<IConfiguration>();

const settings = app.configuration.get().app;
const ca = settings.smtpCaFile ? readFileSync(settings.smtpCaFile, "utf8") : undefined;
const mails = new MailService(new HerpMailSource(app.connector.content, app.connector.rest), smtpTransport, ca);

// Routes and nodes must exist before the first request: fastify freezes routing once it serves.
registerSendMailNode(app, mails);
app.routes((fastify) => registerPreviewRoutes(fastify, mails));

try {
    // The widget bundle (build/ui/widgets/widgets.js), reached by the web app through the core's
    // app proxy as /apps/email-herp-app/ui/widgets/widgets.js.
    await app.static({ root: "build/ui/widgets" });
    await app.app.start();
} catch (error) {
    console.error("email app failed to start", error);
    process.exit(1);
}
