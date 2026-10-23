import type { IMarkdownBlock } from "../types.js";
import type { IBlockTypeDef } from "../props.js";
import { blockBase } from "./base.js";

/**
 * @file Block type "markdown": a Markdown body — the website's content block,
 * merged from herp-website-blocks' `contentBlock` schema.
 */

export const markdown = {
    _hid: "BlockDesignerType.6ad77cb125bebf463edc7251",
    label: "Markdown",
    description: "Generic content block with a Markdown body.",
    icon: "article",
    targets: ["web"],
    props: {
        ...blockBase,
        body: { kind: "markdown", label: "Body", required: true },
    },
} as const satisfies IBlockTypeDef<IMarkdownBlock>;
