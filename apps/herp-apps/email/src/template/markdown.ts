import type StateCore from "markdown-it/lib/rules_core/state_core.mjs";
import type StateInline from "markdown-it/lib/rules_inline/state_inline.mjs";
import type Token from "markdown-it/lib/token.mjs";
import MarkdownIt from "markdown-it";
import { safeHref } from "./links.js";

/**
 * @file Markdown to mail html, for the markdown block of the mail renderer
 * (for example the answer typed in the reply form).
 *
 * The html is safe to put into the mail as it is:
 * - Raw html in the markdown is off, so a `<script>` stays text. The one
 *   exception is `<u>` and `</u>` without attributes, because the markdown
 *   editor of the form writes underlined text that way. They only count as a
 *   pair in the same paragraph; a lone one stays text, so an open `<u>` can
 *   never underline the rest of the mail.
 * - A link stays a link only when it is http(s), mailto or tel (safeHref).
 *   Any other link keeps its text and loses the link. An address found in the
 *   text (www.example.org) is marked, so the plain-text part writes it once.
 * - Images are not drawn, only their alt text. Pictures in a mail come from
 *   image blocks with assets.
 *
 * Every tag gets inline styles, because many clients drop a style sheet: small
 * margins, modest headings, a grey line left of a quote. The font goes on
 * every element that holds text, as Outlook does not always pass it on.
 * A single line break in the text is a line break in the mail, as people
 * expect from a mail program.
 */

/** What the markdown takes over from the mail around it. */
export interface IMarkdownLook {
    /** Font family of the cell the markdown sits in. */
    fontFamily?: string;
    /** Font size of that cell, for example "14px". */
    fontSize?: string;
    /** Text colour of that cell; tables repeat it, as a nested table in Outlook does not inherit it. */
    color?: string;
    /** Link colour of the page, when it sets one. */
    link?: string;
}

type Css = Readonly<Record<string, string>>;

const MONO = "Menlo, Consolas, 'Courier New', monospace";
const LINE = "#dddddd";
/** Room below a paragraph, a list, a quote. The last block of the markdown has none, the block frame adds its own. */
const ROOM = "12px";

const HEADING: Readonly<Record<string, string>> = { h1: "20px", h2: "18px", h3: "16px", h4: "14px", h5: "14px", h6: "14px" };

/** Marks a link found in the text: the plain-text part writes only its text, which is the address already. */
export const AUTO_LINK_FORMAT = "autoLink";

/** A css value from the template is only taken when it cannot end the declaration or the attribute. */
const UNSAFE_CSS = /[;{}<>"\\]/;

const md = createMarkdown();

/** Markdown as mail html; empty when the markdown has nothing to show. */
export function markdownToHtml(source: string, look: IMarkdownLook = {}): string {
    if (source.trim().length === 0) return "";
    return md.render(source, { look }).trim();
}

function createMarkdown(): MarkdownIt {
    const markdown = new MarkdownIt("default", { html: false, linkify: true, typographer: false, breaks: true, xhtmlOut: true });
    // Every link is parsed as a link, so an unsafe one can keep its text (see dropUnsafeLinks).
    markdown.validateLink = () => true;
    markdown.inline.ruler.before("html_inline", "underline", underline);
    markdown.core.ruler.push("mail_underline", pairUnderline);
    markdown.core.ruler.push("mail_links", checkLinks);
    markdown.core.ruler.push("mail_styles", addStyles);
    markdown.renderer.rules.image = (tokens, index) => markdown.utils.escapeHtml(altText(tokens[index].children ?? []));
    markdown.renderer.rules.code_block = (tokens, index) => pre(markdown, tokens[index]);
    markdown.renderer.rules.fence = (tokens, index) => pre(markdown, tokens[index]);
    return markdown;
}

/** `<u>` and `</u>` exactly, as the editor writes underlined text. Nothing else of html gets through. */
function underline(state: StateInline, silent: boolean): boolean {
    const rest = state.src.slice(state.pos, state.pos + 4);
    const tag = rest.startsWith("<u>") ? "<u>" : rest.startsWith("</u>") ? "</u>" : undefined;
    if (!tag) return false;
    if (!silent) state.push("html_inline", "", 0).content = tag;
    state.pos += tag.length;
    return true;
}

const isUnderline = (token: Token) => token.type === "html_inline" && (token.content === "<u>" || token.content === "</u>");

/**
 * Keeps `<u>` and `</u>` only as a pair at the same level of one paragraph (not across the end of a
 * bold, for example). Every other one becomes text again, which the renderer escapes.
 */
function pairUnderline(state: StateCore): void {
    for (const block of state.tokens) {
        if (block.type !== "inline" || !block.children) continue;
        const open: Token[] = [];
        const lone: Token[] = [];
        // An open <u> deeper than where the text goes on can never be closed.
        const leave = (level: number) => {
            while (open.length > 0 && open[open.length - 1].level > level) lone.push(open.pop()!);
        };
        for (const token of block.children) {
            if (token.nesting === -1) leave(token.level);
            if (!isUnderline(token)) continue;
            if (token.content === "<u>") {
                open.push(token);
                continue;
            }
            leave(token.level);
            const opening = open[open.length - 1];
            if (opening && opening.level === token.level) open.pop();
            else lone.push(token);
        }
        for (const token of [...lone, ...open]) token.type = "text";
    }
}

/**
 * A link a mail may not carry keeps its text and loses the link. Links do not nest, so the next close
 * is its own. A link found in the text gets its mark for the plain-text part.
 */
function checkLinks(state: StateCore): void {
    for (const block of state.tokens) {
        if (block.type !== "inline" || !block.children) continue;
        const kept: Token[] = [];
        let dropping = false;
        for (const token of block.children) {
            if (token.type === "link_open" && safeHref(token.attrGet("href") ?? "") === undefined) {
                dropping = true;
                continue;
            }
            if (token.type === "link_open" && token.markup === "linkify") token.attrSet("data-text-format", AUTO_LINK_FORMAT);
            if (token.type === "link_close" && dropping) {
                dropping = false;
                continue;
            }
            kept.push(token);
        }
        block.children = kept;
    }
}

function lookOf(state: StateCore): IMarkdownLook {
    const env: unknown = state.env;
    if (typeof env !== "object" || env === null || !("look" in env)) return {};
    const look: unknown = env.look;
    return typeof look === "object" && look !== null ? look : {};
}

function cssValue(value: string | undefined): string | undefined {
    const trimmed = value?.trim();
    return trimmed && !UNSAFE_CSS.test(trimmed) ? trimmed : undefined;
}

/** The font of the cell, repeated on each element that holds text. */
function font(look: IMarkdownLook, size?: string): Css {
    const family = cssValue(look.fontFamily);
    const fontSize = size ?? cssValue(look.fontSize);
    return { ...(family ? { "font-family": family } : {}), ...(fontSize ? { "font-size": fontSize } : {}) };
}

/** The inline style of one tag; `last` is the last block of the markdown, which needs no room below. */
function styleOf(tag: string, look: IMarkdownLook, depth: number, last: boolean): Css | undefined {
    const room = last ? "0" : ROOM;
    switch (tag) {
        case "p":
            return { margin: `0 0 ${room}`, ...font(look) };
        case "ul":
        case "ol":
            // Outlook ignores the padding of a list, but not its margin.
            return depth > 1 ? { margin: "4px 0 0 24px", padding: "0" } : { margin: `0 0 ${room} 24px`, padding: "0" };
        case "li":
            return { margin: "0 0 4px", ...font(look) };
        case "h1":
        case "h2":
        case "h3":
        case "h4":
        case "h5":
        case "h6":
            return { margin: `0 0 ${last ? "0" : "8px"}`, ...font(look, HEADING[tag]), "line-height": "1.3", "font-weight": "600" };
        case "blockquote":
            return { margin: `0 0 ${room}`, padding: "0 0 0 12px", "border-left": `3px solid ${LINE}` };
        case "hr":
            return { margin: `0 0 ${room}`, border: "0", "border-top": `1px solid ${LINE}`, height: "0" };
        case "pre":
            return { margin: `0 0 ${room}`, "font-family": MONO, "font-size": "13px", "white-space": "pre-wrap", "word-wrap": "break-word" };
        case "code":
            return { "font-family": MONO, "font-size": "13px" };
        case "table":
            return { margin: `0 0 ${room}`, "border-collapse": "collapse" };
        case "th":
        case "td": {
            const color = cssValue(look.color);
            return {
                padding: "4px 8px",
                border: `1px solid ${LINE}`,
                ...font(look),
                ...(color ? { color } : {}),
                ...(tag === "th" ? { "font-weight": "600" } : {}),
            };
        }
        case "a": {
            const link = cssValue(look.link);
            return link ? { color: link } : undefined;
        }
        default:
            return undefined;
    }
}

function serialize(css: Css): string {
    return Object.entries(css).map(([key, value]) => `${key}:${value}`).join(";");
}

/** Puts the inline style on a token, after one markdown-it set itself (a table cell's text-align). */
function setStyle(token: Token, css: Css | undefined): void {
    if (!css) return;
    const own = token.attrGet("style");
    token.attrSet("style", own ? `${own};${serialize(css)}` : serialize(css));
}

/** The index of the last block at the top level: it needs no room below. */
function lastTopBlock(tokens: Token[]): number {
    for (let index = tokens.length - 1; index >= 0; index--) {
        const token = tokens[index];
        if (token.level === 0 && token.nesting !== -1 && token.type !== "inline") return index;
    }
    return -1;
}

function addStyles(state: StateCore): void {
    const look = lookOf(state);
    const last = lastTopBlock(state.tokens);
    let depth = 0;
    for (const [index, token] of state.tokens.entries()) {
        const list = token.type === "bullet_list_open" || token.type === "ordered_list_open";
        if (list) depth++;
        if (token.type === "bullet_list_close" || token.type === "ordered_list_close") depth--;
        if (token.nesting !== -1 && token.type !== "inline") {
            // A code block's token is tagged "code", but it is drawn as one <pre> (see pre).
            const tag = token.type === "fence" || token.type === "code_block" ? "pre" : token.tag;
            setStyle(token, styleOf(tag, look, depth, index === last));
        }
        for (const child of token.children ?? []) {
            if (child.type === "link_open" || child.type === "code_inline") setStyle(child, styleOf(child.tag, look, depth, false));
        }
    }
}

/** A code block as one `<pre>` with its style; the language name of a fence is not needed in a mail. */
function pre(markdown: MarkdownIt, token: Token): string {
    const style = token.attrGet("style");
    const attributes = style ? ` style="${markdown.utils.escapeHtml(style)}"` : "";
    return `<pre${attributes}>${markdown.utils.escapeHtml(token.content.replace(/\n$/, ""))}</pre>\n`;
}

/** The text of an image's alt: what it shows instead of the picture. */
function altText(children: Token[]): string {
    return children.map((child) => (child.type === "image" ? altText(child.children ?? []) : child.content)).join("");
}
