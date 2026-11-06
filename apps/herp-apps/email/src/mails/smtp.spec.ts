import { describe, expect, it } from "@jest/globals";
import type { ISendAccount } from "./herpSource.js";
import { rootCertificates } from "node:tls";
import { transportOptions } from "./smtp.js";

/**
 * @file Specs of a send account's SMTP connection: security and default ports,
 * the login, the greeting name taken from the sender, the internal CA — and no
 * login in clear text.
 */

function account(smtp: Partial<ISendAccount["smtp"]> = {}): ISendAccount {
    return {
        hid: "Content__email__sendAccount.1",
        name: "Company server",
        smtp: { host: "mail.his", security: "starttls", ...smtp },
    };
}

const SENDER = "verkauf@his-print.de";

describe("transportOptions", () => {

    it("submits with STARTTLS on 587 by default and greets with the sender's domain", () => {
        const options = transportOptions(account({ user: "verkauf", password: "geheim" }), SENDER);

        expect(options).toMatchObject({
            host: "mail.his", port: 587, secure: false, requireTLS: true, ignoreTLS: false,
            auth: { user: "verkauf", pass: "geheim" }, name: "his-print.de",
            disableFileAccess: true, disableUrlAccess: true,
        });
    });

    it("uses implicit TLS on 465, and a port the account names", () => {
        expect(transportOptions(account({ security: "tls" }), SENDER)).toMatchObject({ port: 465, secure: true, requireTLS: false });
        expect(transportOptions(account({ security: "tls", port: 2465 }), SENDER).port).toBe(2465);
    });

    it("sends without a login when the account has none, and trusts an internal CA next to the public roots", () => {
        const options = transportOptions(account(), SENDER, "-----BEGIN CERTIFICATE-----");

        expect(options.auth).toBeUndefined();
        expect(options.tls).toEqual({ ca: [...rootCertificates, "-----BEGIN CERTIFICATE-----"] });
    });

    it("greets with the domain of whichever mailbox sends, an umlaut domain as punycode", () => {
        expect(transportOptions(account(), "info@his-print.com").name).toBe("his-print.com");
        expect(transportOptions(account(), "info@müller-druck.de").name).toBe("xn--mller-druck-thb.de");
    });

    it("refuses a login without TLS except on this machine", () => {
        expect(() => transportOptions(account({ security: "none", user: "u" }), SENDER))
            .toThrow(/Send account "Company server" sends its login without TLS to mail\.his/);
        expect(transportOptions(account({ security: "none", user: "u", host: "localhost" }), SENDER)).toMatchObject({ port: 25, ignoreTLS: true });
    });
});
