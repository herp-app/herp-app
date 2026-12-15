/**
 * @file Key paths in the text of a YAML document, read from the indentation of its lines (the
 * document may be mid-edit and not parse). `enclosingKeyPath` gives the keys that enclose a key,
 * `referenceKeyAt` the key whose value sits at a column, with that path. The key completion, the
 * hid completion and the diagnostics read positions through these, so they agree on where a key
 * sits. No vscode import: the smoke script runs it directly.
 */

const KEY = "[A-Za-z_][A-Za-z0-9_]*";

/** The key whose value sits at a position, and the keys that enclose it (outermost first). */
export interface KeyAtPosition {
    key: string;
    path: string[];
}

function leadingSpaces(text: string): number {
    const m = /^( *)/.exec(text);
    return m ? m[1].length : 0;
}

/** The first line of the YAML document `line` belongs to: the line after the nearest `---` at or above it. */
export function documentStart(lines: ReadonlyArray<string>, line: number): number {
    for (let i = line; i >= 0; i--) {
        if (/^---\s*$/.test(lines[i] ?? "")) return i + 1;
    }
    return 0;
}

/**
 * The keys that enclose the key starting at `keyColumn` on `line`, outermost first, found by
 * walking back through the shallower lines of the document. A list entry adds the step `items`,
 * so the path walks the schema like `fieldsAt` does (`viewType.table.columns.items`). A key that
 * follows the hyphen of its own line (`- key: value`) sits in a list entry too. A key at the
 * column of the hyphen is the list's position itself (where the key completion offers the keys
 * of a new entry).
 */
export function enclosingKeyPath(lines: ReadonlyArray<string>, line: number, keyColumn: number, docStart = documentStart(lines, line)): string[] {
    const path: string[] = [];
    let neededIndent = keyColumn;
    const own = lines[line] ?? "";
    const ownIndent = leadingSpaces(own);
    if (/^\s*-\s/.test(own) && ownIndent < keyColumn) {
        path.unshift("items");
        neededIndent = ownIndent;
    }
    for (let i = line - 1; i >= docStart; i--) {
        const text = lines[i] ?? "";
        if (text.trim().length === 0) continue;
        const indent = leadingSpaces(text);
        // Hyphenated list item lines look like `   - key: value` or `   - value`. The `-` is at
        // column `indent`, the key (if any) at indent + 2. That key is a parent of the position
        // only when the position is deeper than the key; at the same column it is a sibling.
        if (/^\s*-\s/.test(text) && indent < neededIndent) {
            if (indent + 2 < neededIndent) {
                const km = new RegExp(`^\\s*-\\s+(${KEY})\\s*:`).exec(text);
                if (km) path.unshift(km[1]);
            }
            path.unshift("items");
            neededIndent = indent;
            continue;
        }
        if (indent < neededIndent) {
            const keyMatch = new RegExp(`^\\s*(${KEY})\\s*:`).exec(text);
            if (keyMatch) {
                path.unshift(keyMatch[1]);
                neededIndent = indent;
            }
        }
    }
    return path;
}

/**
 * The keys that enclose the key at `keyColumn` of `line`, also when the key sits inside a flow
 * collection of the line's first key (`fields: { feature: … }`, `requires: [{ bundle: … }]`):
 * then that first key encloses it, and a `[` before it adds `items`.
 */
function keyPathOf(lines: ReadonlyArray<string>, line: number, keyColumn: number): string[] {
    const text = lines[line] ?? "";
    const first = new RegExp(`^(\\s*(?:-\\s+)?)(${KEY})\\s*:`).exec(text);
    if (first && keyColumn > first[1].length) {
        const firstColumn = first[1].length;
        const inList = text.slice(firstColumn, keyColumn).includes("[");
        return [...enclosingKeyPath(lines, line, firstColumn), first[2], ...(inList ? ["items"] : [])];
    }
    return enclosingKeyPath(lines, line, keyColumn);
}

/**
 * The key whose value sits at `column` of `line`: `key: <value>`, `- key: <value>`, or an entry
 * `- <value>` of a list under a line `key:`. Undefined at any other position.
 */
export function referenceKeyAt(lines: ReadonlyArray<string>, line: number, column: number): KeyAtPosition | undefined {
    const text = lines[line] ?? "";
    const before = text.slice(0, column);
    const inline = new RegExp(`(?:^|\\s|-)\\s*(${KEY})\\s*:\\s*$`).exec(before);
    if (inline) {
        const keyColumn = inline.index + inline[0].indexOf(inline[1]);
        return { key: inline[1], path: keyPathOf(lines, line, keyColumn) };
    }
    if (/^\s*-\s*$/.test(before)) {
        // The list's key is on the nearest shallower line above.
        const indent = leadingSpaces(text);
        for (let i = line - 1; i >= 0; i--) {
            const parent = lines[i] ?? "";
            if (leadingSpaces(parent) >= indent) continue;
            const m = new RegExp(`^\\s*(${KEY})\\s*:\\s*$`).exec(parent);
            return m ? { key: m[1], path: keyPathOf(lines, i, leadingSpaces(parent)) } : undefined;
        }
    }
    return undefined;
}
