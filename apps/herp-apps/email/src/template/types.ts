import type { IBlockDocument, Inline } from "herp-blocks";

/**
 * @file The mail target of the shared block model (herp-blocks): what only an
 * e-mail knows — its subject, the preheader an inbox shows next to it, and the
 * width of its column. Blocks, bindings, slots and style tokens come from the
 * package and read the same in every target.
 */

export interface IMailTemplate extends IBlockDocument {
    /** The subject line, read like a text block's value — a bound string, or parts with their own
     *  `format` (a date, an amount); line breaks fold into spaces. */
    subject: Inline;
    /** The preview text an inbox shows after the subject, read like the subject; hidden in the mail itself. */
    preheader?: Inline;
    /** Width of the mail's column in px (default 600, what every client shows without scrolling). */
    width?: number;
}
