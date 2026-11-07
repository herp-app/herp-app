import type { IAppTaskResponse } from "herp-types";
import type { HerpMailSource, IMailRecord } from "../mails/herpSource.js";
import type { IParsedMail } from "./parseMail.js";
import { runInTenant } from "herp-connect";
import { storedText } from "./ingest.js";

/**
 * @file The task "Read missing mail texts": the mails stored without a text — html mails that came
 * with an attachment or an inline picture, stored before the app read the text of their html — are
 * read once more from their mail server, and the text a mail record keeps is written (its own
 * part, as on receiving). Mails that have a text are not touched; a mail whose server copy holds
 * no text either (a picture alone) stays as it is, and so does one the server no longer has. The
 * conversation summaries follow by themselves: a written mail is a mail event.
 */

/** How a run of "Read missing mail texts" stands. */
export interface ITextReloadStatus {
    running: boolean;
    startedAt?: string;
    finishedAt?: string;
    /** Mails found without a text. */
    mails: number;
    /** Mails whose text was written. */
    filled: number;
    /** Mails read whose server copy has no text either. */
    empty: number;
    /** Mails that could not be read or written. */
    failed: number;
    /** Why the run ended early or failed. */
    error?: string;
}

export interface ITextReloadDeps {
    source: Pick<HerpMailSource, "tenants" | "mailsWithoutText" | "updateMail">;
    /** Reads a stored mail from its server, in the tenant named (MailAttachments.read). */
    read: (mail: string, tenant?: string) => Promise<IParsedMail>;
    /** Mails read at once. Default 2 — a mailbox gives reads two sessions at most anyway. */
    concurrency?: number;
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** The task's answer: done once no run is under way, with the share of the mails done. */
export function textReloadResponse(status: ITextReloadStatus): IAppTaskResponse<ITextReloadStatus> {
    const done = status.filled + status.empty + status.failed;
    const percentage = status.running && status.mails > 0 ? (done / status.mails) * 100 : undefined;
    return { done: !status.running, data: status, ...(percentage !== undefined ? { percentage } : {}) };
}

export class MailTextReload {

    private _run?: ITextReloadStatus;
    private _walk?: Promise<void>;
    /** Set by stop(): a run ends at the next mail. */
    private _closed = false;

    constructor(private readonly _deps: ITextReloadDeps) {}

    /** Starts a run over the mails of every tenant, unless one is under way. */
    public start(): ITextReloadStatus {
        if (this._run?.running) return this.status();
        const run: ITextReloadStatus = { running: true, startedAt: new Date().toISOString(), mails: 0, filled: 0, empty: 0, failed: 0 };
        this._run = run;
        this._walk = this._walkAll(run)
            .catch((error: unknown) => {
                run.error = messageOf(error);
                console.warn(`[email] Reading the missing mail texts failed: ${run.error}`);
            })
            .finally(() => {
                run.running = false;
                run.finishedAt = new Date().toISOString();
            });
        return this.status();
    }

    /** How the last run stands. */
    public status(): ITextReloadStatus {
        return this._run ? { ...this._run } : { running: false, mails: 0, filled: 0, empty: 0, failed: 0 };
    }

    public async stop(): Promise<void> {
        this._closed = true;
        await this._walk?.catch(() => undefined);
    }


    /** Lists the mails without a text of every tenant first — each written one leaves the filter — then reads them a few at a time. */
    private async _walkAll(run: ITextReloadStatus): Promise<void> {
        const tenants = await this._deps.source.tenants();
        const work: Array<{ mail: IMailRecord; tenant?: string }> = [];
        for (const tenant of tenants.length > 0 ? tenants : [null]) {
            if (this._closed) return;
            for (const mail of await this._deps.source.mailsWithoutText(tenant)) work.push({ mail, tenant: tenant ?? undefined });
        }
        run.mails = work.length;
        let next = 0;
        const worker = async (): Promise<void> => {
            while (!this._closed) {
                const item = work[next++];
                if (!item) return;
                try {
                    const outcome = await runInTenant(item.tenant, () => this._fill(item.mail.hid, item.tenant));
                    run[outcome]++;
                } catch (error) {
                    run.failed++;
                    console.warn(`[email] The text of the mail ${item.mail.hid} could not be read: ${messageOf(error)}`);
                }
            }
        };
        await Promise.all(Array.from({ length: Math.max(1, this._deps.concurrency ?? 2) }, () => worker()));
        if (this._closed && next < work.length) run.error = "The app stopped before every mail was read";
    }

    private async _fill(mail: string, tenant?: string): Promise<"filled" | "empty"> {
        const text = storedText((await this._deps.read(mail, tenant)).text);
        if (!text) return "empty";
        await this._deps.source.updateMail(mail, { mailText: text });
        return "filled";
    }
}
