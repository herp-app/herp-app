/**
 * @file A small XML writer for the CII builder: elements are built as a tree, optional elements without
 * a value drop out by themselves (no empty elements, PEPPOL-EN16931-R008), and the tree is serialized
 * with escaping and two-space indentation. No XML library is needed for this one-way output.
 */

export interface IXmlElement {
    name: string;
    attributes: Array<[string, string]>;
    children: IXmlElement[];
    /** text content of a leaf; an element has either text or children */
    text?: string;
}

/** What may be passed as children: elements, left-out values and nested lists of them. */
export type XmlChild = IXmlElement | null | undefined | false | XmlChild[];

/** Characters XML 1.0 cannot carry (control characters other than tab, line feed and carriage return). */
// eslint-disable-next-line no-control-regex
const INVALID_XML_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

function clean(value: string): string {
    return value.replace(/\r\n?/g, "\n").replace(INVALID_XML_CHARACTERS, "");
}

/** Escapes text content. */
export function escapeXmlText(value: string): string {
    return clean(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Escapes an attribute value written in double quotes. */
export function escapeXmlAttribute(value: string): string {
    return escapeXmlText(value).replace(/"/g, "&quot;").replace(/\n/g, "&#10;").replace(/\t/g, "&#9;");
}

function flatten(children: XmlChild[]): IXmlElement[] {
    const result: IXmlElement[] = [];
    for (const child of children) {
        if (Array.isArray(child)) {
            result.push(...flatten(child));
        } else if (child) {
            result.push(child);
        }
    }
    return result;
}

function toAttributes(attributes: Record<string, string | undefined> | undefined): Array<[string, string]> {
    if (!attributes) {
        return [];
    }
    return Object.entries(attributes).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== "");
}

/** An element that is always written, even without children. */
export function keep(name: string, ...children: XmlChild[]): IXmlElement {
    return { name, attributes: [], children: flatten(children) };
}

/** A container element; it drops out when none of its children is there. */
export function el(name: string, ...children: XmlChild[]): IXmlElement | null {
    const element = keep(name, ...children);
    return element.children.length > 0 ? element : null;
}

/** A container element with attributes; it drops out when none of its children is there. */
export function elWith(name: string, attributes: Record<string, string | undefined>, ...children: XmlChild[]): IXmlElement | null {
    const element = el(name, ...children);
    if (element) {
        element.attributes = toAttributes(attributes);
    }
    return element;
}

/** A leaf with text; it drops out when the value is missing or blank. */
export function leaf(name: string, value: string | undefined, attributes?: Record<string, string | undefined>): IXmlElement | null {
    if (value === undefined || value.trim() === "") {
        return null;
    }
    return { name, attributes: toAttributes(attributes), children: [], text: value };
}

function writeElement(element: IXmlElement, indent: string, lines: string[]): void {
    const attributes = element.attributes.map(([key, value]) => ` ${key}="${escapeXmlAttribute(value)}"`).join("");
    if (element.text !== undefined) {
        lines.push(`${indent}<${element.name}${attributes}>${escapeXmlText(element.text)}</${element.name}>`);
        return;
    }
    if (element.children.length === 0) {
        lines.push(`${indent}<${element.name}${attributes}/>`);
        return;
    }
    lines.push(`${indent}<${element.name}${attributes}>`);
    for (const child of element.children) {
        writeElement(child, `${indent}  `, lines);
    }
    lines.push(`${indent}</${element.name}>`);
}

/** Serializes the tree as a UTF-8 document with an XML declaration. */
export function serializeXml(root: IXmlElement): string {
    return `<?xml version="1.0" encoding="UTF-8"?>\n${serializeFragment(root)}`;
}

/** Serializes the elements without an XML declaration. */
export function serializeFragment(...elements: IXmlElement[]): string {
    const lines: string[] = [];
    for (const element of elements) {
        writeElement(element, "", lines);
    }
    return `${lines.join("\n")}\n`;
}
