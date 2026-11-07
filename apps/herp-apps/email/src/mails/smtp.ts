import type { SMTPTransportOptions } from "nodemailer";
import type { ISendAccount } from "./herpSource.js";
import { rootCertificates } from "node:tls";
import { domainToASCII } from "node:url";

/**
 * @file The SMTP connection of a send account: what nodemailer needs to submit
 * a mail over the account's server — security, login, the name the app greets
 * the server with, and timeouts short enough that a hanging server fails the
 * node before the engine gives up on it.
 */

/** Ports when the account names none: submission with STARTTLS, implicit TLS, plain SMTP. */
const DEFAULT_PORT = { starttls: 587, tls: 465, none: 25 } as const;

/** A server that only answers on this machine — the one place a login may go without TLS. */
export function isLoopback(host: string): boolean {
    return host === "localhost" || host === "::1" || /^127\./.test(host);
}

/**
 * The transport options of a send account, greeting with the sender's domain.
 * `ca` is the PEM of an internal certificate authority (a company mail server
 * behind its own CA), trusted in addition to the public roots; certificate
 * checks stay on either way.
 */
export function transportOptions(account: ISendAccount, senderAddress: string, ca?: string): SMTPTransportOptions {
    const { host, port, security, user, password } = account.smtp;
    if (security === "none" && user && !isLoopback(host)) {
        // A login over an unencrypted connection would put the password on the wire.
        throw new Error(`Send account "${account.name}" sends its login without TLS to ${host}; use STARTTLS or TLS`);
    }
    return {
        host,
        port: port ?? DEFAULT_PORT[security],
        secure: security === "tls",
        requireTLS: security === "starttls",
        ignoreTLS: security === "none",
        ...(user ? { auth: { user, pass: password ?? "" } } : {}),
        // An explicit `ca` replaces Node's public roots, so the internal CA joins them: accounts on
        // public providers keep working next to the company server.
        ...(ca ? { tls: { ca: [...rootCertificates, ca] } } : {}),
        // The greeting names the sender's domain: a container's own hostname has no dot and
        // would be sent as an address literal, which servers like less.
        name: domainToASCII(senderAddress.split("@")[1] ?? "") || undefined,
        // Below the node's own 120 s budget, so a hanging server fails the node with its reason.
        connectionTimeout: 20_000,
        greetingTimeout: 15_000,
        socketTimeout: 60_000,
        // A mail is built from bytes the app hands over, never from paths or urls in a template.
        disableFileAccess: true,
        disableUrlAccess: true,
    };
}
