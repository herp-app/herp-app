import EmailReplyParser from "email-reply-parser";

/**
 * @file The part of a received mail's text that is its own: the reply and its signature, without
 * the history it quotes below (`> …` lines, "Am … schrieb …:", "On … wrote:", Outlook's "Von: …
 * Gesendet: …" block — recognised by `email-reply-parser`, which knows the quote headers of many
 * mail programs and languages). The conversation holds those mails already, and so does the mail
 * server; herp stores less, and what is read on (a person, a workflow, an AI prompt) is only what the
 * mail says. A quote between the answers (a reply written inline) stays, and a text that is nothing
 * but a quote is kept whole. Pictures a mail program wrote into the text as data URIs (a signature's
 * logo, `[data:image/png;base64,…]`) are no text either and go too.
 */

const parser = new EmailReplyParser();

/** Lines that only separate the answer from the history below it (Outlook's underscores, dashes). */
const TRAILING_SEPARATORS = /(?:\n[ \t]*(?:_{3,}|-{3,})?[ \t]*)+$/;
/** Outlook puts a line of underscores right above its "Von: … Gesendet: …" block; the parser takes a
 *  quote header only below an empty line, so the underscores become one. */
const OUTLOOK_SEPARATOR = /^[ \t]*_{5,}[ \t]*$/gm;

/** A data URI in brackets or angle brackets (up to the closing one), or a bare base64 one. */
const INLINE_DATA = /\[data:[^\]]*\]|<data:[^>]*>|data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi;
/** Three or more line breaks (what a removed picture leaves) become one empty line. */
const EXTRA_BLANK_LINES = /\n[ \t]*\n(?:[ \t]*\n)+/g;

/** The text without the pictures written into it as data URIs. */
export function withoutInlineData(text: string): string {
    if (!/data:/i.test(text)) return text;
    return text.replace(INLINE_DATA, "").replace(EXTRA_BLANK_LINES, "\n\n");
}

export function ownText(text: string | undefined): string | undefined {
    if (!text) return text;
    let fragments;
    try {
        fragments = parser.read(text.replace(OUTLOOK_SEPARATOR, "")).getFragments();
    } catch {
        return text;
    }
    const kept: string[] = [];
    for (const fragment of fragments) {
        // The quoted history at the end is where the mail's own part ends; a quote between two
        // answers (not hidden) stays.
        if (fragment.isQuoted() && fragment.isHidden()) break;
        kept.push(fragment.getContent());
    }
    const own = withoutInlineData(kept.join("\n")).replace(TRAILING_SEPARATORS, "").trimEnd();
    return own.trim().length > 0 ? own : withoutInlineData(text);
}
