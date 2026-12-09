/**
 * @file Translates the printed texts of a block document of the pdf app, so a template in another
 * language is derived from the one template and its layout is kept in one place only.
 *
 * Printed are the strings under `text`, `label`, `value` and `fallback` in the blocks and the page
 * (its running footer), and the words of a `labels` map. Its keys are printed text too when the
 * cell's text has words, because a key matches the printed text (`"Art. no. "` hides an empty
 * article number); under a text that is a binding alone they are data values.
 *
 * A string is split at its bindings (`{{…}}`); each piece between them is swapped for its entry in
 * the table, or stays. Classes, block types, formats, bindings, the declared sources and the
 * stylesheet are left as they are.
 */

/** A part of a block document: the JSON the pdf app stores. */
type Json = null | boolean | number | string | Array<Json> | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

/** Keys whose strings the pdf app prints. */
const PRINTED = new Set(["text", "label", "value", "fallback"]);

/** A binding, kept as one piece. The lookahead keeps a closing `}}}` in the binding. */
const BINDING = /(\{\{.*?\}\}(?!\}))/;

const isObject = (value: unknown): value is JsonObject =>
    typeof value === "object" && value !== null && !Array.isArray(value);

/** The pieces of a string between its bindings that hold a letter. */
const textPieces = (value: string): Array<string> =>
    value.split(BINDING).filter((piece) => !BINDING.test(piece) && /\p{L}/u.test(piece));

function translateString(value: string, texts: Readonly<Record<string, string>>): string {
    return value.split(BINDING).map((piece) => BINDING.test(piece) ? piece : texts[piece] ?? piece).join("");
}

/** Walks a part of the document; `printed` says whether its strings are printed. */
function walk(value: Json, texts: Readonly<Record<string, string>>, printed: boolean, onText: (piece: string) => void): Json {
    if (typeof value === "string") {
        if (!printed) return value;
        textPieces(value).forEach(onText);
        return translateString(value, texts);
    }
    if (Array.isArray(value)) return value.map((entry) => walk(entry, texts, printed, onText));
    if (!isObject(value)) return value;
    const result: JsonObject = {};
    // A labels key matches the printed text of its cell: a data value (`invoice`, `DE`) when the
    // text is a binding alone, the text with its words (`Art. no. `) when the text has words.
    const keysPrinted = typeof value.text === "string" && textPieces(value.text).length > 0;
    for (const [key, entry] of Object.entries(value)) {
        if (key === "labels" && isObject(entry)) {
            const labels: JsonObject = {};
            for (const [match, word] of Object.entries(entry)) {
                labels[walk(match, texts, keysPrinted, onText) as string] = walk(word, texts, true, onText);
            }
            result[key] = labels;
            continue;
        }
        result[key] = walk(entry, texts, PRINTED.has(key), onText);
    }
    return result;
}

/** The parts of a document that hold printed texts. */
const PRINTED_PARTS = ["blocks", "page"] as const;

/** A copy of `document` with its printed texts translated by `texts` and the given locale. */
export function translateDocument<T extends object>(document: T, texts: Readonly<Record<string, string>>, locale: string): T & { locale: string } {
    const source = document as Record<string, unknown>;
    const result: Record<string, unknown> = { ...source, locale };
    for (const part of PRINTED_PARTS) {
        if (source[part] !== undefined) result[part] = walk(source[part] as Json, texts, false, () => undefined);
    }
    return result as T & { locale: string };
}

/** Every printed text of `document` that holds a letter, once: what a table for it has to translate. */
export function printedTexts(document: object): Array<string> {
    const found = new Set<string>();
    const source = document as Record<string, unknown>;
    for (const part of PRINTED_PARTS) {
        if (source[part] !== undefined) walk(source[part] as Json, {}, false, (piece) => found.add(piece));
    }
    return [...found];
}
