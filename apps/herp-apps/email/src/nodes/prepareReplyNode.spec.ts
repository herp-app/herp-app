import { describe, expect, it } from "@jest/globals";
import type { IAppNodeConfiguration } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { IPrepareReplyInputs, IPrepareReplyOutputs } from "./prepareReplyNode.js";
import { HerpMailSource } from "../mails/herpSource.js";
import { registerPrepareReplyNode } from "./prepareReplyNode.js";
import { FakeHerp } from "../testing/fakeHerp.js";

/**
 * @file Specs of the prepareReply node against an in-memory herp: the outputs
 * of an answer to an incoming and to a sent mail (Reply-To, copies, our own
 * addresses left out, one "Re:"), a mail read by hid or as a record in the
 * job's tenant, and the refusals — no mail, no mailbox, a mailbox of another
 * tenant, inactive, without an address or a send account. Nothing of the
 * mailbox's or the send account's record reaches the outputs.
 */

type Handler = Parameters<HerpAppNode<IPrepareReplyInputs, IPrepareReplyOutputs, Record<string, unknown>>["onExecute"]>[0];
type Request = Parameters<Handler>[0];

const TENANT = "Content__system__tenants.6adbdd2b3c4f5a6b7c8d9e0f";
const OTHER = "Content__system__tenants.6adbdd2b3c4f5a6b7c8d9e10";

function setup(mailbox: Record<string, unknown> = {}) {
    const herp = new FakeHerp();
    herp.add("tenants", { name: "Default" }, "default", "system");
    herp.add("tenants", { name: "Second" }, "default", "system");
    const account = herp.add("sendAccount", {
        sendAccountName: "Company server", sendAccountHost: "mail.his", sendAccountUser: "verkauf", sendAccountPassword: "smtp-geheim",
    });
    const sales = herp.add("mailbox", {
        mailboxKey: "sales", mailboxActive: true, mailboxAddress: "Verkauf@his-print.de", mailboxSenderName: "HIS Verkauf",
        mailboxSendAccount: account, mailboxImapHost: "imap.his", mailboxUser: "verkauf", mailboxPassword: "imap-geheim", tenant: TENANT,
        ...mailbox,
    }, TENANT);
    herp.add("mailbox", { mailboxKey: "office", mailboxActive: true, mailboxAddress: "info@his-print.de", tenant: TENANT }, TENANT);
    const thread = herp.add("mailThread", { threadSubject: "Anfrage Flyer" }, TENANT);
    const incoming = herp.add("mail", {
        mailMessageId: "<b@kunde.example>", mailDirection: "in", mailMailbox: sales, mailThread: thread, mailSubject: "AW: Anfrage Flyer",
        mailFrom: "max@kunde.example", mailFromName: "Max Muster", mailReplyTo: [],
        mailTo: ["verkauf@his-print.de", "einkauf@kunde.example"], mailCc: ["info@his-print.de", "chef@kunde.example"],
    }, TENANT);
    const outgoing = herp.add("mail", {
        mailMessageId: "<c@his-print.de>", mailDirection: "out", mailMailbox: sales, mailThread: thread, mailSubject: "Ihr Angebot A-1",
        mailFrom: "verkauf@his-print.de", mailTo: ["max@kunde.example", "verkauf@his-print.de"], mailCc: ["chef@kunde.example", "max@kunde.example"],
    }, TENANT);

    let handler: Handler | undefined;
    const host = {
        node: <TInputs, TOutputs extends Record<string, unknown>, TConfig>(_configuration: IAppNodeConfiguration) =>
            ({ onExecute: (callback: Handler) => { handler = callback; } }) as unknown as HerpAppNode<TInputs, TOutputs, TConfig>,
    };
    registerPrepareReplyNode(host, new HerpMailSource(herp.content, herp.rest));
    const run = (inputs: IPrepareReplyInputs, tenant: string | undefined = TENANT) => handler!({
        jobId: "job-1", nodeId: "prepare", idempotencyKey: "job-1:prepare", callback: { jobId: "job-1", token: "t" },
        config: {}, inputs, tenant,
    } as Request);
    return { herp, sales, incoming, outgoing, run };
}

describe("prepareReply node", () => {

    it("answers an incoming mail to its sender, copies the others, and hands on exactly what Send e-mail needs", async () => {
        const { incoming, run } = setup();

        const result = await run({ mail: incoming });

        // The whole result: no field of the mailbox or its send account travels on.
        expect(result).toEqual({
            outputs: {
                to: "max@kunde.example",
                cc: "einkauf@kunde.example, chef@kunde.example",
                subject: "Re: Anfrage Flyer",
                mailboxKey: "sales",
                from: "HIS Verkauf <verkauf@his-print.de>",
                parent: incoming,
            },
        });
        expect(JSON.stringify(result)).not.toMatch(/geheim|mail\.his|imap\.his|Company server/);
    });

    it("answers to the Reply-To of an incoming mail", async () => {
        const { herp, incoming, run } = setup();
        herp.get(incoming)!.mailReplyTo = ["einkauf@kunde.example"];

        const result = await run({ mail: { _hid: incoming, mailSubject: "ignored, read again" } });

        expect(result).toEqual({ outputs: expect.objectContaining({ to: "einkauf@kunde.example", cc: "chef@kunde.example", subject: "Re: Anfrage Flyer" }) });
    });

    it("answers a mail we sent to its recipients again, without our own addresses", async () => {
        const { outgoing, run } = setup();

        const result = await run({ mail: outgoing });

        expect(result).toEqual({ outputs: expect.objectContaining({ to: "max@kunde.example", cc: "chef@kunde.example", subject: "Re: Ihr Angebot A-1", parent: outgoing }) });
    });

    it("shows the bare address as sender when the mailbox names no sender", async () => {
        const { incoming, run } = setup({ mailboxSenderName: undefined });

        await expect(run({ mail: incoming })).resolves.toEqual({ outputs: expect.objectContaining({ from: "verkauf@his-print.de" }) });
    });

    it("refuses without a mail, for a mail of no mailbox and for what is no mail", async () => {
        const { herp, incoming, run } = setup();

        await expect(run({})).rejects.toThrow('Node "prepareReply": a mail is required');
        await expect(run({ mail: "Content__system__users.1" })).rejects.toThrow("Content__system__users.1 is no e-mail");
        herp.get(incoming)!.mailMailbox = undefined;
        await expect(run({ mail: incoming })).rejects.toThrow(`The mail ${incoming} belongs to no mailbox`);
    });

    it("reads the mail in the job's tenant only", async () => {
        const { incoming, run } = setup();

        await expect(run({ mail: incoming }, OTHER)).rejects.toThrow(`The e-mail ${incoming} could not be read in this tenant`);
    });

    it("refuses a mailbox of another tenant, an inactive one, one without an address and one without a send account", async () => {
        for (const [mailbox, message] of [
            [{ tenant: OTHER }, 'Mailbox "sales" belongs to another tenant'],
            [{ mailboxActive: false }, 'Mailbox "sales" is inactive'],
            [{ mailboxAddress: "" }, 'Mailbox "sales" has no address'],
            [{ mailboxSendAccount: undefined }, 'Mailbox "sales" has no send account; pick one on the mailbox'],
        ] as const) {
            const { incoming, run } = setup(mailbox);
            const failure = await run({ mail: incoming }).then(() => undefined, (e: unknown) => (e instanceof Error ? e.message : String(e)));
            expect(failure).toBe(message);
        }
    });
});
