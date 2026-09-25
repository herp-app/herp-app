import type { ITransformerRtfToText } from "../interfaces/interfaces.js";

/**
 * RTF → plain text conversion for text BLOBs written by legacy Windows
 * applications (`{\rtf1\ansi...}`). Deliberately small and lossy-by-design:
 * all formatting is dropped, only the readable text (with line breaks)
 * survives.
 *
 * Handled per RTF 1.x:
 *  - `\par` / `\line` → `\n`, `\tab` → `\t`
 *  - `\'hh` hex escapes decoded as cp1252 (the 0x80–0x9F specials mapped,
 *    everything else is latin1-identical)
 *  - `\uN` unicode escapes incl. the `\ucN` fallback-skip protocol
 *  - `\\` `\{` `\}` literal escapes
 *  - header/destination groups (`\fonttbl`, `\colortbl`, `\stylesheet`,
 *    `\info`, `\pict`, `\*`-destinations) skipped entirely
 *  - raw CR/LF in the RTF source ignored (they are file formatting, not text)
 *  - trailing NUL bytes stripped (C-string terminators in DB blobs)
 *
 * Non-RTF input passes through unchanged (NUL-stripped); non-string input is
 * returned as-is.
 */

/** cp1252 codepoints for the 0x80–0x9F range (else identical to latin1). */
const CP1252_HIGH: Record<number, number> = {
    0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026,
    0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160,
    0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019,
    0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
    0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153,
    0x9e: 0x017e, 0x9f: 0x0178,
};

const DESTINATIONS = new Set([
    "fonttbl", "colortbl", "stylesheet", "info", "pict", "object",
    "header", "footer", "generator", "themedata", "colorschememapping",
]);

function decodeCp1252(byte: number): string {
    return String.fromCharCode(CP1252_HIGH[byte] ?? byte);
}

/** Convert one RTF document string to plain text. Exported for tests. */
export function rtfToPlainText(rtf: string): string {
    const src = rtf.replace(/\u0000+/g, "");
    if (!/^\s*\{\\rtf/.test(src)) return src.trim();

    let out = "";
    let i = 0;
    /** Per-group state stack: the \ucN fallback-skip count. */
    const ucStack: number[] = [1];
    let uc = 1;
    /** How many fallback items to swallow after a \uN escape. */
    let pendingUcSkip = 0;
    /** Group-nesting depth of a skipped destination; 0 = not skipping. */
    let skipDepth = 0;

    const consumeHexEscape = (): string | undefined => {
        // caller sits on the backslash of \'hh
        const hex = src.slice(i + 2, i + 4);
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) return undefined;
        i += 4;
        return decodeCp1252(parseInt(hex, 16));
    };

    while (i < src.length) {
        const c = src[i];

        if (c === "{") {
            ucStack.push(uc);
            if (skipDepth > 0) skipDepth++;
            i++;
            continue;
        }
        if (c === "}") {
            uc = ucStack.pop() ?? 1;
            if (skipDepth > 0) skipDepth--;
            i++;
            continue;
        }
        if (c === "\r" || c === "\n") {
            i++;
            continue;
        }
        if (c !== "\\") {
            i++;
            if (skipDepth > 0) continue;
            if (pendingUcSkip > 0) {
                pendingUcSkip--;
                continue;
            }
            out += c;
            continue;
        }

        // backslash sequences
        const next = src[i + 1];
        if (next === "\\" || next === "{" || next === "}") {
            i += 2;
            if (skipDepth > 0) continue;
            if (pendingUcSkip > 0) {
                pendingUcSkip--;
                continue;
            }
            out += next;
            continue;
        }
        if (next === "'") {
            const decoded = consumeHexEscape();
            if (decoded === undefined) {
                i += 2; // malformed escape — drop it
                continue;
            }
            if (skipDepth > 0) continue;
            if (pendingUcSkip > 0) {
                pendingUcSkip--;
                continue;
            }
            out += decoded;
            continue;
        }
        if (next === "*") {
            // \* marks the whole enclosing group as an ignorable destination.
            if (skipDepth === 0) skipDepth = 1;
            i += 2;
            continue;
        }
        if (next === "~") {
            i += 2;
            if (skipDepth === 0) out += " ";
            continue;
        }

        const m = /^\\([a-zA-Z]+)(-?\d+)?( ?)/.exec(src.slice(i));
        if (!m) {
            i++; // lone backslash before something unexpected — drop it
            continue;
        }
        const word = m[1];
        const param = m[2] !== undefined ? parseInt(m[2], 10) : undefined;
        i += m[0].length;

        if (skipDepth > 0) continue;

        if (DESTINATIONS.has(word)) {
            // Destination group content is metadata, not text. The control
            // word sits right after its `{`, so the current group is depth 1.
            skipDepth = 1;
            continue;
        }
        if (word === "par" || word === "line") {
            out += "\n";
            continue;
        }
        if (word === "tab") {
            out += "\t";
            continue;
        }
        if (word === "uc") {
            uc = param ?? 1;
            continue;
        }
        if (word === "u" && param !== undefined) {
            out += String.fromCharCode(((param % 0x10000) + 0x10000) % 0x10000);
            pendingUcSkip = uc;
            continue;
        }
        // every other control word is formatting — ignored
    }

    // Normalise: strip trailing whitespace per line, collapse 3+ newlines,
    // trim the ends.
    return out
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/**
 * Transformer entry point. Direction filtering happens in the engine; the
 * conversion itself is direction-agnostic (though only toHerp makes sense —
 * plain text cannot be converted back into the original RTF).
 */
export default function rtfToText(
    _transformer: ITransformerRtfToText,
    valueToHandle: unknown,
): unknown {
    if (typeof valueToHandle !== "string") return valueToHandle;
    return rtfToPlainText(valueToHandle);
}
