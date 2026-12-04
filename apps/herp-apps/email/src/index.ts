import type { IEventSocket } from "./receive/receiveService.js";
import type { IMailboxStatus } from "./receive/mailboxWatcher.js";
import type { IRecomputeStatus } from "./threads/threadSummaryService.js";
import type { ITextReloadStatus } from "./receive/textReload.js";
import type { ICleanupStatus } from "./cleanup/conversationCleanup.js";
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
import { ConversationCleanup, cleanupResponse } from "./cleanup/conversationCleanup.js";
import { mailTemplate } from "./template/documentType.js";

/**
 * @file Entry of the E-Mail app: wires sending (SMTP of the send accounts, the
 * copy into the Sent folder) and receiving (one IMAP watcher per mailbox) to
 * herp, keeps the conversation summaries in line with the mails, registers
 * the nodes, the document type of a mail template (the blocks the renderer
 * draws), the preview, attachment and mail body routes and the tasks
 * "Fetch new mail", "Recompute conversations", "Read missing mail texts" and
 * "Clean up old conversations" (also once a day by itself when the setting
 * cleanup.automatic is on), serves the widget bundle and starts the app.
 * The cleanup and the stores of received mails share one queue per tenant.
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
    cleanup?: {
        /**
         * A conversation nobody took up (no links, not assigned, no assignees, no category) is removed
         * when its last mail is older than this, in days. Default 90. Never less than the import
         * window (receive.initialDays) plus one day: a mail removed inside it could be imported again.
         */
        olderThanDays?: number;
        /** On runs the cleanup once a day by itself; off leaves it to the task. Default off. */
        automatic?: boolean;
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

const initialDays = settings.receive?.initialDays ?? 30;
const ingest = new MailIngest(source);
const receive = new ReceiveService({
    source,
    ingest,
    connect,
    log: herpSystemLog(app.connector.rest),
    options: {
        initialDays,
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

// What the mail renderer draws, for the core: it travels with the registration at start.
app.documentType(mailTemplate);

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

// Runs in the background like the recompute. It removes (soft-deletes) records, so the core asks first.
const cleanup = new ConversationCleanup({
    content: app.connector.content,
    tenants: () => source.tenants(),
    log: herpSystemLog(app.connector.rest),
    olderThanDays: settings.cleanup?.olderThanDays,
    initialDays,
    // Each conversation is checked and removed in the tenant's queue of the stores: no mail joins or leaves it meanwhile.
    serialize: (work) => ingest.exclusive(work),
});
const cleanupTask = app.task<ICleanupStatus>({
    name: "cleanUpConversations",
    title: "Clean up old conversations",
    path: "/tasks/clean-up-conversations",
    confirmDialogTitle: "Clean up old conversations?",
    confirmDialogText: `Removes the conversations whose last mail is older than ${cleanup.olderThanDays} days (and that came into herp before that) and that nobody took up: no linked records, not assigned, no assignees and no category. Their mails are removed with them.`,
    confirmDialogButtonText: "Clean up",
});
cleanupTask.onStart(async () => cleanupResponse(cleanup.start()));
cleanupTask.onStatus(async () => cleanupResponse(cleanup.status()));

if (settings.receive?.enabled !== false) {
    // Once the app has its credentials: right away when installed, else after the installation.
    app.onReady(() => receive.start());
}
// The summaries follow the mails whether this process receives or not: sending writes mails too.
app.onReady(() => threads.start());
if (settings.cleanup?.automatic === true) {
    // The first run some minutes after the start, then once a day.
    app.onReady(() => cleanup.schedule());
}

// A stop from Docker ends the IMAP sessions politely; the last sync state is already written.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
        void Promise.allSettled([receive.stop(), threads.stop(), textReload.stop(), cleanup.stop()]).finally(() => process.exit(0));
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
