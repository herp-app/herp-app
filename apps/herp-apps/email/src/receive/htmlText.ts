import type { HtmlToTextOptions } from "html-to-text";
import { convert } from "html-to-text";

/**
 * @file The text of a mail that came as html alone. mailparser writes one only for an html part
 * that is the whole mail or has no text alternative beside it; an html mail with an attachment or
 * an inline picture (html inside multipart/mixed or multipart/related) comes without, and herp
 * showed an empty body. Read with html-to-text, which mailparser uses itself, with the paragraphs
 * kept and the lines left unwrapped — the widget wraps them.
 */

const OPTIONS: HtmlToTextOptions = {
    wordwrap: false,
    selectors: [
        // Inline pictures are `cid:` links, which say nothing in a text.
        { selector: "img", format: "skip" },
        // A link whose text is its address is written once.
        { selector: "a", options: { hideLinkHrefIfSameAsText: true } },
    ],
};

/** The text of an html body; undefined when there is none, or nothing but markup. */
export function textOfHtml(html: string | undefined): string | undefined {
    if (!html || html.trim().length === 0) return undefined;
    try {
        const text = convert(html, OPTIONS).trim();
        return text.length > 0 ? text : undefined;
    } catch {
        // Html the converter cannot read leaves the mail without text, as before.
        return undefined;
    }
}
