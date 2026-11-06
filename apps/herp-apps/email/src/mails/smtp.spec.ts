import { describe, expect, it } from "@jest/globals";
import type { IMailbox } from "./herpSource.js";
import { rootCertificates } from "node:tls";
import { transportOptions } from "./smtp.js";

/**
 * @file Specs of a mailbox's SMTP connection: security and default ports,
 * the login, the greeting name, the internal CA — and no login in clear text.
 */

function mailbox(smtp: Partial<IMailbox["smtp"]> = {}): IMailbox {
    return {
        hid: "Content__email__mailbox.1",
        key: "sales",
        address: "verkauf@his-print.de",
        smtp: { host: "mail.his", security: "starttls", ...smtp },
    };
}

describe("transportOptions", () => {

    it("submits with STARTTLS on 587 by default and greets with the sender's domain", () => {
        const options = transportOptions(mailbox({ user: "verkauf", password: "geheim" }));

        expect(options).toMatchObject({
            host: "mail.his", port: 587, secure: false, requireTLS: true, ignoreTLS: false,
            auth: { user: "verkauf", pass: "geheim" }, name: "his-print.de",
            disableFileAccess: true, disableUrlAccess: true,
        });
    });

    it("uses implicit TLS on 465, and a port the mailbox names", () => {
        expect(transportOptions(mailbox({ security: "tls" }))).toMatchObject({ port: 465, secure: true, requireTLS: false });
        expect(transportOptions(mailbox({ security: "tls", port: 2465 })).port).toBe(2465);
    });

    it("sends without a login when the mailbox has none, and trusts an internal CA next to the public roots", () => {
        const options = transportOptions(mailbox(), "-----BEGIN CERTIFICATE-----");

        expect(options.auth).toBeUndefined();
        expect(options.tls).toEqual({ ca: [...rootCertificates, "-----BEGIN CERTIFICATE-----"] });
    });

    it("greets with an umlaut domain as punycode", () => {
        expect(transportOptions({ ...mailbox(), address: "info@müller-druck.de" }).name).toBe("xn--mller-druck-thb.de");
    });

    it("refuses a login without TLS except on this machine", () => {
        expect(() => transportOptions(mailbox({ security: "none", user: "u" })))
            .toThrow(/sends its login without TLS to mail\.his/);
        expect(transportOptions(mailbox({ security: "none", user: "u", host: "localhost" }))).toMatchObject({ port: 25, ignoreTLS: true });
    });
});
