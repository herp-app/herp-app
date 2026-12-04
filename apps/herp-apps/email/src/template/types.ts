import type { Bound, IAnyBlock, IBlockDocument, IStyleToken, Inline } from "herp-blocks";

/**
 * @file The mail target of the shared block model (herp-blocks): what only an
 * e-mail knows — its subject, the preheader an inbox shows next to it, the
 * width of its column, its colours and background, and the frame it is drawn
 * in. Blocks, bindings, slots and style tokens come from the package and read
 * the same in every target.
 */

/** The colours and the picture of the page in dark mode. */
export interface IMailPageColors {
    /** Colour behind the mail. */
    background?: string;
    /** Asset hid, or an expression giving one, of a png, jpeg or gif laid behind the top left corner of the mail. */
    backgroundImage?: Bound;
    /** Colour of the text. */
    color?: string;
    /** Colour of links. */
    link?: string;
}

/**
 * The look of the whole mail. The colours reach every client, the picture
 * only some: Apple Mail, iOS and Thunderbird show it, Gmail and Outlook show
 * the colour alone.
 */
export interface IMailPage extends IMailPageColors {
    /** Font family, before the fallback Helvetica, Arial, sans-serif. */
    font?: string;
    /** Where the mail's column sits in a wide window: in the middle (default) or at the left, as a written letter. */
    align?: "left" | "center";
    /** Colours for a reader in dark mode. Apple Mail, iOS and Outlook.com ask for them; the others keep the light ones. */
    dark?: IMailPageColors;
}

export interface IMailTemplate extends IBlockDocument {
    /** The subject line, read like a text block's value — a bound string, or parts with their own
     *  `format` (a date, an amount); line breaks fold into spaces. */
    subject: Inline;
    /** The preview text an inbox shows after the subject, read like the subject; hidden in the mail itself. */
    preheader?: Inline;
    /** Width of the mail's column in px (default 600, what every client shows without scrolling). */
    width?: number;
    /** The look of the mail; each value set here wins over the frame's. */
    page?: IMailPage;
    /** Blocks below the frame's footer: the quoted mail of a reply sits under the signature. */
    after?: IAnyBlock[];
    /** Key of the frame this mail is drawn in (default "frame"); `false` draws the mail without one. */
    frame?: string | false;
}

/**
 * What every mail of a tenant shares: the look, and blocks above and below
 * the mail's own (a logo bar, the greeting and the signature). It is stored
 * as an e-mail template under the key "frame"; a mail without a frame of its
 * tenant (or of the default tenant) is drawn without one.
 */
export interface IMailFrame {
    /** Width of the mail's column in px, for every mail that names none. */
    width?: number;
    page?: IMailPage;
    /** The frame's own style tokens; the blocks of a mail keep using the mail's. */
    styles?: Record<string, IStyleToken>;
    /** Blocks above the mail's own. */
    header?: IAnyBlock[];
    /** Blocks below the mail's own. */
    footer?: IAnyBlock[];
}

/** The key of the frame a mail is drawn in when it names none. */
export const DEFAULT_FRAME = "frame";

/** The key of the frame a template is drawn in; nothing when it asks for none. */
export function frameKeyOf(template: IMailTemplate): string | undefined {
    if (template.frame === false) return undefined;
    const key = typeof template.frame === "string" ? template.frame.trim() : "";
    return key.length > 0 ? key : DEFAULT_FRAME;
}
