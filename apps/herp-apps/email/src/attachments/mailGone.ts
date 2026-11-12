/**
 * @file The error for a mail that is gone from its mail server: the folder is still there with the
 * same numbering, but the server has no mail under the stored UID any more. The routes answer it
 * with 410, so the widgets can say so. A mail that never had a copy on a server herp can read is
 * not gone, and a failed login, a broken connection or a missing folder are not either. A mail of
 * a renumbered folder that the Message-ID search does not find is not either, because that search
 * cannot tell "no mail" apart from "two mails" or "search failed". These stay plain errors.
 */

export class MailGoneError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "MailGoneError";
    }
}

/** What a route answers for a mail that cannot be read: 410 with `gone: true` for a gone mail, else 404. */
export function readFailure(e: unknown): { status: 404 | 410; body: { error: string; gone?: true } } {
    const error = e instanceof Error ? e.message : String(e);
    return e instanceof MailGoneError ? { status: 410, body: { error, gone: true } } : { status: 404, body: { error } };
}
