/**
 * @file The XMP metadata packet of a document, and the check of the
 * descriptions a caller adds to it.
 *
 * The app writes the packet itself: the PDF/A identification (pdfaid), the
 * title (dc:title), the dates (xmp:CreateDate, ModifyDate, MetadataDate) and
 * the producer (pdf:Producer) — the same values the info dictionary gets, as
 * PDF/A wants both to agree. A caller adds its own rdf:Description elements
 * (for example the Factur-X schema with its PDF/A extension schema), and they
 * go into rdf:RDF unchanged. The app knows no schema of a caller.
 *
 * There is no XML parser in the app, so the check is a small tokenizer: it
 * finds what would break the packet (not well-formed XML, a second packet,
 * a doctype, a property the app writes itself, a description about another
 * subject), not every rule of RDF. veraPDF in scripts/check-pdfa.sh checks
 * the rest.
 */

/** The PDF/A part and conformance of a document, e.g. 3 and "B". */
export interface IPdfAIdentification {
    part: number;
    conformance: string;
}

export interface IXmpPacket {
    /** Written as pdfaid:part and pdfaid:conformance; left out for a document that is no PDF/A. */
    pdfa?: IPdfAIdentification;
    title: string;
    producer: string;
    /** Creation, modification and metadata date: the document is made in one go. */
    date: Date;
    /** The caller's rdf:Description elements, checked with checkXmpFragment. */
    fragment?: string;
}

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const XML = "http://www.w3.org/XML/1998/namespace";
const PDFAID = "http://www.aiim.org/pdfa/ns/id/";
const DC = "http://purl.org/dc/elements/1.1/";
const XMP = "http://ns.adobe.com/xap/1.0/";
const PDF = "http://ns.adobe.com/pdf/1.3/";

/** The properties the app writes itself, by namespace: a second value would contradict it. */
const RESERVED: Record<string, { prefix: string; names?: string[] }> = {
    [PDFAID]: { prefix: "pdfaid" },
    [DC]: { prefix: "dc", names: ["title"] },
    [XMP]: { prefix: "xmp", names: ["CreateDate", "ModifyDate", "MetadataDate"] },
    [PDF]: { prefix: "pdf", names: ["Producer"] },
};

/** Room for a later in-place edit of the packet, as the XMP specification recommends. */
const PADDING = `${" ".repeat(99)}\n`.repeat(20);

/** A date to the second in UTC, as XMP writes it: 2026-12-07T08:46:53+00:00. */
export function xmpDate(date: Date): string {
    return `${date.toISOString().slice(0, 19)}+00:00`;
}

/** The same date as the info dictionary writes it: D:20261207084653+00'00'. */
export function pdfDate(date: Date): string {
    return `D:${date.toISOString().slice(0, 19).replace(/[-:T]/g, "")}+00'00'`;
}

function escapeXml(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

/** The whole packet, ready to be the document's metadata stream (UTF-8). */
export function xmpPacket(packet: IXmpPacket): string {
    const date = xmpDate(packet.date);
    const descriptions = [
        packet.pdfa
            ? `<rdf:Description rdf:about="" xmlns:pdfaid="${PDFAID}">`
                + `<pdfaid:part>${packet.pdfa.part}</pdfaid:part>`
                + `<pdfaid:conformance>${escapeXml(packet.pdfa.conformance)}</pdfaid:conformance>`
                + "</rdf:Description>"
            : undefined,
        `<rdf:Description rdf:about="" xmlns:dc="${DC}">`
            + `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(packet.title)}</rdf:li></rdf:Alt></dc:title>`
            + "</rdf:Description>",
        `<rdf:Description rdf:about="" xmlns:xmp="${XMP}">`
            + `<xmp:CreateDate>${date}</xmp:CreateDate>`
            + `<xmp:ModifyDate>${date}</xmp:ModifyDate>`
            + `<xmp:MetadataDate>${date}</xmp:MetadataDate>`
            + "</rdf:Description>",
        `<rdf:Description rdf:about="" xmlns:pdf="${PDF}">`
            + `<pdf:Producer>${escapeXml(packet.producer)}</pdf:Producer>`
            + "</rdf:Description>",
        packet.fragment,
    ].filter((description): description is string => description !== undefined);

    return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
<rdf:RDF xmlns:rdf="${RDF}">
${descriptions.join("\n")}
</rdf:RDF>
</x:xmpmeta>
${PADDING}<?xpacket end="w"?>`;
}


/**
 * One piece of the fragment: a comment, a CDATA section, a processing
 * instruction, a declaration, an end tag, a start tag (name, attributes,
 * self-closing slash), text, or a "<" that starts nothing valid.
 */
const TOKEN = [
    "<!--[\\s\\S]*?-->",
    "(<!\\[CDATA\\[[\\s\\S]*?\\]\\]>)",
    "(<\\?[\\s\\S]*?\\?>)",
    "(<![^>]*>)",
    "<\\/([^\\s>]+)\\s*>",
    "<([^\\s/>!?]+)((?:\\s+[^\\s=/>]+\\s*=\\s*(?:\"[^\"<]*\"|'[^'<]*'))*)\\s*(\\/?)>",
    "([^<]+)",
    "(<)",
].join("|");

const ATTRIBUTE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Every & starts one of the five entities or a character reference. */
const BAD_AMPERSAND = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;

/** An element on the way down: its name and the prefixes it declares. */
interface IOpenElement {
    name: string;
    namespaces: Map<string, string>;
}

class FragmentError extends Error {}

/** The namespace of a prefix, looked up from the innermost element outwards. */
function namespaceOf(prefix: string, open: IOpenElement[]): string {
    for (let index = open.length - 1; index >= 0; index -= 1) {
        const uri = open[index]?.namespaces.get(prefix);
        if (uri !== undefined) return uri;
    }
    if (prefix === "rdf") return RDF;
    if (prefix === "xml") return XML;
    throw new FragmentError(`xmp is not well-formed XML: the prefix "${prefix}" is not declared`);
}

/** Namespace and local name of a qualified name; undefined namespace for an unprefixed attribute. */
function resolve(name: string, open: IOpenElement[], attribute: boolean): { uri?: string; local: string } {
    const colon = name.indexOf(":");
    if (colon < 0) {
        return { uri: attribute ? undefined : namespaceOf("", open), local: name };
    }
    return { uri: namespaceOf(name.slice(0, colon), open), local: name.slice(colon + 1) };
}

/** Refuses a property the app writes itself. */
function checkReserved(uri: string | undefined, local: string): void {
    const reserved = uri === undefined ? undefined : RESERVED[uri];
    if (reserved && (!reserved.names || reserved.names.includes(local))) {
        throw new FragmentError(`xmp must not set ${reserved.prefix}:${local}: the app writes it itself`);
    }
}

function checkText(text: string): void {
    if (BAD_AMPERSAND.test(text)) {
        throw new FragmentError("xmp is not well-formed XML: an & that starts no entity (write &amp;)");
    }
}

/** A start tag: its namespaces, its place, its name and its property attributes. */
function openElement(name: string, attributes: string, open: IOpenElement[]): IOpenElement {
    const element: IOpenElement = { name, namespaces: new Map() };
    const pairs: Array<[string, string]> = [];
    for (const match of attributes.matchAll(ATTRIBUTE)) {
        const [, key = "", double, single] = match;
        const value = double ?? single ?? "";
        checkText(value);
        if (key === "xmlns") element.namespaces.set("", value);
        else if (key.startsWith("xmlns:")) element.namespaces.set(key.slice(6), value);
        else pairs.push([key, value]);
    }
    const scope = [...open, element];

    const { uri, local } = resolve(name, scope, false);
    if (open.length === 0) {
        if (uri !== RDF || local !== "Description") throw new FragmentError(ONLY_DESCRIPTIONS);
    } else {
        checkReserved(uri, local);
    }
    let about: string | undefined;
    for (const [key, value] of pairs) {
        const attribute = resolve(key, scope, true);
        if (attribute.uri === RDF && attribute.local === "about") about = value;
        if (attribute.uri !== RDF && attribute.uri !== XML) checkReserved(attribute.uri, attribute.local);
    }
    // XMP requires rdf:about on a description, and PDF/A the same value on all of them.
    if (open.length === 0 && about !== "") {
        throw new FragmentError(`xmp: every description needs rdf:about="", as the app's own have`
            + (about === undefined ? "" : ` (found "${about}")`));
    }
    return element;
}

const ONLY_DESCRIPTIONS = "xmp may hold only rdf:Description elements: the app writes the packet, "
    + "x:xmpmeta, rdf:RDF and its own descriptions around them";

/**
 * Why the caller's descriptions cannot go into the packet, or undefined when
 * they can. The text names the problem so the node can fail with it.
 */
export function checkXmpFragment(fragment: string): string | undefined {
    if (fragment.trim().length === 0) return "xmp is empty";
    if (/<\?xpacket|<(?:[\w.-]+:)?xmpmeta[\s>/]|<(?:[\w.-]+:)?RDF[\s>/]/.test(fragment)) return ONLY_DESCRIPTIONS;

    // Sticky: each token starts where the last one ended, so nothing is skipped.
    const token = new RegExp(TOKEN, "y");
    const open: IOpenElement[] = [];
    let descriptions = 0;
    try {
        while (token.lastIndex < fragment.length) {
            const match = token.exec(fragment);
            if (!match) throw new FragmentError("xmp is not well-formed XML");
            const [, cdata, instruction, declaration, end, start, attributes = "", selfClosing, text, stray] = match;
            if (instruction !== undefined) throw new FragmentError("xmp must not hold a processing instruction");
            if (declaration !== undefined) throw new FragmentError("xmp must not hold a doctype or an entity declaration");
            if (stray !== undefined) throw new FragmentError("xmp is not well-formed XML: a < that starts no tag (write &lt;)");
            if ((cdata !== undefined || text?.trim()) && open.length === 0) throw new FragmentError(ONLY_DESCRIPTIONS);
            if (text !== undefined) checkText(text);
            if (start !== undefined) {
                const element = openElement(start, attributes, open);
                if (open.length === 0) descriptions += 1;
                if (selfClosing !== "/") open.push(element);
            }
            if (end !== undefined) {
                const element = open.pop();
                if (element?.name !== end) {
                    throw new FragmentError(`xmp is not well-formed XML: </${end}> closes ${element ? `<${element.name}>` : "nothing"}`);
                }
            }
        }
        if (open.length > 0) {
            throw new FragmentError(`xmp is not well-formed XML: <${open[open.length - 1]?.name}> is not closed`);
        }
    } catch (e) {
        if (e instanceof FragmentError) return e.message;
        throw e;
    }
    return descriptions === 0 ? ONLY_DESCRIPTIONS : undefined;
}
