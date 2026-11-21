import type { HerpMailSource, IMailbox } from "../mails/herpSource.js";
import type { IMailboxStatus, IWatcherDeps } from "./mailboxWatcher.js";
import { MailboxWatcher, connectionOf } from "./mailboxWatcher.js";
import { MailTagVocabulary } from "./tagVocabulary.js";

/**
 * @file Keeps one watcher per receiving mailbox. At the start it reads every
 * tenant's mailboxes; afterwards it follows the mailbox records through the
 * content events of herp's `/events` socket — no polling. A change that
 * touches the connection restarts that mailbox's watcher, anything else (the
 * app's own sync writes among them) only hands it the new record. The bus
 * keeps nothing for a listener that was away, so a reconnect of the socket
 * reads the mailboxes again, and so does the task "Fetch new mail". The
 * watchers share one memory of the tags' vocabulary: it belongs to no tenant.
 */

/** The content event of a mailbox record, as the socket delivers it. */
interface IMailboxEvent {
    action?: unknown;
    payload?: { content?: unknown; data?: unknown };
}

/** The socket the service listens on (socket.io in the app, a fake in the specs). */
export interface IEventSocket {
    on(event: "log", listener: (entry: IMailboxEvent) => void): unknown;
    on(event: "connect", listener: () => void): unknown;
    disconnect(): unknown;
}

export interface IReceiveDeps extends IWatcherDeps {
    source: HerpMailSource;
    /** Opens the socket of the mailbox events. */
    events: () => IEventSocket;
}

/** Pauses before the first read of the mailboxes is tried again. */
const FIRST_READ_RETRY = [10_000, 30_000, 60_000, 300_000];

function tenantOfEvent(entry: IMailboxEvent): string | undefined {
    const data = entry.payload?.data;
    const tenant = data && typeof data === "object" ? (data as { tenant?: unknown }).tenant : undefined;
    return typeof tenant === "string" && tenant.length > 0 ? tenant : undefined;
}

/** Whether a mailbox record asks to be watched. */
function receives(mailbox: IMailbox | undefined): mailbox is IMailbox {
    return mailbox !== undefined && mailbox.active && mailbox.receive && mailbox.imap !== undefined && mailbox.address.length > 0;
}

export class ReceiveService {

    private readonly _watchers = new Map<string, MailboxWatcher>();
    private _socket?: IEventSocket;
    private _retry?: NodeJS.Timeout;
    private _running = false;
    /** Serializes the changes, so an event and a re-read never start one mailbox twice. */
    private _queue: Promise<void> = Promise.resolve();

    private readonly _deps: IReceiveDeps;

    constructor(deps: IReceiveDeps) {
        this._deps = { ...deps, tags: deps.tags ?? new MailTagVocabulary(deps.source, deps.log) };
    }

    public async start(): Promise<void> {
        if (this._running) return;
        this._running = true;
        const socket = this._deps.events();
        this._socket = socket;
        let connectedBefore = false;
        socket.on("connect", () => {
            // The first connect follows the read below; a later one means events may have been missed.
            if (connectedBefore) this._refreshQuietly();
            connectedBefore = true;
        });
        socket.on("log", (entry) => {
            this._onEvent(entry).catch((error: unknown) => {
                // The watcher keeps running as it was; the next event or "Fetch new mail" brings it in line.
                console.warn(`[email] A mailbox change could not be followed: ${error instanceof Error ? error.message : String(error)}`);
            });
        });
        await this._firstRead(0);
    }

    public async stop(): Promise<void> {
        this._running = false;
        if (this._retry) clearTimeout(this._retry);
        this._socket?.disconnect();
        await this._serial(async () => {
            await Promise.all([...this._watchers.values()].map((watcher) => watcher.stop()));
            this._watchers.clear();
        });
    }

    /** Reads every tenant's receiving mailboxes and brings the watchers in line. */
    public refresh(): Promise<void> {
        return this._serial(async () => {
            if (!this._running) return;
            const tenants = await this._deps.source.tenants();
            const wanted = new Map<string, IMailbox>();
            for (const tenant of tenants.length > 0 ? tenants : [null]) {
                for (const mailbox of await this._deps.source.receivingMailboxes(tenant)) {
                    wanted.set(mailbox.hid, { ...mailbox, tenant: mailbox.tenant ?? tenant ?? undefined });
                }
            }
            for (const [hid, watcher] of this._watchers) {
                if (!wanted.has(hid)) await this._stopWatcher(hid, watcher);
            }
            for (const mailbox of wanted.values()) await this._apply(mailbox);
        });
    }

    /** "Fetch new mail": the mailboxes read again, every folder read now, and how each one stands. */
    public async fetchNow(): Promise<IMailboxStatus[]> {
        await this.refresh();
        await Promise.all([...this._watchers.values()].map((watcher) => watcher.syncNow()));
        return this.status();
    }

    public status(): IMailboxStatus[] {
        return [...this._watchers.values()].map((watcher) => watcher.status());
    }


    /**
     * The first read of the mailboxes. Should herp not answer yet (the app starts with the core), it
     * is tried again after a growing pause — a start that failed would otherwise watch nothing until
     * somebody runs the task.
     */
    private async _firstRead(attempt: number): Promise<void> {
        try {
            await this.refresh();
        } catch (error) {
            const delay = FIRST_READ_RETRY[Math.min(attempt, FIRST_READ_RETRY.length - 1)] ?? 300_000;
            console.warn(`[email] Reading the mailboxes failed, again in ${delay / 1000} s: ${error instanceof Error ? error.message : String(error)}`);
            if (this._running) this._retry = setTimeout(() => { void this._firstRead(attempt + 1); }, delay);
        }
    }

    private _refreshQuietly(): void {
        this.refresh().catch((error: unknown) => {
            console.warn(`[email] Reading the mailboxes again failed: ${error instanceof Error ? error.message : String(error)}`);
        });
    }

    private async _onEvent(entry: IMailboxEvent): Promise<void> {
        const hid = typeof entry.payload?.content === "string" ? entry.payload.content : undefined;
        if (!hid || !this._running) return;
        const tenant = tenantOfEvent(entry);
        await this._serial(async () => {
            if (entry.action === "delete") {
                const watcher = this._watchers.get(hid);
                if (watcher) await this._stopWatcher(hid, watcher);
                return;
            }
            const mailbox = await this._deps.source.mailboxByHid(hid, tenant);
            if (receives(mailbox)) {
                await this._apply({ ...mailbox, tenant: mailbox.tenant ?? tenant });
                return;
            }
            const watcher = this._watchers.get(hid);
            if (watcher) await this._stopWatcher(hid, watcher);
        });
    }

    /** Starts a mailbox's watcher, restarts it when its connection changed, else hands it the record. */
    private async _apply(mailbox: IMailbox): Promise<void> {
        const watcher = this._watchers.get(mailbox.hid);
        if (watcher && connectionOf(watcher.mailbox) === connectionOf(mailbox)) {
            watcher.update(mailbox);
            return;
        }
        if (watcher) await this._stopWatcher(mailbox.hid, watcher);
        const started = new MailboxWatcher(mailbox, this._deps);
        this._watchers.set(mailbox.hid, started);
        started.start();
    }

    private async _stopWatcher(hid: string, watcher: MailboxWatcher): Promise<void> {
        this._watchers.delete(hid);
        await watcher.stop();
    }

    /** Runs one change after the other; a failed one is the caller's to report and does not hold up the next. */
    private _serial(work: () => Promise<void>): Promise<void> {
        const next = this._queue.then(work, work);
        this._queue = next.catch(() => undefined);
        return next;
    }
}
