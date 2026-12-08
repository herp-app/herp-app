import * as vscode from "vscode";
import * as yaml from "js-yaml";
import { ConfigIndex } from "../index/ConfigIndex";
import { resolveTargetType } from "../schema/references";
import { referenceKeyAt } from "../schema/yamlPath";

/**
 * @file Suggests _hid values when the cursor is in a value position whose key is a known reference.
 * Filters by target type; sorts entries from the same bundle to the top. The key is read with its
 * key path (`referenceKeyAt`), so `bundle` / `feature` below another key offer nothing.
 */
export class HerpCompletionProvider implements vscode.CompletionItemProvider {
    constructor(private index: ConfigIndex) {}

    provideCompletionItems(document: vscode.TextDocument, position: vscode.Position): vscode.ProviderResult<vscode.CompletionItem[]> {
        // Identify the yaml key for the current value position, with the keys that enclose it.
        // Two patterns are common:
        //   key: <cursor>
        //   - key: <cursor>          (list item)
        // Or the cursor may sit on a list-of-references line:
        //   - <cursor>               (hyphen-only items, key inferred from parent)
        const lines = Array.from({ length: document.lineCount }, (_, line) => document.lineAt(line).text);
        const at = referenceKeyAt(lines, position.line, position.character);
        if (!at) return undefined;

        const ownConfigType = this.detectConfigType(document, position.line);
        const target = resolveTargetType(at.key, ownConfigType, at.path);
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

