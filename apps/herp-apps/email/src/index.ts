import type { IEventSocket } from "./receive/receiveService.js";
import type { IMailboxStatus } from "./receive/mailboxWatcher.js";
import { readFileSync } from "node:fs";
import HerpApp from "herp-app";
import { HerpMailSource } from "./mails/herpSource.js";
import { MailService, smtpTransport } from "./mails/mailService.js";
import { MailAttachments } from "./attachments/mailAttachments.js";
import { imapConnector } from "./imap/imapSession.js";
import { MailIngest } from "./receive/ingest.js";
import { ReceiveService } from "./receive/receiveService.js";
import { herpSystemLog } from "./receive/systemLog.js";
import { registerSendMailNode } from "./nodes/sendMailNode.js";
import { registerMailAttachmentsNode } from "./nodes/mailAttachmentsNode.js";
import { registerPreviewRoutes } from "./routes/previewRoutes.js";
import { registerAttachmentRoutes } from "./routes/attachmentRoutes.js";

/**
 * @file Entry of the E-Mail app: wires sending (SMTP of the send accounts, the
 * copy into the Sent folder) and receiving (one IMAP watcher per mailbox) to
 * herp, registers the nodes, the preview and attachment routes and the task
 * "Fetch new mail", serves the widget bundle and starts the app.
 */

export interface IConfiguration {
    /**
     * A PEM file of the certificate authority the mail servers' certificates come from — a company
     * server behind its own CA. Read once at startup; certificate checks stay on either way.
     */
    caFile?: string;
    receive?: {
        /** Off stops every watcher of this process — sending still works. Default on. */
        enabled?: boolean;
        /** How far back a folder seen for the first time is read, in days. Default 30; 0 starts with the next mail. */
        initialDays?: number;
        /** How often the Sent folders are read, in minutes. Default 5. */
        sentIntervalMinutes?: number;
    };
}

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// next to this source and read from the working directory at startup.
const app = new HerpApp<IConfiguration>();

const settings = app.configuration.get().app;
const ca = settings.caFile ? readFileSync(settings.caFile, "utf8") : undefined;
const source = new HerpMailSource(app.connector.content, app.connector.rest);
const connect = imapConnector(ca);
const mails = new MailService(source, smtpTransport, ca);
const attachments = new MailAttachments(source, connect);

const receive = new ReceiveService({
    source,
    ingest: new MailIngest(source),
    connect,
    log: herpSystemLog(app.connector.rest),
    options: {
        initialDays: settings.receive?.initialDays ?? 30,
        sentIntervalMs: (settings.receive?.sentIntervalMinutes ?? 5) * 60_000,
    },
    // The content events of the mailbox records: a mailbox switched on, changed or removed.
    events: (): IEventSocket => {
        const socket = app.connector.websocket.connect("/events/content/email/mailbox");
        return {
            on: (event: "log" | "connect", listener: (...args: never[]) => void) => socket.on(event, listener),
            disconnect: () => socket.disconnect(),
        } as IEventSocket;
    },
});

// Routes and nodes must exist before the first request: fastify freezes routing once it serves.
registerSendMailNode(app, mails);
registerMailAttachmentsNode(app, attachments);
app.routes((fastify) => {
    registerPreviewRoutes(fastify, mails);
    registerAttachmentRoutes(fastify, attachments);
});

const fetchTask = app.task<IMailboxStatus[]>({
    name: "fetchMail",
    title: "Fetch new mail",
    path: "/tasks/fetch-mail",
});
fetchTask.onStart(async () => ({ done: true, data: await receive.fetchNow() }));
fetchTask.onStatus(async () => ({ done: true, data: receive.status() }));

if (settings.receive?.enabled !== false) {
    // Once the app has its credentials: right away when installed, else after the installation.
    app.onReady(() => receive.start());
}

// A stop from Docker ends the IMAP sessions politely; the last sync state is already written.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
        void receive.stop().finally(() => process.exit(0));
    });
}

try {
    // The widget bundle (build/ui/widgets/widgets.js), reached by the web app through the core's
    // app proxy as /apps/email-herp-app/ui/widgets/widgets.js.
    await app.static({ root: "build/ui/widgets" });
    await app.app.start();
} catch (error) {
    console.error("email app failed to start", error);
    process.exit(1);
}
