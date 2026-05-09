import * as vscode from "vscode";
import { ObjectId } from "bson";
import { SCAFFOLDS } from "../schema/scaffolds";

/**
 * Suggests scaffolds for new yaml files. The trigger condition is conservative:
 * the document must either be empty, or the only existing content is whitespace,
 * or the user typed `type:` and is on a value position with nothing after the colon.
 */
export class HerpSnippetCompletionProvider implements vscode.CompletionItemProvider {
    provideCompletionItems(document: vscode.TextDocument, position: vscode.Position): vscode.ProviderResult<vscode.CompletionItem[]> {
        const text = document.getText();
        const trimmed = text.trim();

        const isEmptyDoc = trimmed.length === 0;
        const beforeCursor = document.lineAt(position.line).text.slice(0, position.character);
        const isAfterTypeKey = /^\s*type\s*:\s*$/.test(beforeCursor);
        if (!isEmptyDoc && !isAfterTypeKey) return undefined;

        return SCAFFOLDS.map((scaffold) => {
            const ci = new vscode.CompletionItem(
                isAfterTypeKey ? scaffold.type : `herp:${scaffold.type}`,
                vscode.CompletionItemKind.Snippet,
            );
            ci.detail = scaffold.description;
            // For empty doc: insert the entire scaffold; for type-key: just the type token.
            if (isAfterTypeKey) {
                ci.insertText = scaffold.type;
            } else {
                const expanded = expandHidPlaceholders(scaffold.snippet);
                ci.insertText = new vscode.SnippetString(expanded);
            }
            ci.documentation = new vscode.MarkdownString().appendCodeblock(scaffold.snippet, "yaml");
            ci.sortText = `0_${scaffold.type}`;
            return ci;
        });
    }
}

/**
 * Replaces the literal placeholder `${HID:<TypePrefix>}` (and the variable form
 * `${HID:Field__$1}` used for fields) with a fresh ObjectId, prepending the
 * current file's expected type prefix where applicable.
 *
 * For the field variant we leave the snippet variable for the user to choose
 * a fieldType, then post-process via a separate command if needed. Here we just
 * insert a fresh hex once.
 */
function expandHidPlaceholders(snippet: string): string {
    return snippet.replace(/\$\{HID:([A-Za-z_][A-Za-z0-9_$]*?)\}/g, (_, prefix) => {
        const hex = new ObjectId().toHexString();
        // Snippet variables like `Field__$1` will be left to the user — if the prefix
        // contains `$`, we keep the variable substitution intact and append a hex.
        if (prefix.includes("$")) return `${prefix}.${hex}`;
        return `${prefix}.${hex}`;
    });
}
