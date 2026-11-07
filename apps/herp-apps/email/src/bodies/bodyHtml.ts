/**
 * @file How the html of a mail is shown in herp — browser code of the `mailHtmlBody` widget, kept
 * out of src/widgets/ so its rules are tested against a DOM (jsdom). `prepareBody` cleans the
 * parsed html: nothing that runs, loads by itself or navigates is left (scripts, frames, objects,
 * `<meta>`, `<base>`, `<link>`, event handler attributes, `ping`, links other than web, mail and
 * phone ones), and every link opens a new tab. It marks the quoted history at the end — from a
 * mail program's marker, else from the attribution line ("On … wrote:") — so the widget folds it
 * behind "…", and tells whether the mail shows pictures from the internet.
 * `frameDocument` builds the frame's document: a CSP that allows the mail's own styles and data
 * pictures only — pictures from the internet (tracking pixels among them) load only when asked
 * for —, no referrer, a white page whatever herp's theme.
 *
 * The frame is sandboxed without scripts (the widget); this cleaning is the second wall.
 */

/** A mail's html made ready for the frame. */
export interface IPreparedBody {
    /** The mail's own style elements of its head. */
    styles: string;
    /** The mail's body element, cleaned, the quote marked. */
    body: string;
    /** A quoted history is marked: the widget offers to show it. */
    hasQuote: boolean;
    /** The mail shows pictures from the internet, blocked until asked for. */
    externalImages: boolean;
}

/** What marks a node of the quoted history; the frame hides it until asked. */
export const QUOTE_ATTRIBUTE = "data-herp-quote";

/** Elements that run, load by themselves or navigate. */
const REMOVED = "script, iframe, frame, frameset, object, embed, applet, portal, meta, base, link";
/** Attributes that hold a url. */
const URL_ATTRIBUTES = ["href", "src", "srcset", "action", "formaction", "background", "poster", "data", "xlink:href"];
/** Where a link may lead. */
const LINK = /^(?:https?:|mailto:|tel:|#)/i;
/** A url to the internet (protocol-relative too). */
const WEB = /^\s*(?:https?:)?\/\//i;
const WEB_IN_CSS = /url\(\s*['"]?\s*(?:https?:)?\/\//i;
/** A script url, however it is spelled (control characters and blanks are ignored by the browser). */
const SCRIPT_URL = /^(?:javascript|vbscript|livescript):/i;

/** Where the quoted history begins: everything after it is the history. */
const HEADER_MARKERS = [".moz-cite-prefix", "#divRplyFwdMsg"];
/** The quoted history itself: folded when nothing but blanks follows it. */
const CONTAINER_MARKERS = ['blockquote[type="cite"]', ".gmail_quote", ".yahoo_quoted"];
/** Outlook's own header block: a top border above "Von:"/"From:". */
const OUTLOOK_BORDER = /border-top\s*:\s*solid\s+#(?:E1E1E1|B5C4DF)/i;
const OUTLOOK_HEADER = /^\s*(?:Von|From|De|Da)\s*:/i;
/** A forward is what the sender sends on, not history: it stays open. Outlook writes the same header
 *  above a forward as above a reply — its subject tells them apart. */
const FORWARD = /Forwarded message|Weitergeleitete Nachricht|Begin forwarded message|Anfang der weitergeleiteten Nachricht|(?:Betreff|Subject)\s*:\s*(?:WG|FW|Fwd)\s*:/i;
/** The line above a quote that names its writer ("Am … schrieb Name <address>:", "On … Name wrote:"). */
const ATTRIBUTION = /\b(?:schrieb|wrote|a écrit|escribió|ha scritto)\b[^]*:\s*$/i;
/** Such a line on its own, the way mail programs begin it — with a date: where a mail without a
 *  marker (herp's own reply, plain Outlook) begins its history, as ownText reads it in the text. */
const ATTRIBUTION_LINE = /^(?:Am|On|Le|El|Il)\s[^]*\d[^]*\b(?:schrieb|wrote|a écrit|escribió|ha scritto)\b[^]*:$/i;

const SHOW_ELEMENT_AND_TEXT = 0x1 | 0x4;

function isElement(node: Node): node is Element {
    return node.nodeType === 1;
}

function isBlankText(text: string | null): boolean {
    return !/\S/.test((text ?? "").replace(/ /g, " "));
}

/** A node that shows nothing: blanks, a comment, an element without text or picture. */
function isBlank(node: Node): boolean {
    if (node.nodeType === 8) return true;
    if (node.nodeType === 3) return isBlankText(node.textContent);
    if (!isElement(node)) return true;
    if (node.matches("img, picture, video, svg, table") || node.querySelector("img, picture, video, svg")) return false;
    return isBlankText(node.textContent);
}

/** The node and everything after it up to the end of the body: its following siblings and those of its ancestors. */
function fromHereOn(start: Node, body: HTMLElement): Node[] {
    const nodes: Node[] = [start];
    let node: Node | null = start;
    while (node && node !== body) {
        for (let next = node.nextSibling; next; next = next.nextSibling) nodes.push(next);
        node = node.parentNode;
    }
    return nodes;
}

/** Whether anything shows outside the given nodes — a mail that is nothing but a quote is shown whole. */
function showsOutside(body: HTMLElement, quote: Node[]): boolean {
    const inQuote = (node: Node) => quote.some((part) => part === node || part.contains(node));
    const walker = body.ownerDocument.createTreeWalker(body, SHOW_ELEMENT_AND_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const shows = node.nodeType === 3 ? !isBlankText(node.textContent) : isElement(node) && node.matches("img, picture, video, svg");
        if (shows && !inQuote(node)) return true;
    }
    return false;
}

function isMarker(element: Element): "header" | "container" | undefined {
    if (HEADER_MARKERS.some((selector) => element.matches(selector))) return "header";
    if (element.matches("div") && OUTLOOK_BORDER.test(element.getAttribute("style") ?? "") && OUTLOOK_HEADER.test(element.textContent ?? "")) return "header";
    if (CONTAINER_MARKERS.some((selector) => element.matches(selector))) return "container";
    return undefined;
}

/** Marks the nodes of a quote; the text among them is wrapped, so the frame can hide it. */
function mark(body: HTMLElement, quote: Node[]): void {
    for (const node of quote) {
        if (isElement(node)) {
            node.setAttribute(QUOTE_ATTRIBUTE, "");
        } else if (node.nodeType === 3 && !isBlankText(node.textContent)) {
            const span = body.ownerDocument.createElement("span");
            span.setAttribute(QUOTE_ATTRIBUTE, "");
            node.parentNode?.replaceChild(span, node);
            span.appendChild(node);
        }
    }
}

/** The innermost element holding nothing but an attribution line: the history begins there. */
function attributionLines(body: HTMLElement): Element[] {
    return Array.from(body.querySelectorAll("div, p, span, td, font")).filter((element) => {
        const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
        if (text.length > 300 || !ATTRIBUTION_LINE.test(text)) return false;
        return !Array.from(element.children).some((child) => (child.textContent ?? "").replace(/\s+/g, " ").trim() === text);
    });
}

/**
 * Marks the quoted history at the end of the body; false when there is none to fold. A mail
 * program's own marker first; a mail without one, from its attribution line on.
 */
function markQuote(body: HTMLElement): boolean {
    const selector = [...HEADER_MARKERS, ...CONTAINER_MARKERS, "div[style]"].join(", ");
    for (const marker of Array.from(body.querySelectorAll(selector))) {
        const kind = isMarker(marker);
        if (!kind || marker.closest(".moz-forward-container") || FORWARD.test((marker.textContent ?? "").slice(0, 1000))) continue;
        let start: Element = marker;
        if (kind === "header") {
            // Outlook's line and empty anchor right above its header belong to the history.
            while (start.previousElementSibling?.matches("hr, #appendonsend")) start = start.previousElementSibling;
        } else {
            if (!fromHereOn(marker, body).slice(1).every(isBlank)) continue;
            const above = marker.previousElementSibling;
            if (above && (above.textContent ?? "").length < 400 && ATTRIBUTION.test((above.textContent ?? "").trim())) start = above;
        }
        const quote = fromHereOn(start, body);
        if (!showsOutside(body, quote)) continue;
        mark(body, quote);
        return true;
    }
    for (const line of attributionLines(body)) {
        if (line.closest(".moz-forward-container")) continue;
        const quote = fromHereOn(line, body);
        if (!showsOutside(body, quote)) continue;
        mark(body, quote);
        return true;
    }
    return false;
}

/** Strips what runs or navigates from one element; true when it points at a picture on the internet. */
function cleanElement(element: Element): boolean {
    let external = false;
    for (const attribute of Array.from(element.attributes)) {
        const name = attribute.name.toLowerCase();
        const value = attribute.value.replace(/[\u0000- ]/g, "");
        if (name.startsWith("on") || name === "ping") {
            element.removeAttribute(attribute.name);
        } else if (URL_ATTRIBUTES.includes(name) && SCRIPT_URL.test(value)) {
            element.removeAttribute(attribute.name);
        } else if (name === "action" || name === "formaction") {
            element.removeAttribute(attribute.name);
        } else if (name === "style" && WEB_IN_CSS.test(attribute.value)) {
            external = true;
        } else if (["src", "srcset", "background", "poster"].includes(name) && WEB.test(attribute.value)) {
            external = true;
        }
    }
    if (element.matches("a[href]")) {
        const href = (element.getAttribute("href") ?? "").trim();
        if (!LINK.test(href)) {
            element.removeAttribute("href");
        } else if (!href.startsWith("#")) {
            element.setAttribute("target", "_blank");
            element.setAttribute("rel", "noopener noreferrer");
        }
    }
    return external;
}

/** Cleans a parsed mail (DOMParser, `text/html`) in place and serializes what the frame shows. */
export function prepareBody(doc: Document): IPreparedBody {
    for (const element of Array.from(doc.querySelectorAll(REMOVED))) element.remove();
    let externalImages = false;
    for (const element of Array.from(doc.querySelectorAll("*"))) {
        if (cleanElement(element)) externalImages = true;
    }
    const styles = Array.from(doc.querySelectorAll("head style"));
    if (styles.some((style) => WEB_IN_CSS.test(style.textContent ?? "")) || Array.from(doc.body.querySelectorAll("style")).some((style) => WEB_IN_CSS.test(style.textContent ?? ""))) {
        externalImages = true;
    }
    const hasQuote = markQuote(doc.body);
    return {
        styles: styles.map((style) => style.outerHTML).join(""),
        body: doc.body.outerHTML,
        hasQuote,
        externalImages,
    };
}

/** The frame's document: the CSP first, then herp's base styles, the mail's, the quote hidden unless shown, and the mail. */
export function frameDocument(body: IPreparedBody, options: { showQuote: boolean; loadImages: boolean }): string {
    const pictures = options.loadImages ? "data: https: http:" : "data:";
    const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src ${pictures}; font-src data:`;
    const base = [
        ":root{color-scheme:light}",
        "html{overflow-x:auto}",
        "html,body{margin:0;background:#fff;color:#000}",
        "body{padding:12px;font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;overflow-wrap:anywhere}",
        "img{max-width:100%;height:auto}",
    ].join("");
    const hidden = options.showQuote ? "" : `<style>[${QUOTE_ATTRIBUTE}]{display:none!important}</style>`;
    return "<!doctype html><html><head><meta charset=\"utf-8\">"
        + `<meta http-equiv="Content-Security-Policy" content="${csp}">`
        + "<meta name=\"referrer\" content=\"no-referrer\"><base target=\"_blank\">"
        + `<style>${base}</style>${body.styles}${hidden}`
        + `</head>${body.body}</html>`;
}
