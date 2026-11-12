import { describe, expect, it, jest } from "@jest/globals";
import type { IValues } from "herp-types";
import type { IMailbox, IMailboxSync, IMailboxSyncWrite, IServerLogin } from "../mails/herpSource.js";
import { rootCertificates } from "node:tls";
import { runInTenant } from "herp-connect";
import { HerpMailSource, readMailbox } from "../mails/herpSource.js";
import { FakeHerp } from "../testing/fakeHerp.js";
import { imapLogin, imapOptions } from "./imapClient.js";

/**
 * @file Specs of a mailbox's IMAP connection and the mailbox records it is
 * read from: the imapflow options (TLS by default, STARTTLS required and never
 * only attempted, no TLS only on this machine, an internal CA next to the
 * public roots, logging off), a mailbox record read with its field defaults,
 * and the herp source's reads and writes for receiving — the send account,
 * the mailbox of a key, the receiving mailboxes of a tenant, the tenants, the
 * sync state with the MODSEQs of the keyword pass, the import rule and its tag
 * (a term key of the vocabulary field `mailboxImportKeyword`),
 * and the mails looked up by Message-ID — against an in-memory herp.
 * The passwords are secret fields: a record never holds them, the source reads
 * them from the secret store. An IMAP password is read once and kept until a
 * failed login, an SMTP password is read for each send.
 */

const TENANT = "Content__system__tenants.6adbdd2b3c4f5a6b7c8d9e0f";
const OTHER_TENANT = "Content__system__tenants.6adbdd2b3c4f5a6b7c8d9e10";

/** A PEM as an internal certificate authority hands it out; its content does not matter here. */
const INTERNAL_CA = "-----BEGIN CERTIFICATE-----\nMIIBinternal\n-----END CERTIFICATE-----\n";

const inTenant = <T>(work: () => Promise<T>) => runInTenant(TENANT, work);

/** A receiving mailbox; `imap` changes its login, `null` takes it away. */
function mailbox(imap: Partial<IServerLogin> | null = {}, rest: Partial<IMailbox> = {}): IMailbox {
    return {
        hid: "Content__email__mailbox.000000000000000000000001",
        key: "sales",
        address: "sales@his-print.de",
        active: true,
        saveToSent: true,
        receive: true,
        importRule: "all",
        sync: {},
        ...(imap ? { imap: { host: "imap.his-print.de", security: "tls" as const, user: "sales", password: "secret", ...imap } } : {}),
        ...rest,
    };
}

/** The field values of a mailbox record with an IMAP login. */
function mailboxValues(values: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        mailboxKey: "sales",
        mailboxAddress: "sales@his-print.de",
        mailboxImapHost: "imap.his-print.de",
        mailboxUser: "sales",
        mailboxPassword: "secret",
        ...values,
    };
}

function source(herp: FakeHerp): HerpMailSource {
    return new HerpMailSource(herp.content, herp.rest);
}

/** A record of the in-memory herp. */
function recordOf(herp: FakeHerp, hid: string): IValues {
    const record = herp.get(hid);
    if (!record) throw new Error(`No record ${hid}`);
    return record;
}

/** A mailbox record as the app reads it, with its IMAP password from the secret store. */
async function withPassword(values: Record<string, unknown>): Promise<IMailbox> {
    const herp = new FakeHerp();
    const hid = herp.add("mailbox", values);
    return source(herp).withImapPassword(readMailbox(recordOf(herp, hid)));
}

describe("imapOptions", () => {

    it("connects with TLS on port 993 when the mailbox names neither security nor port", async () => {
        const options = imapOptions(await withPassword(mailboxValues()));

        expect(options).toMatchObject({ host: "imap.his-print.de", port: 993, secure: true, auth: { user: "sales", pass: "secret" } });
        // imapflow refuses secure and a required STARTTLS together.
        expect(options.doSTARTTLS).not.toBe(true);
    });

    it("keeps the port the mailbox names", () => {
        expect(imapOptions(mailbox({ port: 1993 })).port).toBe(1993);
        expect(imapOptions(mailbox({ security: "starttls", port: 1143 })).port).toBe(1143);
    });

    it("requires STARTTLS on port 143, so a server that strips the upgrade is refused rather than sent the login", () => {
        const options = imapOptions(mailbox({ security: "starttls" }));

        expect(options.port).toBe(143);
        expect(options.secure).toBe(false);
        expect(options.doSTARTTLS).toBe(true);
    });

    it("connects without TLS on port 143 to this machine", () => {
        for (const host of ["localhost", "127.0.0.1", "::1"]) {
            const options = imapOptions(mailbox({ host, security: "none" }));

            expect(options).toMatchObject({ host, port: 143, secure: false, doSTARTTLS: false });
        }
    });

    it("refuses a login without TLS to any other host, and says how to fix it", () => {
        for (const host of ["imap.his-print.de", "192.168.0.15", "localhost.example.org"]) {
            expect(() => imapOptions(mailbox({ host, security: "none" })))
                .toThrow(`Mailbox "sales" logs in without TLS to ${host}; use TLS or STARTTLS`);
        }
    });

    it("refuses a mailbox without an IMAP user", () => {
        expect(() => imapOptions(mailbox({ user: undefined }))).toThrow(`Mailbox "sales" has no IMAP user`);
        // A user of blanks is no user either.
        const blank = readMailbox({ _hid: "Content__email__mailbox.1", ...mailboxValues({ mailboxUser: "   " }) });
        expect(() => imapOptions(blank)).toThrow(`Mailbox "sales" has no IMAP user`);
    });

    it("refuses a mailbox without an IMAP host", () => {
        expect(() => imapOptions(mailbox(null))).toThrow(`Mailbox "sales" has no IMAP host`);
        expect(() => imapLogin(mailbox(null))).toThrow(`Mailbox "sales" has no IMAP host`);
    });

    it("hands imapLogin the mailbox's own login", () => {
        const box = mailbox({ security: "starttls", port: 1143 });

        expect(imapLogin(box)).toBe(box.imap);
    });

    it("logs in with the password as stored, spaces included", async () => {
        const box = await withPassword(mailboxValues({ mailboxPassword: " geheim " }));

        expect(imapOptions(box).auth).toEqual({ user: "sales", pass: " geheim " });
    });

    it("refuses a mailbox whose password was not read", () => {
        expect(() => imapOptions(mailbox({ password: undefined }))).toThrow(`Mailbox "sales" has no IMAP password`);
    });

    it("trusts an internal CA next to the public roots, not instead of them", () => {
        const options = imapOptions(mailbox(), INTERNAL_CA);

        expect(options.tls?.ca).toEqual([...rootCertificates, INTERNAL_CA]);
    });

    it("leaves the trust to Node's public roots without an internal CA", () => {
        expect(imapOptions(mailbox()).tls).toBeUndefined();
        expect(imapOptions(mailbox(), "").tls).toBeUndefined();
    });

    it("turns imapflow's own logging off, whatever the security", () => {
        for (const security of ["tls", "starttls"] as const) {
            expect(imapOptions(mailbox({ security }), INTERNAL_CA).logger).toBe(false);
        }
        expect(imapOptions(mailbox({ host: "localhost", security: "none" })).logger).toBe(false);
    });

    it("renews the watcher's IDLE well inside the 30 minutes RFC 2177 allows, with the socket timeout above it", () => {
        const { maxIdleTime, socketTimeout, autoIdleDelay } = imapOptions(mailbox(), undefined, true);

        expect(maxIdleTime).toBeLessThan(30 * 60_000);
        expect(socketTimeout).toBeGreaterThan(maxIdleTime ?? Infinity);
        expect(autoIdleDelay).toBe(2_000);
    });

    it("gives a short piece of work a short socket timeout, so a silent server cannot hold sendMail or a download", () => {
        const options = imapOptions(mailbox());

        expect(options.socketTimeout).toBe(60_000);
        expect(options.maxIdleTime).toBeUndefined();
    });
});

describe("readMailbox", () => {

    it("reads a bare record with the field defaults: active, saving sent mails, not receiving", () => {
        const box = readMailbox({ _hid: "Content__email__mailbox.1", mailboxKey: "sales", mailboxAddress: "sales@his-print.de" });

        expect(box).toMatchObject({ hid: "Content__email__mailbox.1", key: "sales", active: true, saveToSent: true, receive: false });
        expect(box.imap).toBeUndefined();
        expect(box.sendAccount).toBeUndefined();
        expect(box.sync).toEqual({});
    });

    it("turns active and Save sent mails off only for an explicit false, and Receive on only for an explicit true", () => {
        const off = readMailbox({ _hid: "Content__email__mailbox.1", mailboxActive: false, mailboxSaveToSent: false, mailboxReceive: true });
        const loose = readMailbox({ _hid: "Content__email__mailbox.2", mailboxActive: null, mailboxSaveToSent: "false", mailboxReceive: "true" });

        expect(off).toMatchObject({ active: false, saveToSent: false, receive: true });
        expect(loose).toMatchObject({ active: true, saveToSent: true, receive: false });
    });

    it("has an IMAP login only when an IMAP host is named", () => {
        expect(readMailbox({ _hid: "Content__email__mailbox.1", ...mailboxValues({ mailboxImapHost: undefined }) }).imap).toBeUndefined();
        expect(readMailbox({ _hid: "Content__email__mailbox.1", ...mailboxValues({ mailboxImapHost: "   " }) }).imap).toBeUndefined();
    });

    it("reads the IMAP login without its password: host and user trimmed, the port as a number", () => {
        const box = readMailbox({
            _hid: "Content__email__mailbox.1",
            ...mailboxValues({ mailboxImapHost: " imap.his-print.de ", mailboxImapPort: 1993, mailboxImapSecurity: "starttls", mailboxUser: " sales ", mailboxPassword: { $secretStatus: "set" } }),
        });

        expect(box.imap).toEqual({ host: "imap.his-print.de", port: 1993, security: "starttls", user: "sales" });
        expect(box.imap?.password).toBeUndefined();
    });

    it("falls back to TLS when the IMAP security is missing or unknown", () => {
        for (const security of [undefined, "", "ssl", "TLS"]) {
            const box = readMailbox({ _hid: "Content__email__mailbox.1", ...mailboxValues({ mailboxImapSecurity: security }) });

            expect(box.imap?.security).toBe("tls");
        }
        expect(readMailbox({ _hid: "Content__email__mailbox.1", ...mailboxValues({ mailboxImapSecurity: "none" }) }).imap?.security).toBe("none");
    });

    it("reads the import rule, all mails when it is missing or unknown, and the tag trimmed", () => {
        expect(readMailbox({ _hid: "Content__email__mailbox.1" })).toMatchObject({ importRule: "all", importTag: undefined });
        expect(readMailbox({ _hid: "Content__email__mailbox.1", mailboxImportRule: "everything" }).importRule).toBe("all");
        expect(readMailbox({ _hid: "Content__email__mailbox.1", mailboxImportRule: "anyKeyword" }).importRule).toBe("anyKeyword");
        expect(readMailbox({ _hid: "Content__email__mailbox.1", mailboxImportRule: "keyword", mailboxImportKeyword: " herp " })).toMatchObject({ importRule: "keyword", importTag: "herp" });
        expect(readMailbox({ _hid: "Content__email__mailbox.1", mailboxImportRule: "keyword", mailboxImportKeyword: "  " }).importTag).toBeUndefined();
    });

    it("reads the sync document where reading the server stopped", () => {
        const sync: IMailboxSync = {
            inboxUidValidity: "1700000000",
            inboxLastUid: 42,
            sentFolder: "Sent",
            sentUidValidity: "1700000001",
            sentLastUid: 7,
            inboxModseq: "18446744073709551000",
            sentModseq: "12",
            inboxRule: "keyword:herp",
            inboxRead: "1:3,7",
            lastSyncAt: "2026-10-28T08:00:00.000Z",
            lastError: "Connection refused",
        };

        expect(readMailbox({ _hid: "Content__email__mailbox.1", mailboxSync: sync }).sync).toEqual(sync);
    });

    it("reads a missing or broken sync document as a mailbox never read", () => {
        expect(readMailbox({ _hid: "Content__email__mailbox.1", mailboxSync: "{}" }).sync).toEqual({});
        expect(readMailbox({ _hid: "Content__email__mailbox.1", mailboxSync: null }).sync).toEqual({});
        expect(readMailbox({ _hid: "Content__email__mailbox.1", mailboxSync: { inboxLastUid: "42", lastError: "" } }).sync).toEqual({});
    });

    it("lower-cases and trims the address", () => {
        expect(readMailbox({ _hid: "Content__email__mailbox.1", mailboxAddress: " Verkauf@His-Print.DE " }).address).toBe("verkauf@his-print.de");
    });

    it("names its tenant and send account by hid, populated or not", () => {
        const account = "Content__email__sendAccount.000000000000000000000001";

        expect(readMailbox({ _hid: "Content__email__mailbox.1", tenant: TENANT, mailboxSendAccount: account }))
            .toMatchObject({ tenant: TENANT, sendAccount: account });
        expect(readMailbox({ _hid: "Content__email__mailbox.1", tenant: { _hid: TENANT }, mailboxSendAccount: { _hid: account, sendAccountName: "Company server" } }))
            .toMatchObject({ tenant: TENANT, sendAccount: account });
    });
});

describe("HerpMailSource", () => {

    describe("withImapPassword", () => {

        it("reads the password from the secret store once and keeps it", async () => {
            const herp = new FakeHerp();
            const hid = herp.add("mailbox", mailboxValues({ mailboxPassword: "geheim" }));
            const mails = source(herp);
            const box = readMailbox(recordOf(herp, hid));

            expect((await mails.withImapPassword(box)).imap?.password).toBe("geheim");
            expect((await mails.withImapPassword(box)).imap?.password).toBe("geheim");
            expect(herp.reveals).toEqual([`${hid}/mailboxPassword`]);
        });

        it("reads it again after forgetImapPassword, so a changed password is picked up", async () => {
            const herp = new FakeHerp();
            const hid = herp.add("mailbox", mailboxValues({ mailboxPassword: "alt" }));
            const mails = source(herp);
            const box = readMailbox(recordOf(herp, hid));
            await mails.withImapPassword(box);

            herp.secrets.set(`${hid}/mailboxPassword`, "neu");
            mails.forgetImapPassword(box);

            expect((await mails.withImapPassword(box)).imap?.password).toBe("neu");
            expect(herp.reveals).toHaveLength(2);
        });

        it("does not keep a failed read", async () => {
            const herp = new FakeHerp();
            const hid = herp.add("mailbox", mailboxValues({ mailboxPassword: "geheim" }));
            const mails = source(herp);
            const box = readMailbox(recordOf(herp, hid));
            const reveal = jest.spyOn(herp.content, "revealSecret").mockRejectedValueOnce(new Error("403"));

            await expect(mails.withImapPassword(box)).rejects.toThrow("403");
            expect((await mails.withImapPassword(box)).imap?.password).toBe("geheim");
            expect(reveal).toHaveBeenCalledTimes(2);
        });

        it("leaves a mailbox without IMAP login as it is and reads nothing", async () => {
            const herp = new FakeHerp();
            const box = mailbox(null);

            expect(await source(herp).withImapPassword(box)).toBe(box);
            expect(herp.reveals).toEqual([]);
        });
    });

    describe("sendAccount", () => {

        it("fails clearly when the mailbox names no send account", async () => {
            const herp = new FakeHerp();

            await expect(inTenant(() => source(herp).sendAccount(mailbox())))
                .rejects.toThrow(`Mailbox "sales" has no send account; pick one on the mailbox`);
        });

        it("fails clearly, with the cause, when the send account is gone", async () => {
            const herp = new FakeHerp();
            const box = mailbox({}, { sendAccount: "Content__email__sendAccount.000000000000000000000099" });

            await expect(inTenant(() => source(herp).sendAccount(box)))
                .rejects.toThrow(`The send account of mailbox "sales" could not be read: 404 Content__email__sendAccount.000000000000000000000099`);
        });

        it("fails clearly when the send account names no SMTP host", async () => {
            const herp = new FakeHerp();
            const account = herp.add("sendAccount", { sendAccountName: "Company server", sendAccountHost: "  ", sendAccountUser: "verkauf" }, TENANT);

            await expect(inTenant(() => source(herp).sendAccount(mailbox({}, { sendAccount: account }))))
                .rejects.toThrow(`The send account of mailbox "sales" names no SMTP host`);
        });

        it("reads the one shared send account from the default tenant when the mailbox's tenant has none", async () => {
            const herp = new FakeHerp();
            const shared = herp.add("sendAccount", { sendAccountName: "Company server", sendAccountHost: "mail.his" });

            const account = await inTenant(() => source(herp).sendAccount(mailbox({}, { sendAccount: shared })));

            expect(account).toMatchObject({ hid: shared, smtp: { host: "mail.his" } });
        });

        it("reads the account's SMTP login: host, port, security, user and password", async () => {
            const herp = new FakeHerp();
            const account = herp.add("sendAccount", {
                sendAccountName: "Company server", sendAccountHost: " mail.his ", sendAccountPort: 465, sendAccountSecurity: "tls",
                sendAccountUser: "verkauf", sendAccountPassword: " geheim ",
            }, TENANT);

            const found = await inTenant(() => source(herp).sendAccount(mailbox({}, { sendAccount: account })));

            expect(found).toEqual({
                hid: account,
                name: "Company server",
                smtp: { host: "mail.his", port: 465, security: "tls", user: "verkauf", password: " geheim " },
            });
        });

        it("reads the password from the secret store for each send", async () => {
            const herp = new FakeHerp();
            const account = herp.add("sendAccount", { sendAccountHost: "mail.his", sendAccountPassword: "geheim" }, TENANT);
            const mails = source(herp);

            await inTenant(() => mails.sendAccount(mailbox({}, { sendAccount: account })));
            await inTenant(() => mails.sendAccount(mailbox({}, { sendAccount: account })));

            expect(herp.reveals).toEqual([`${account}/sendAccountPassword`, `${account}/sendAccountPassword`]);
        });

        it("names the send account when its password can not be read", async () => {
            const herp = new FakeHerp();
            const account = herp.add("sendAccount", { sendAccountHost: "mail.his" }, TENANT);
            jest.spyOn(herp.content, "revealSecret").mockRejectedValueOnce(new Error("Request failed with status code 403"));

            await expect(inTenant(() => source(herp).sendAccount(mailbox({}, { sendAccount: account }))))
                .rejects.toThrow(`The password of the send account of mailbox "sales" could not be read: Request failed with status code 403`);
        });

        it("falls back to STARTTLS and names an unnamed account by its hid", async () => {
            const herp = new FakeHerp();
            const account = herp.add("sendAccount", { sendAccountHost: "mail.his", sendAccountSecurity: "ssl" }, TENANT);

            const found = await inTenant(() => source(herp).sendAccount(mailbox({}, { sendAccount: account })));

            expect(found).toEqual({ hid: account, name: account, smtp: { host: "mail.his", security: "starttls" } });
        });
    });

    describe("mailbox", () => {

        it("finds the active mailbox of a key in the job's tenant", async () => {
            const herp = new FakeHerp();
            herp.add("mailbox", mailboxValues({ mailboxActive: false, mailboxAddress: "old@his-print.de" }), TENANT);
            const hid = herp.add("mailbox", mailboxValues({ mailboxActive: true }), TENANT);
            herp.add("mailbox", mailboxValues({ mailboxKey: "support", mailboxAddress: "support@his-print.de" }), TENANT);

            const found = await inTenant(() => source(herp).mailbox("sales"));

            expect(found).toMatchObject({ hid, key: "sales", address: "sales@his-print.de" });
        });

        it("refuses a key two active mailboxes share, since the sender would be a guess", async () => {
            const herp = new FakeHerp();
            herp.add("mailbox", mailboxValues(), TENANT);
            herp.add("mailbox", mailboxValues({ mailboxAddress: "sales2@his-print.de" }), TENANT);

            await expect(inTenant(() => source(herp).mailbox("sales"))).rejects.toThrow(`Mailbox key "sales" is ambiguous in this tenant`);
        });

        it("never falls back to another tenant's mailbox", async () => {
            const herp = new FakeHerp();
            herp.add("mailbox", mailboxValues());
            herp.add("mailbox", mailboxValues(), OTHER_TENANT);

            await expect(inTenant(() => source(herp).mailbox("sales"))).rejects.toThrow(`No active mailbox "sales" in this tenant`);
        });

        it("refuses an inactive mailbox and one without an address", async () => {
            const herp = new FakeHerp();
            herp.add("mailbox", mailboxValues({ mailboxActive: false }), TENANT);
            herp.add("mailbox", mailboxValues({ mailboxKey: "support", mailboxAddress: "  " }), TENANT);

            await expect(inTenant(() => source(herp).mailbox("sales"))).rejects.toThrow(`No active mailbox "sales" in this tenant`);
            await expect(inTenant(() => source(herp).mailbox("support"))).rejects.toThrow(`No active mailbox "support" in this tenant`);
        });
    });

    describe("receivingMailboxes", () => {

        it("returns only the tenant's mailboxes that are active, receive and name an IMAP host", async () => {
            const herp = new FakeHerp();
            const receiving = herp.add("mailbox", mailboxValues({ mailboxActive: true, mailboxReceive: true }), TENANT);
            // Active is the default: a record without the field receives too.
            const unset = herp.add("mailbox", mailboxValues({ mailboxKey: "support", mailboxAddress: "support@his-print.de", mailboxReceive: true }), TENANT);
            herp.add("mailbox", mailboxValues({ mailboxKey: "inactive", mailboxActive: false, mailboxReceive: true }), TENANT);
            herp.add("mailbox", mailboxValues({ mailboxKey: "sendOnly", mailboxReceive: false }), TENANT);
            herp.add("mailbox", mailboxValues({ mailboxKey: "receiveUnset" }), TENANT);
            herp.add("mailbox", mailboxValues({ mailboxKey: "noImap", mailboxImapHost: undefined, mailboxReceive: true }), TENANT);
            herp.add("mailbox", mailboxValues({ mailboxKey: "noAddress", mailboxAddress: "", mailboxReceive: true }), TENANT);
            herp.add("mailbox", mailboxValues({ mailboxKey: "elsewhere", mailboxReceive: true }), OTHER_TENANT);
            herp.add("mailbox", mailboxValues({ mailboxKey: "default", mailboxReceive: true }));

            const found = await source(herp).receivingMailboxes(TENANT);

            expect(found.map((box) => box.hid)).toEqual([receiving, unset]);
            expect(found.every((box) => box.imap !== undefined && box.receive && box.active)).toBe(true);
        });

        it("reads the default tenant's mailboxes for null, even inside another tenant's work", async () => {
            const herp = new FakeHerp();
            const own = herp.add("mailbox", mailboxValues({ mailboxReceive: true }));
            herp.add("mailbox", mailboxValues({ mailboxReceive: true }), TENANT);

            const found = await inTenant(() => source(herp).receivingMailboxes(null));

            expect(found.map((box) => box.hid)).toEqual([own]);
        });
    });

    describe("tenants", () => {

        it("lists every tenant of the installation by hid, whatever tenant asks", async () => {
            const herp = new FakeHerp();
            const first = herp.add("tenants", { tenantName: "HIS" }, "default", "system");
            const second = herp.add("tenants", { tenantName: "Branch" }, "default", "system");
            herp.add("mailbox", mailboxValues());

            expect(await inTenant(() => source(herp).tenants())).toEqual([first, second]);
        });

        it("lists none when the installation has no tenant records", async () => {
            expect(await source(new FakeHerp()).tenants()).toEqual([]);
        });
    });

    describe("saveSync", () => {

        it("writes the sync document in the mailbox's tenant, whatever tenant the work runs in", async () => {
            const herp = new FakeHerp();
            const hid = herp.add("mailbox", mailboxValues({ tenant: TENANT, mailboxReceive: true }), TENANT);
            const box = readMailbox(herp.get(hid) ?? { _hid: hid });
            const sync: IMailboxSyncWrite = {
                inboxUidValidity: "1700000000", inboxLastUid: 42, lastSyncAt: "2026-10-28T08:00:00.000Z",
                sentFolder: null, sentUidValidity: null, sentLastUid: null, inboxModseq: "9001", sentModseq: null, inboxRule: null, inboxRead: null, lastError: null,
            };

            await runInTenant(OTHER_TENANT, () => source(herp).saveSync(box, sync));

            expect(herp.writes).toEqual([{ op: "update", hid, tenant: TENANT, values: { mailboxSync: sync } }]);
            const read: IMailboxSync = { inboxUidValidity: "1700000000", inboxLastUid: 42, inboxModseq: "9001", lastSyncAt: "2026-10-28T08:00:00.000Z" };
            expect(readMailbox(herp.get(hid) ?? { _hid: hid }).sync).toEqual(read);
        });

        it("names every entry, a cleared one as null, so the core empties it instead of keeping the old value", async () => {
            const herp = new FakeHerp();
            const hid = herp.add("mailbox", mailboxValues({
                tenant: TENANT, mailboxSync: { inboxUidValidity: "1700000000", inboxLastUid: 40, lastError: "Connection refused" },
            }), TENANT);
            const box = readMailbox(herp.get(hid) ?? { _hid: hid });

            await source(herp).saveSync(box, {
                inboxUidValidity: "1700000000", inboxLastUid: 42,
                sentFolder: null, sentUidValidity: null, sentLastUid: null, inboxModseq: null, sentModseq: null, inboxRule: null, inboxRead: null, lastSyncAt: null, lastError: null,
            });

            expect(herp.get(hid)?.mailboxSync).toMatchObject({ inboxLastUid: 42, lastError: null });
            expect(readMailbox(herp.get(hid) ?? { _hid: hid }).sync.lastError).toBeUndefined();
        });
    });

    describe("mailsByMessageIds", () => {

        it("reads every Message-ID in one query, from every mailbox of the tenant", async () => {
            const herp = new FakeHerp();
            const salesBox = herp.add("mailbox", mailboxValues(), TENANT);
            const supportBox = herp.add("mailbox", mailboxValues({ mailboxKey: "support" }), TENANT);
            const a = herp.add("mail", { mailMessageId: "<a@x>", mailMailbox: salesBox, mailDirection: "in" }, TENANT);
            const b = herp.add("mail", { mailMessageId: "<b@x>", mailMailbox: supportBox, mailDirection: "out" }, TENANT);
            herp.add("mail", { mailMessageId: "<c@x>", mailMailbox: salesBox }, TENANT);
            herp.add("mail", { mailMessageId: "<a@x>" }, OTHER_TENANT);
            const listRaw = jest.spyOn(herp.content, "listRaw");

            const found = await inTenant(() => source(herp).mailsByMessageIds(["<a@x>", "<b@x>", "<missing@x>"]));

            expect(found.map((mail) => [mail.hid, mail.messageId, mail.mailbox])).toEqual([[a, "<a@x>", salesBox], [b, "<b@x>", supportBox]]);
            expect(listRaw).toHaveBeenCalledTimes(1);
            const [bundle, entity, params] = listRaw.mock.calls[0] ?? [];
            expect([bundle, entity]).toEqual(["email", "mail"]);
            expect(JSON.parse(params?.filter ?? "{}")).toEqual({ fields: { mailMessageId: { $in: ["<a@x>", "<b@x>", "<missing@x>"] } } });
        });

        it("asks herp nothing for no Message-IDs", async () => {
            const herp = new FakeHerp();
            const listRaw = jest.spyOn(herp.content, "listRaw");

            expect(await inTenant(() => source(herp).mailsByMessageIds([]))).toEqual([]);
            expect(listRaw).not.toHaveBeenCalled();
        });
    });

    describe("mailsByImapKeys", () => {

        it("finds the tenant's mails of some places on the server, asked in slices of 25 keys", async () => {
            const herp = new FakeHerp();
            const keys = Array.from({ length: 30 }, (_, index) => `Content__email__mailbox.1/INBOX/1700000000/${index + 1}`);
            const first = herp.add("mail", { mailImapKey: keys[0], mailTags: ["herp"] }, TENANT);
            const last = herp.add("mail", { mailImapKey: keys[29] }, TENANT);
            herp.add("mail", { mailImapKey: "Content__email__mailbox.1/INBOX/1700000000/99" }, TENANT);
            herp.add("mail", { mailImapKey: keys[1] }, OTHER_TENANT);
            const listRaw = jest.spyOn(herp.content, "listRaw");

            const found = await inTenant(() => source(herp).mailsByImapKeys(keys));

            expect(found.map((mail) => [mail.hid, mail.imapKey])).toEqual([[first, keys[0]], [last, keys[29]]]);
            expect(found[0]?.values.mailTags).toEqual(["herp"]);
            expect(listRaw.mock.calls.map(([, , params]) => (JSON.parse(params?.filter ?? "{}") as { fields: { mailImapKey: { $in: string[] } } }).fields.mailImapKey.$in.length)).toEqual([25, 5]);
            expect(await inTenant(() => source(herp).mailsByImapKeys([]))).toEqual([]);
            expect(listRaw).toHaveBeenCalledTimes(2);
        });
    });

    describe("repliesTo", () => {

        it("finds the tenant's mails that answer a Message-ID, linked or not yet", async () => {
            const thread = "Content__email__mailThread.000000000000000000000001";
            const herp = new FakeHerp();
            const linked = herp.add("mail", { mailMessageId: "<b@x>", mailInReplyTo: "<a@x>", mailReferences: ["<a@x>"], mailThread: { _hid: thread } }, TENANT);
            const early = herp.add("mail", { mailMessageId: "<c@x>", mailInReplyTo: "<a@x>" }, TENANT);
            herp.add("mail", { mailMessageId: "<d@x>", mailInReplyTo: "<b@x>", mailReferences: ["<a@x>", "<b@x>"] }, TENANT);
            herp.add("mail", { mailMessageId: "<e@x>", mailInReplyTo: "<a@x>" }, OTHER_TENANT);

            const found = await inTenant(() => source(herp).repliesTo("<a@x>"));

            expect(found.map((mail) => mail.hid)).toEqual([linked, early]);
            expect(found[0]).toMatchObject({ messageId: "<b@x>", inReplyTo: "<a@x>", references: ["<a@x>"], thread });
            expect(found[1]?.thread).toBeUndefined();
        });
    });
});
