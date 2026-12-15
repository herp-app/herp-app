import { describe, expect, it } from "@jest/globals";
import { HerpMailSource, readMailRecord } from "./herpSource.js";
import { FakeHerp } from "../testing/fakeHerp.js";

/**
 * @file Specs of the herp side of answering a mail: the mailbox a reply goes
 * out from (active, an address, a send account, the job's tenant — a mailbox
 * without a tenant is the default tenant's), our own addresses, the stored
 * mail's recipients and Reply-To, and the template lookup that ends at the
 * built-in templates (never for a pinned one). Checking a mailbox reads no
 * password from the secret store.
 */

/** The default tenant is the oldest one; it is created first below. */
const DEFAULT_TENANT = "Content__system__tenants.000000000000000000000001";
const TENANT = "Content__system__tenants.000000000000000000000002";

const PASSWORD = "geheim-smtp";

function setup(mailbox: Record<string, unknown> = {}, store = TENANT) {
    const herp = new FakeHerp();
    expect(herp.add("tenants", { name: "Default" }, "default", "system")).toBe(DEFAULT_TENANT);
    expect(herp.add("tenants", { name: "Second" }, "default", "system")).toBe(TENANT);
    const account = herp.add("sendAccount", { sendAccountName: "Company server", sendAccountHost: "mail.his", sendAccountUser: "verkauf", sendAccountPassword: PASSWORD });
    // As the core hands it out: the record names its tenant.
    const hid = herp.add("mailbox", {
        mailboxKey: "sales", mailboxActive: true, mailboxAddress: "Verkauf@his-print.de", mailboxSenderName: "HIS Verkauf",
        mailboxSendAccount: account, mailboxPassword: "geheim-imap", tenant: store,
        ...mailbox,
    }, store);
    return { herp, account, hid, source: new HerpMailSource(herp.content, herp.rest) };
}

describe("HerpMailSource.sendingMailboxByHid", () => {

    it("hands out the mailbox of the job's tenant that can send", async () => {
        const { hid, source } = setup();

        await expect(source.sendingMailboxByHid(hid, TENANT)).resolves.toMatchObject({ hid, key: "sales", address: "verkauf@his-print.de", senderName: "HIS Verkauf" });
    });

    it("checks the send account without reading a password", async () => {
        const { herp, hid, source } = setup();

        const mailbox = await source.sendingMailboxByHid(hid, TENANT);

        expect(herp.reveals).toEqual([]);
        expect(mailbox.imap?.password).toBeUndefined();
    });

    it("refuses a mailbox of another tenant", async () => {
        const { hid, source } = setup({ tenant: DEFAULT_TENANT });

        await expect(source.sendingMailboxByHid(hid, TENANT)).rejects.toThrow('Mailbox "sales" belongs to another tenant');
    });

    it("takes a mailbox without a tenant for the default tenant's: refused in another tenant, taken in the default one", async () => {
        const other = setup({ tenant: undefined });
        await expect(other.source.sendingMailboxByHid(other.hid, TENANT)).rejects.toThrow('Mailbox "sales" belongs to another tenant');

        const own = setup({ tenant: undefined }, DEFAULT_TENANT);
        await expect(own.source.sendingMailboxByHid(own.hid, DEFAULT_TENANT)).resolves.toMatchObject({ key: "sales" });
    });

    it("takes the default tenant's mailbox in a job without a tenant, which runs in the default tenant", async () => {
        const { hid, source } = setup({ tenant: DEFAULT_TENANT }, "default");

        await expect(source.sendingMailboxByHid(hid, undefined)).resolves.toMatchObject({ key: "sales" });
    });

    it("refuses a mailbox that is gone, inactive, without an address or without a send account — naming it, never its login", async () => {
        const failures: string[] = [];
        const cases: Array<Record<string, unknown>> = [
            { mailboxActive: false },
            { mailboxAddress: " " },
            { mailboxSendAccount: undefined },
            { mailboxSendAccount: "Content__email__sendAccount.gone" },
        ];
        for (const mailbox of cases) {
            const { hid, source } = setup(mailbox);
            failures.push(await source.sendingMailboxByHid(hid, TENANT).then(() => "sent", (e: unknown) => (e instanceof Error ? e.message : String(e))));
        }
        const gone = setup();
        failures.push(await gone.source.sendingMailboxByHid("Content__email__mailbox.gone", TENANT).then(() => "sent", (e: unknown) => (e instanceof Error ? e.message : String(e))));

        expect(failures).toEqual([
            'Mailbox "sales" is inactive',
            'Mailbox "sales" has no address',
            'Mailbox "sales" has no send account; pick one on the mailbox',
            expect.stringContaining('The send account of mailbox "sales" could not be read'),
            "The mailbox Content__email__mailbox.gone does not exist in this tenant",
        ]);
        expect(failures.join(" ")).not.toMatch(/geheim/);
    });

    it("refuses a send account that was deleted", async () => {
        const { herp, account, hid, source } = setup();
        herp.get(account)!.deleted = true;

        await expect(source.sendingMailboxByHid(hid, TENANT)).rejects.toThrow('The send account of mailbox "sales" was deleted; pick another one on the mailbox');
    });
});

describe("HerpMailSource.ownAddresses", () => {

    it("lists the addresses of the tenant's active mailboxes, lower-cased and each once", async () => {
        const { herp, source } = setup();
        herp.add("mailbox", { mailboxKey: "office", mailboxActive: true, mailboxAddress: "Info@His-Print.de" }, TENANT);
        herp.add("mailbox", { mailboxKey: "copy", mailboxAddress: "verkauf@his-print.de" }, TENANT);
        herp.add("mailbox", { mailboxKey: "old", mailboxActive: false, mailboxAddress: "alt@his-print.de" }, TENANT);
        herp.add("mailbox", { mailboxKey: "other", mailboxActive: true, mailboxAddress: "fremd@example.org" }, DEFAULT_TENANT);

        await expect(source.ownAddresses(TENANT)).resolves.toEqual(["verkauf@his-print.de", "info@his-print.de"]);
    });
});

describe("readMailRecord", () => {

    it("reads the sender, the recipients and the Reply-To, lower-cased", () => {
        const record = readMailRecord({
            _hid: "Content__email__mail.1", mailFrom: "Kunde@Example.org", mailTo: ["Verkauf@his-print.de"], mailCc: ["Chef@Example.org", 3],
            mailReplyTo: ["Max@Kunde.Example"],
        });

        expect(record).toMatchObject({ from: "kunde@example.org", to: ["verkauf@his-print.de"], cc: ["chef@example.org"], replyTo: ["max@kunde.example"] });
        expect(readMailRecord({ _hid: "Content__email__mail.2" })).toMatchObject({ to: [], cc: [], replyTo: [] });
    });
});

describe("HerpMailSource.template", () => {

    const own = { subject: "Own reply", blocks: [{ type: "text", value: "x" }] };

    it("falls back to the built-in template of a key no tenant has", async () => {
        const { source } = setup();

        const template = await source.template({ key: "reply" }, TENANT);

        expect(template.subject).toBe("{{context(reply:/subject;)}}");
        expect(template.data).toMatchObject({ reply: { required: true }, parent: { required: true } });
        await expect(source.template({ key: "message" }, TENANT)).resolves.toMatchObject({ subject: "{{context(message:/subject;)}}" });
    });

    it("takes an installation's own active template of the key over the built-in one — the tenant's, else the default tenant's", async () => {
        const { herp, source } = setup();
        herp.add("emailTemplate", { templateKey: "reply", templateActive: true, templateDocument: JSON.stringify({ ...own, subject: "Shared reply" }) });
        await expect(source.template({ key: "reply" }, TENANT)).resolves.toMatchObject({ subject: "Shared reply" });

        herp.add("emailTemplate", { templateKey: "reply", templateActive: true, templateDocument: JSON.stringify(own) }, TENANT);
        await expect(source.template({ key: "reply" }, TENANT)).resolves.toMatchObject({ subject: "Own reply" });
    });

    it("ignores an inactive own template, and still fails for a key without any template", async () => {
        const { herp, source } = setup();
        herp.add("emailTemplate", { templateKey: "reply", templateActive: false, templateDocument: JSON.stringify(own) }, TENANT);

        await expect(source.template({ key: "reply" }, TENANT)).resolves.toMatchObject({ subject: "{{context(reply:/subject;)}}" });
        await expect(source.template({ key: "offer" }, TENANT)).rejects.toThrow('No active e-mail template templateKey "offer" in this tenant');
    });

    it("never falls back for a pinned template", async () => {
        const { source } = setup();

        await expect(source.template({ hid: "Content__email__emailTemplate.gone", key: "reply" }, TENANT)).rejects.toThrow(/404/);
    });
});

describe("HerpMailSource.datePattern", () => {

    it("reads the date pattern from the translation's dateInputFormat", async () => {
        const { herp, source } = setup();
        herp.translations.set("de", { dateInputFormat: " dd.MM.yyyy " });

        expect(await source.datePattern("de")).toBe("dd.MM.yyyy");
    });

    it("has no date pattern when the translation leaves it out or cannot be read", async () => {
        const { herp, source } = setup();
        herp.translations.set("de", {});
        herp.translations.set("fr", { dateInputFormat: "dateInputFormat" });

        expect(await source.datePattern("de")).toBeUndefined();
        expect(await source.datePattern("fr")).toBeUndefined();
        expect(await source.datePattern("xx")).toBeUndefined();
    });
});
