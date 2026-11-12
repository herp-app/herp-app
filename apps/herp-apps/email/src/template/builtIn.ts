import type { IMailTemplate } from "./types.js";

/**
 * @file The templates the app brings along, so answering a mail works on a
 * fresh installation: "reply" (the text typed in the reply form, then the
 * answered mail quoted below it) and "message" (a subject and a text, nothing
 * else). The reply's typed text is Markdown: bold, lists, links and so on
 * become html in the mail. The message's text stays plain text, as before. They are the last resort of a lookup by key — an active
 * template of the same key in the tenant, or in the default tenant, wins;
 * that is how an installation writes its own. A template pinned by hid never
 * falls back.
 *
 * The quote: there is no quote block, so the answered mail's own text is a
 * grey paragraph (a text block, never markdown: it is the other side's plain
 * text) under a header line "On <date>, <sender> wrote:". In the plain-text
 * part that header sits below an empty line, where every mail
 * program (and ownText, when herp stores the sent mail) recognises the start
 * of the quoted history. It is in `after`, so a frame's signature comes
 * between the answer and the quote, as mail programs place it.
 */

/** Grey, as mail programs set a quote apart from the answer. */
const QUOTE_COLOR = "#555555";

const reply: IMailTemplate = {
    locale: "en-GB",
    subject: "{{context(reply:/subject;)}}",
    data: {
        reply: { label: "Reply (subject and text)", required: true },
        parent: { label: "Answered mail", required: true },
    },
    styles: {
        quoteHeader: { color: QUOTE_COLOR, spacing: 2 },
        quote: { color: QUOTE_COLOR },
    },
    blocks: [
        { type: "markdown", body: "{{context(reply:/text;)}}" },
    ],
    after: [
        {
            type: "text",
            style: "quoteHeader",
            value: [
                { text: "On " },
                { text: "{{context(parent:/mailDate;)}}", format: "date" },
                { text: ", " },
                // Name and address, as Gmail writes them; a block cannot choose between two values, so a
                // sender without a name reads "<address>" (the double space before it collapses).
                { text: "{{context(parent:/mailFromName;)}}" },
                { text: " <{{context(parent:/mailFrom;)}}>" },
                { text: " wrote:" },
            ],
        },
        { type: "text", style: "quote", value: "{{context(parent:/mailText;)}}" },
    ],
};

const message: IMailTemplate = {
    locale: "en-GB",
    subject: "{{context(message:/subject;)}}",
    data: {
        message: { label: "Message (subject and text)", required: true },
    },
    blocks: [
        // Plain text, as since 0.4.0: a workflow hands record data in here, which must not turn into
        // headings, code or links. Only the reply, typed by a person in the editor, is Markdown.
        { type: "text", value: "{{context(message:/text;)}}" },
    ],
};

const BUILT_IN: Readonly<Record<string, IMailTemplate>> = { reply, message };

/** The keys of the built-in templates. */
export const BUILT_IN_KEYS = Object.keys(BUILT_IN);

/** The built-in template of a key, as a copy of its own; nothing for any other key. */
export function builtInTemplate(key: string | undefined): IMailTemplate | undefined {
    const template = key !== undefined && Object.hasOwn(BUILT_IN, key) ? BUILT_IN[key] : undefined;
    return template ? structuredClone(template) : undefined;
}
