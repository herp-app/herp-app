/**
 * @file The key of one place on an IMAP server: mailbox, folder, the folder's
 * UIDVALIDITY and the UID. Unique on the mail entity, so a mail is stored once
 * per place however often a sync runs.
 */

export function imapKeyOf(mailbox: string, folder: string, uidValidity: string, uid: number): string {
    return `${mailbox}/${folder}/${uidValidity}/${uid}`;
}

/** The fields of a mail that say where on the server it lives. */
export function imapPlace(mailbox: string, folder: string, uidValidity: string | undefined, uid: number | undefined): Record<string, unknown> {
    return {
        mailImapFolder: folder,
        ...(uidValidity !== undefined ? { mailImapUidValidity: uidValidity } : {}),
        ...(uid !== undefined ? { mailImapUid: uid } : {}),
        ...(uidValidity !== undefined && uid !== undefined ? { mailImapKey: imapKeyOf(mailbox, folder, uidValidity, uid) } : {}),
    };
}
