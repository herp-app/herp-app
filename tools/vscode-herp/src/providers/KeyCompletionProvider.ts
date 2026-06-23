import * as vscode from "vscode";
import * as yaml from "js-yaml";
import { ConfigIndex } from "../index/ConfigIndex";
import { fieldsAt, FieldDef } from "../schema/registry";

/**
 * Suggests the keys still available at the current YAML path of the cursor,
 * derived from the extracted runtime schema.
 *
 * The provider triggers in three situations:
 *   - the cursor is at the start of a line (indentation already typed, no key yet)
 *   - the cursor is mid-word at a key position (indented, no `:` on the line yet)
 *   - the user explicitly invokes completion (Ctrl+Space) anywhere on a key line
 *
 * It computes the cursor's parent path by walking back through the lines based
 * on indentation, including list-item (`-`) descents which inject an "items"
 * step automatically.
 */
export class KeyCompletionProvider implements vscode.CompletionItemProvider {
    constructor(private index: ConfigIndex) {}

    provideCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position,
        _token: vscode.CancellationToken,
        _context: vscode.CompletionContext,
    ): vscode.ProviderResult<vscode.CompletionList | vscode.CompletionItem[]> {
        if (!isKeyPosition(document, position)) return undefined;

        const docInfo = this.detectDoc(document, position.line);
        if (!docInfo?.type) return undefined;

        const path = computePath(document, position);
        const candidates = fieldsAt(docInfo.type, path, { fieldType: docInfo.fieldType });
        if (!candidates || candidates.length === 0) return undefined;

        const presentKeys = collectSiblingKeys(document, position);
        const items = candidates
            .filter((f) => !presentKeys.has(f.key))
            .map((f) => buildCompletionItem(f, position));
        if (items.length === 0) return undefined;
        const list = new vscode.CompletionList(items, false);
        return list;
    }

    private detectDoc(document: vscode.TextDocument, line: number): { type: string; fieldType?: string } | undefined {
        const cached = this.index.forPath(document.uri.fsPath, line);
        if (cached) return { type: cached.type, fieldType: cached.fieldType };

        // Try parsing the doc text first — covers brand-new files that aren't indexed yet.
        let parsedType: string | undefined;
        let parsedFieldType: string | undefined;
        try {
            const docs = yaml.loadAll(document.getText()) as Array<Record<string, unknown> | undefined>;
            for (const d of docs) {
                if (!d || typeof d !== "object") continue;
                const t = d["type"];
                if (typeof t === "string") {
                    parsedType = t;
                    const ft = d["fieldType"];
                    if (typeof ft === "string") parsedFieldType = ft;
                    break;
                }
            }
        } catch { /* yaml may be mid-edit and unparsable */ }

        if (parsedType) return { type: parsedType, fieldType: parsedFieldType };

        // Fall back to the filename suffix — works when the user hasn't typed `type:` yet.
        const inferred = inferTypeFromFilename(document.uri.fsPath);
        if (inferred) return { type: inferred };
        return undefined;
    }
}

/**
 * Maps known filename suffixes to config types. Used as a final fallback when
 * the doc has no `type:` set yet (e.g. a brand-new file the user just opened).
 */
function inferTypeFromFilename(fsPath: string): string | undefined {
    const lower = fsPath.toLowerCase();
    const suffixMap: Array<[string, string]> = [
        [".bundle.yml", "bundle"],
        [".entity.yml", "entity"],
        [".field.yml", "field"],
        [".block.yml", "field"],   // common alternative suffix for field configs
        [".fieldwidget.yml", "fieldWidget"],
        [".form.yml", "form"],
        [".view.yml", "view"],
        [".display.yml", "display"],
        [".menu.yml", "menu"],
        [".layout.yml", "layout"],
        [".persona.yml", "persona"],
        [".microservice.yml", "microservice"],
        [".timeline.yml", "timeline"],
        [".filter.yml", "filter"],
        [".dashboard.yml", "dashboard"],
    ];
    for (const [suffix, type] of suffixMap) {
        if (lower.endsWith(suffix)) return type;
    }
    return undefined;
}

/**
 * Decide whether the cursor sits at a position where suggesting a key is sensible.
 * Heuristic: nothing after the cursor on the line (or only whitespace), and the
 * portion before the cursor is either pure whitespace, a hyphen, or a partial
 * identifier — never a `key: value` shape.
 */
function isKeyPosition(document: vscode.TextDocument, position: vscode.Position): boolean {
    const line = document.lineAt(position.line).text;
    const after = line.slice(position.character);
    if (after.trim().length > 0) return false;
    const before = line.slice(0, position.character);
    if (/:\s*$/.test(before)) return false;       // value position
    if (/:\s+\S/.test(before)) return false;      // mid-value
    // Acceptable: spaces only, spaces + `-`, spaces + `- `, spaces + identifier characters.
    return /^\s*(?:-\s*)?[A-Za-z_][A-Za-z0-9_]*?$|^\s*-?\s*$/.test(before);
}

/**
 * Walks back from the cursor and accumulates the parent path keys based on
 * indentation. Hyphenated list items inject an `items` step into the path so
 * the schema walker descends into the multiple's child schema.
 */
function computePath(document: vscode.TextDocument, position: vscode.Position): string[] {
    const docStart = findDocStart(document, position.line);
    const cursorIndent = effectiveIndent(document.lineAt(position.line).text, position.character);

    const path: string[] = [];
    let neededIndent = cursorIndent;
    for (let i = position.line - 1; i >= docStart; i--) {
        const text = document.lineAt(i).text;
        if (text.trim().length === 0) continue;
        const indent = leadingSpaces(text);
        const isHyphen = /^\s*-\s/.test(text);
        // Hyphenated list item lines look like `   - key: value` or `   - value`.
        // The `-` is at column `indent`; the key (if any) starts at column indent+2.
        if (isHyphen && indent < neededIndent) {
            // Whether the key on this line is a parent of the cursor (cursor sits
            // *inside* that key's subtree) or a sibling depends on the relative
            // indents. Children of `key` start at column indent+2; siblings of
            // `key` are also at column indent+2. We can only treat the key as a
            // parent if the cursor is strictly deeper than indent+2.
            const keyColumn = indent + 2;
            if (keyColumn < neededIndent) {
                const km = /^\s*-\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(text);
                if (km) path.unshift(km[1]);
            }
            // The cursor is inside a list item either way — inject the multiple's child step.
            path.unshift("items");
            neededIndent = indent;
            continue;
        }
        if (indent < neededIndent) {
            const keyMatch = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(text);
            if (keyMatch) {
                path.unshift(keyMatch[1]);
                neededIndent = indent;
            }
        }
    }
    return path;
}

/**
 * Returns the indentation count for a position. For the current line, this is
 * the number of leading spaces preceding the cursor. We treat `-` at column N
 * as if descendants started at column N+2.
 */
function effectiveIndent(lineText: string, _column: number): number {
    return leadingSpaces(lineText);
}

function leadingSpaces(text: string): number {
    const m = /^( *)/.exec(text);
    return m ? m[1].length : 0;
}

function findDocStart(document: vscode.TextDocument, fromLine: number): number {
    for (let i = fromLine; i >= 0; i--) {
        if (/^---\s*$/.test(document.lineAt(i).text)) return i + 1;
    }
    return 0;
}

/**
 * Returns the set of keys already declared at the same indentation level as
 * the cursor, within the same document, excluding the line of the cursor itself.
 */
function collectSiblingKeys(document: vscode.TextDocument, position: vscode.Position): Set<string> {
    const docStart = findDocStart(document, position.line);
    const docEnd = findDocEnd(document, position.line);
    const cursorIndent = leadingSpaces(document.lineAt(position.line).text);
    const out = new Set<string>();

    // Walk from the cursor's indentation block: consecutive lines at the same indent
    // form one mapping. Be conservative — only collect keys whose indent equals cursor's
    // and which are reachable without crossing a shallower-indent line in between.
    for (let i = position.line - 1; i >= docStart; i--) {
        const text = document.lineAt(i).text;
        if (text.trim().length === 0) continue;
        const indent = leadingSpaces(text);
        if (indent < cursorIndent) break;
        if (indent === cursorIndent) {
            const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(text);
            if (m) out.add(m[1]);
        }
    }
    for (let i = position.line + 1; i <= docEnd; i++) {
        const text = document.lineAt(i).text;
        if (text.trim().length === 0) continue;
        const indent = leadingSpaces(text);
        if (indent < cursorIndent) break;
        if (indent === cursorIndent) {
            const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(text);
            if (m) out.add(m[1]);
        }
    }
    return out;
}

function findDocEnd(document: vscode.TextDocument, fromLine: number): number {
    for (let i = fromLine + 1; i < document.lineCount; i++) {
        if (/^---\s*$/.test(document.lineAt(i).text)) return i - 1;
    }
    return document.lineCount - 1;
}

function buildCompletionItem(field: FieldDef, _position: vscode.Position): vscode.CompletionItem {
    const ci = new vscode.CompletionItem(field.key, vscode.CompletionItemKind.Property);
    const tags: string[] = [];
    if (field.optional) tags.push("optional");
    if (field.fieldType) tags.push(field.fieldType);
    if (field.references?.length) tags.push(`→${field.references.join("|")}`);
    if (field.isList) tags.push("list");
    ci.detail = [field.label, tags.length ? `(${tags.join(", ")})` : ""].filter(Boolean).join(" ");
    if (field.description) {
        ci.documentation = new vscode.MarkdownString(field.description);
    }
    // Insert as `key: ` so the user can keep typing the value right away. For
    // container fields (block, document, multiple, list), insert `key:\n  ` to
    // descend, with the cursor already indented.
    if (field.nested && field.nested.length && !field.references) {
        ci.insertText = new vscode.SnippetString(`${field.key}:\n  $0`);
    } else if (field.isList) {
        ci.insertText = new vscode.SnippetString(`${field.key}:\n  - $0`);
    } else {
        ci.insertText = new vscode.SnippetString(`${field.key}: $0`);
    }
    // Required first, then alphabetical.
    ci.sortText = `${field.optional ? "1" : "0"}_${field.key}`;
    return ci;
}
