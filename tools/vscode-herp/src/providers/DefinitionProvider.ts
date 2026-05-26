import * as vscode from "vscode";
import { ConfigIndex } from "../index/ConfigIndex";
import { findHids } from "../index/HidParser";

export class HerpDefinitionProvider implements vscode.DefinitionProvider {
    constructor(private index: ConfigIndex) {}

    provideDefinition(document: vscode.TextDocument, position: vscode.Position): vscode.ProviderResult<vscode.Definition | vscode.LocationLink[]> {
        const lineText = document.lineAt(position.line).text;
        for (const m of findHids(lineText)) {
            if (position.character < m.start || position.character > m.end) continue;
            const entry = this.index.get(m.hid.raw);
            if (!entry) return undefined;
            const targetUri = vscode.Uri.file(entry.filePath);
            const targetRange = new vscode.Range(entry.hidLine, 0, entry.hidLine, Number.MAX_SAFE_INTEGER);
            const originRange = new vscode.Range(position.line, m.start, position.line, m.end);
            return [{
                originSelectionRange: originRange,
                targetUri,
                targetRange,
                targetSelectionRange: targetRange,
            }];
        }
        return undefined;
    }
}
