import type { IMailRecord } from "./herpSource.js";
import { normalizeSubject } from "./headers.js";

/**
 * @file Who a reply goes to and what it is called — pure rules, the same for
 * every installation. An answer to a mail that came in goes to where its
 * sender wants answers (Reply-To, else From), and everyone else it went to is
 * copied; an answer to a mail we sent goes to its recipients again. Our own
 * addresses (every active mailbox of the tenant) never get the reply.
 *
 * The lists are bare addresses, comma-separated, as `parseRecipients` reads
 * them: a display name could carry a comma of its own ("Muster, Max <a@b>")
 * and split one recipient into two.
 */

/** What the rules read of the answered mail. */
export type IAnsweredMail = Pick<IMailRecord, "direction" | "from" | "replyTo" | "to" | "cc" | "subject">;

export interface IReplyRecipients {
    to: string[];
    cc: string[];
}

/** One bare address a mail can go to — nothing a display name or a second address could hide in. */
const BARE_ADDRESS = /^[^\s@<>",;()]+@[^\s@<>",;()]+$/;

/** Lower-cased, without the entries that are no address and without `skip`, each once, in order. */
function cleaned(addresses: Array<string | undefined>, skip: Set<string>): string[] {
    const kept: string[] = [];
    for (const entry of addresses) {
        const address = (entry ?? "").trim().toLowerCase();
        if (!BARE_ADDRESS.test(address) || skip.has(address) || kept.includes(address)) continue;
        kept.push(address);
    }
    return kept;
}

/**
 * The recipients of an answer to `mail`. One that came in goes to its Reply-To, else to its sender,
 * with its other recipients in copy; one we sent goes to its recipients again, its copies in copy.
 * Our own addresses are left out — of an incoming mail's To only where they would be copied.
 */
export function replyRecipients(mail: IAnsweredMail, own: string[]): IReplyRecipients {
    const ours = new Set(own.map((address) => address.trim().toLowerCase()));
    if (mail.direction === "out") {
        const to = cleaned(mail.to, ours);
        return { to, cc: cleaned(mail.cc, new Set([...ours, ...to])) };
    }
    const to = cleaned(mail.replyTo.length > 0 ? mail.replyTo : [mail.from], new Set());
    return { to, cc: cleaned([...mail.to, ...mail.cc], new Set([...ours, ...to])) };
}

/** The subject of an answer: "Re: " and the subject without the answer and forward markers it collected. */
export function replySubject(subject: string | undefined): string {
    return `Re: ${normalizeSubject(subject ?? "")}`;
}

/** A list of addresses as a recipients input: "a@b, c@d" ("" for none). */
export function addressList(addresses: string[]): string {
    return addresses.join(", ");
}
