/**
 * @file A minimal XML reader for the e-invoice specs. It reads the output of the builders back into a tree
 * so the specs can assert paths and element order, and it throws on XML that is not well-formed. It knows
 * elements, attributes in double quotes, text, the five predefined entities and numeric character
 * references; it does not know comments, CDATA, DTDs or processing instructions other than the XML
 * declaration. It is a test helper, never used at runtime.
 */

export interface IReadElement {
    name: string;
    attributes: Record<string, string>;
    children: IReadElement[];
    /** the text of an element without child elements, "" when it has none */
    text: string;
}

const NAME = "[A-Za-z_][A-Za-z0-9_.:-]*";
const START_TAG = new RegExp(`^<(${NAME})((?:\\s+${NAME}\\s*=\\s*"[^"<]*")*)\\s*(/?)>`);
const END_TAG = new RegExp(`^</(${NAME})\\s*>`);
const ATTRIBUTE = new RegExp(`(${NAME})\\s*=\\s*"([^"<]*)"`, "g");

function decode(raw: string): string {
    if (/&(?!(amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);)/.test(raw)) {
        throw new Error(`Unescaped & in "${raw}"`);
    }
    return raw.replace(/&(amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);/g, (_match, entity: string) => {
        switch (entity) {
            case "amp": return "&";
            case "lt": return "<";
            case "gt": return ">";
            case "quot": return "\"";
            case "apos": return "'";
            default:
                return String.fromCodePoint(entity.startsWith("#x") ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10));
        }
    });
}

/** Reads a document into its root element. Throws when the XML is not well-formed. */
export function readXml(xml: string): IReadElement {
    let rest = xml.replace(/^﻿/, "").replace(/^<\?xml[^?]*\?>/, "");
    const stack: IReadElement[] = [];
    let root: IReadElement | undefined;
    let pendingText = "";

    while (rest.length > 0) {
        if (rest.startsWith("</")) {
            const match = END_TAG.exec(rest);
            const open = stack.pop();
            if (!match || !open || open.name !== match[1]) {
                throw new Error(`Unexpected end tag near "${rest.slice(0, 40)}"`);
            }
            if (open.children.length === 0) {
                open.text = decode(pendingText);
            } else if (pendingText.trim() !== "") {
                throw new Error(`Mixed content in <${open.name}>`);
            }
            pendingText = "";
            rest = rest.slice(match[0].length);
            continue;
        }
        if (rest.startsWith("<")) {
            const match = START_TAG.exec(rest);
            if (!match) {
                throw new Error(`Malformed tag near "${rest.slice(0, 40)}"`);
            }
            if (pendingText.trim() !== "") {
                throw new Error(`Text before <${match[1]}>`);
            }
            pendingText = "";
            const attributes: Record<string, string> = {};
            for (const attribute of match[2].matchAll(ATTRIBUTE)) {
                attributes[attribute[1]] = decode(attribute[2]);
            }
            const element: IReadElement = { name: match[1], attributes, children: [], text: "" };
            const parent = stack[stack.length - 1];
            if (parent) {
                parent.children.push(element);
            } else if (root) {
                throw new Error("More than one root element");
            } else {
                root = element;
            }
            if (match[3] !== "/") {
                stack.push(element);
            }
            rest = rest.slice(match[0].length);
            continue;
        }
        const next = rest.indexOf("<");
        const chunk = next === -1 ? rest : rest.slice(0, next);
        if (stack.length === 0 && chunk.trim() !== "") {
            throw new Error("Text outside the root element");
        }
        pendingText += chunk;
        rest = next === -1 ? "" : rest.slice(next);
    }
    if (stack.length > 0 || !root) {
        throw new Error("Unclosed elements at the end of the document");
    }
    return root;
}

/** All elements reached by a path of child names separated by "/", relative to the given element. */
export function findAll(from: IReadElement, path: string): IReadElement[] {
    let current: IReadElement[] = [from];
    for (const step of path.split("/")) {
        current = current.flatMap((element) => element.children.filter((child) => child.name === step));
    }
    return current;
}

/** The texts of all elements at the path. */
export function textsAt(from: IReadElement, path: string): string[] {
    return findAll(from, path).map((element) => element.text);
}

/** The text of the first element at the path, undefined when there is none. */
export function textAt(from: IReadElement, path: string): string | undefined {
    return findAll(from, path)[0]?.text;
}

/** The names of the direct children, in document order. */
export function childNames(element: IReadElement): string[] {
    return element.children.map((child) => child.name);
}
