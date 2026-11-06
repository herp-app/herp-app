import type { IEventSocket } from "./receive/receiveService.js";
import type { IMailboxStatus } from "./receive/mailboxWatcher.js";
import type { IRecomputeStatus } from "./threads/threadSummaryService.js";
import type { ITextReloadStatus } from "./receive/textReload.js";
import { readFileSync } from "node:fs";
import HerpApp from "herp-app";
import { HerpMailSource } from "./mails/herpSource.js";
import { MailService, smtpTransport } from "./mails/mailService.js";
import { MailAttachments } from "./attachments/mailAttachments.js";
import { imapConnector } from "./imap/imapSession.js";
import { MailIngest } from "./receive/ingest.js";
import { ReceiveService } from "./receive/receiveService.js";
import { herpSystemLog } from "./receive/systemLog.js";
import { MailTextReload, textReloadResponse } from "./receive/textReload.js";
import { ThreadSummaries } from "./threads/threadSummary.js";
import { ThreadSummaryService, recomputeResponse } from "./threads/threadSummaryService.js";
import { registerSendMailNode } from "./nodes/sendMailNode.js";
import { registerMailAttachmentsNode } from "./nodes/mailAttachmentsNode.js";
import { registerPrepareReplyNode } from "./nodes/prepareReplyNode.js";
import { registerPreviewRoutes } from "./routes/previewRoutes.js";
import { registerAttachmentRoutes } from "./routes/attachmentRoutes.js";
import { registerBodyRoutes } from "./routes/bodyRoutes.js";
import { MailBodies } from "./bodies/mailBodies.js";

/**
 * @file Entry of the E-Mail app: wires sending (SMTP of the send accounts, the
 * copy into the Sent folder) and receiving (one IMAP watcher per mailbox) to
 * herp, keeps the conversation summaries in line with the mails, registers
 * the nodes, the preview, attachment and mail body routes and the tasks
 * "Fetch new mail", "Recompute conversations" and "Read missing mail texts",
 * serves the widget bundle and starts the app.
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
const connect = imapConnector(source, ca);
const mails = new MailService(source, smtpTransport, ca);
const attachments = new MailAttachments(source, connect);
const bodies = new MailBodies(source, (mail, tenant, onAttachment) => attachments.read(mail, tenant, onAttachment));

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
registerPrepareReplyNode(app, source);
app.routes((fastify) => {
    registerPreviewRoutes(fastify, mails);
    registerAttachmentRoutes(fastify, attachments);
    registerBodyRoutes(fastify, bodies);
});

const fetchTask = app.task<IMailboxStatus[]>({
    name: "fetchMail",
    title: "Fetch new mail",
    path: "/tasks/fetch-mail",
});
fetchTask.onStart(async () => ({ done: true, data: await receive.fetchNow() }));
fetchTask.onStatus(async () => ({ done: true, data: receive.status() }));

const threads = new ThreadSummaryService({
    summaries: new ThreadSummaries(app.connector.content),
    log: herpSystemLog(app.connector.rest),
    // The content events of the mail records: a mail stored, moved to another conversation or removed.
    events: (): IEventSocket => {
        const socket = app.connector.websocket.connect("/events/content/email/mail");
        return {
            on: (event: "log" | "connect", listener: (...args: never[]) => void) => socket.on(event, listener),
            disconnect: () => socket.disconnect(),
        } as IEventSocket;
    },
});

// Runs in the background: the core asks for the status until it is done.
const recomputeTask = app.task<IRecomputeStatus>({
    name: "recomputeThreads",
    title: "Recompute conversations",
    path: "/tasks/recompute-threads",
});
recomputeTask.onStart(async () => recomputeResponse(threads.recomputeAll()));
recomputeTask.onStatus(async () => recomputeResponse(threads.status()));

// Runs in the background like the recompute: the mails without a text, read once more from their server.
const textReload = new MailTextReload({ source, read: (mail, tenant) => attachments.read(mail, tenant) });
const textReloadTask = app.task<ITextReloadStatus>({
    name: "readMissingTexts",
    title: "Read missing mail texts",
    path: "/tasks/read-missing-texts",
});
textReloadTask.onStart(async () => textReloadResponse(textReload.start()));
textReloadTask.onStatus(async () => textReloadResponse(textReload.status()));

if (settings.receive?.enabled !== false) {
    // Once the app has its credentials: right away when installed, else after the installation.
    app.onReady(() => receive.start());
}
// The summaries follow the mails whether this process receives or not: sending writes mails too.
app.onReady(() => threads.start());

// A stop from Docker ends the IMAP sessions politely; the last sync state is already written.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
        void Promise.allSettled([receive.stop(), threads.stop(), textReload.stop()]).finally(() => process.exit(0));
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
