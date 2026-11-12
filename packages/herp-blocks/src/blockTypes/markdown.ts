import type { IMarkdownBlock } from "../types.js";
import type { IBlockTypeDef } from "../props.js";
import { blockBase } from "./base.js";

/**
 * @file Block type "markdown": a Markdown body. On the website it is the
 * content block (merged from herp-website-blocks' `contentBlock` schema). In
 * an e-mail it is formatted text, for example the answer typed in the reply
 * form; the mail app turns it into mail-safe html. A PDF does not draw it.
 */

export const markdown = {
    _hid: "BlockDesignerType.6ad77cb125bebf463edc7251",
    label: "Markdown",
    description: "Generic content block with a Markdown body.",
    icon: "article",
    targets: ["mail", "web"],
    props: {
        ...blockBase,
        body: { kind: "markdown", label: "Body", required: true },
    },
} as const satisfies IBlockTypeDef<IMarkdownBlock>;
