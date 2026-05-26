import * as vscode from "vscode";
import * as yaml from "js-yaml";
import { ConfigIndex } from "../index/ConfigIndex";
import { resolveTargetType } from "../schema/references";

/**
 * Suggests _hid values when the cursor is in a value position whose key is a known reference.
 * Filters by target type; sorts entries from the same bundle to the top.
 */
export class HerpCompletionProvider implements vscode.CompletionItemProvider {
    constructor(private index: ConfigIndex) {}

    provideCompletionItems(document: vscode.TextDocument, position: vscode.Position): vscode.ProviderResult<vscode.CompletionItem[]> {
        const lineText = document.lineAt(position.line).text;
        const before = lineText.slice(0, position.character);

        // Identify the yaml key for the current value position.
        // Two patterns are common:
        //   key: <cursor>
        //   - key: <cursor>          (list item)
        // Or the cursor may sit on a list-of-references line:
        //   - <cursor>               (hyphen-only items, key inferred from parent)
        const keyMatch = /(?:^|\s|-)\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*$/.exec(before);
        const hyphenMatch = /^\s*-\s*$/.test(before);
        let key: string | undefined;
        if (keyMatch) {
            key = keyMatch[1];
        } else if (hyphenMatch) {
            key = inferKeyForListItem(document, position);
        }
        if (!key) return undefined;

        const ownConfigType = this.detectConfigType(document, position.line);
        const target = resolveTargetType(key, ownConfigType);
        if (!target) return undefined;

        const entries = target === "Field"
            ? this.index.listByRoot("Field")
            : this.index.listByType(target);

        const ownBundleHid = this.detectOwnBundleHid(document, position.line);

        return entries.map((e) => {
            const ci = new vscode.CompletionItem(
                e.name ?? e.hid,
                vscode.CompletionItemKind.Reference,
            );
            ci.insertText = e.hid;
            ci.detail = e.label ?? e.typePrefix;
            const bundleName = this.index.bundleName(e.bundleHid);
            const description = bundleName ? `${e.typePrefix} · ${bundleName}` : e.typePrefix;
            ci.documentation = new vscode.MarkdownString(`\`${e.hid}\`\n\n${description}`);
            ci.filterText = `${e.name ?? ""} ${e.label ?? ""} ${e.hid}`;
            // Same-bundle entries first.
            const samePriority = ownBundleHid && e.bundleHid === ownBundleHid ? "0" : "1";
            ci.sortText = `${samePriority}_${e.name ?? e.hid}`;
            return ci;
        });
    }

    private detectConfigType(document: vscode.TextDocument, line: number): string | undefined {
        const cached = this.index.forPath(document.uri.fsPath, line);
        if (cached) return cached.type;
        try {
            const docs = yaml.loadAll(document.getText()) as Array<Record<string, unknown> | undefined>;
            const first = docs.find((d) => d && typeof d["type"] === "string");
            const t = first?.["type"];
            return typeof t === "string" ? t : undefined;
        } catch {
            return undefined;
        }
    }

    private detectOwnBundleHid(document: vscode.TextDocument, line: number): string | undefined {
        const cached = this.index.forPath(document.uri.fsPath, line);
        if (cached?.bundleHid) return cached.bundleHid;
        try {
            const docs = yaml.loadAll(document.getText()) as Array<Record<string, unknown> | undefined>;
            const first = docs.find((d) => d && typeof d["bundle"] === "string");
            const b = first?.["bundle"];
            return typeof b === "string" ? b : undefined;
        } catch {
            return undefined;
        }
    }
}

/**
 * Walk back from the current line to find the closest `<key>:` whose indentation
 * is shallower than the current line. That key is the parent of a hyphenated list.
 */
function inferKeyForListItem(document: vscode.TextDocument, position: vscode.Position): string | undefined {
    const currentIndent = leadingSpaces(document.lineAt(position.line).text);
    for (let line = position.line - 1; line >= 0; line--) {
        const text = document.lineAt(line).text;
        const indent = leadingSpaces(text);
        if (indent >= currentIndent) continue;
        const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*$/.exec(text);
        if (m) return m[1];
        return undefined;
    }
    return undefined;
}

function leadingSpaces(text: string): number {
    const m = /^(\s*)/.exec(text);
    return m ? m[1].length : 0;
}
