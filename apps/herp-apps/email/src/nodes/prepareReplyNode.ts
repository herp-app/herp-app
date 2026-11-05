import type { IAppNodeConfiguration, IField } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { HerpMailSource, IMailbox } from "../mails/herpSource.js";
import { addressList, replyRecipients, replySubject } from "../mails/reply.js";
import { readParent } from "./sendMailNode.js";

/**
 * @file The workflow node "Prepare reply": reads a mail and hands on what an
 * answer to it needs — the recipients, the subject, the mailbox it goes out
 * from and the mail it answers — for a reply form to show and "Send e-mail" to
 * take. The mail is read with the app's rights in the job's tenant, so a
 * workflow needs no read rights on mails or mailboxes. Nothing of the mailbox
 * beyond its key and sender line reaches the job: its login stays here.
 */

const BUNDLE = "Bundle.6adbdc445f549b792fddbfa1";

export const NODE_NAME = "prepareReply";

export interface IPrepareReplyInputs {
    /** The mail answered: its hid or the populated record. */
    mail?: unknown;
}

export interface IPrepareReplyOutputs extends Record<string, unknown> {
    /** Bare addresses, comma-separated. */
    to: string;
    /** Bare addresses, comma-separated; "" for none. */
    cc: string;
    subject: string;
    /** Machine name of the mailbox the answered mail belongs to — sendMail's `mailboxKey`. */
    mailboxKey: string;
    /** "Sender name <address>" of that mailbox, to show; sendMail takes the sender from the mailbox. */
    from: string;
    /** The answered mail's hid — sendMail's `parent`. */
    parent: string;
}

/** The slices of the app this node needs (mockable in specs). */
export interface IPrepareReplyHost {
    node<TInputs, TOutputs extends Record<string, unknown>, TConfig>(
        configuration: IAppNodeConfiguration,
    ): HerpAppNode<TInputs, TOutputs, TConfig>;
}

const field = (name: string, fieldType: string, label: string, optional = false, extra: Partial<IField> = {}): IField => ({
    _hid: `workflowNodeField.${name}`,
    type: "field", bundle: BUNDLE, name, fieldType, label, optional, ...extra,
} as IField);

/** The sender line a reply form shows. */
export function senderLine(mailbox: IMailbox): string {
    return mailbox.senderName ? `${mailbox.senderName} <${mailbox.address}>` : mailbox.address;
}

/**
 * Workflow node "prepareReply". Synchronous: two reads and a list, well inside the engine's
 * default budget. Fails — before anything is shown or sent — when the mail has no mailbox, or
 * that mailbox could not send the answer (see HerpMailSource.sendingMailboxByHid).
 */
export function registerPrepareReplyNode(host: IPrepareReplyHost, source: HerpMailSource): HerpAppNode<IPrepareReplyInputs, IPrepareReplyOutputs, Record<string, unknown>> {
    const node = host.node<IPrepareReplyInputs, IPrepareReplyOutputs, Record<string, unknown>>({
        name: NODE_NAME,
        label: "Prepare reply",
        description: "Reads a mail and hands on the recipients, the subject and the mailbox of an answer to it, for Send e-mail",
        icon: "reply",
        inputs: {
            mail: field("mail", "unknown", "Mail", false, { description: "The mail to answer: its hid or the record" }),
        },
        outputs: {
            to: field("to", "string", "To", false, { description: "Addresses, comma-separated" }),
            cc: field("cc", "string", "Cc", true, { description: "Addresses, comma-separated; empty for none" }),
            subject: field("subject", "string", "Subject"),
            mailboxKey: field("mailboxKey", "string", "Mailbox key", false, { description: "The mailbox the answered mail belongs to — the input of Send e-mail" }),
            from: field("from", "string", "From", false, { description: "Sender name and address of that mailbox, to show" }),
            parent: field("parent", "string", "Answers mail", false, { description: "The answered mail — the parent input of Send e-mail" }),
        },
    });

    node.onExecute(async (request) => {
        const hid = readParent(request.inputs.mail);
        if (!hid) throw new Error(`Node "${NODE_NAME}": a mail is required`);
        const mail = await source.mail(hid, request.tenant);
        if (!mail.mailbox) throw new Error(`The mail ${hid} belongs to no mailbox; an answer is sent from the mailbox of the mail`);
        const mailbox = await source.sendingMailboxByHid(mail.mailbox, request.tenant);
        const { to, cc } = replyRecipients(mail, await source.ownAddresses(request.tenant));
        return {
            outputs: {
                to: addressList(to),
                cc: addressList(cc),
                subject: replySubject(mail.subject),
                mailboxKey: mailbox.key,
                from: senderLine(mailbox),
                parent: mail.hid,
            },
        };
    });

    return node;
}
