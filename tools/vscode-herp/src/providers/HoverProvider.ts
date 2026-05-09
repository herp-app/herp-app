import * as vscode from "vscode";
import * as fs from "fs";
import { ConfigIndex, relativePath } from "../index/ConfigIndex";
import { findHids } from "../index/HidParser";

export class HerpHoverProvider implements vscode.HoverProvider {
    constructor(private index: ConfigIndex) {}

    provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.ProviderResult<vscode.Hover> {
        const lineText = document.lineAt(position.line).text;
        const hit = findHidAtPosition(lineText, position.character);
        if (!hit) return undefined;
        const range = new vscode.Range(position.line, hit.start, position.line, hit.end);

        const entry = this.index.get(hit.value);
        const md = new vscode.MarkdownString();
        md.isTrusted = true;

        if (!entry) {
            md.appendMarkdown(`**\`${hit.value}\`**\n\n`);
            md.appendMarkdown(`_Not found in the local configuration index._\n\n`);
            md.appendMarkdown(`May be an external reference, stale link, or a config outside the configured root.`);
            return new vscode.Hover(md, range);
        }

        const bundleName = this.index.bundleName(entry.bundleHid);
        md.appendMarkdown(`**${entry.label ?? entry.name ?? entry.hid}**\n\n`);
        const meta: string[] = [`\`${entry.typePrefix}\``];
        if (entry.name) meta.push(`name: \`${entry.name}\``);
        if (bundleName) meta.push(`bundle: \`${bundleName}\``);
        else if (entry.bundleHid) meta.push(`bundle: \`${entry.bundleHid}\``);
        md.appendMarkdown(meta.join(" · ") + "\n\n");
        md.appendMarkdown(`\`${entry.hid}\`\n\n`);

        const maxLines = vscode.workspace.getConfiguration("herp").get<number>("maxPreviewLines", 12);
        const preview = readPreview(entry.filePath, maxLines);
        if (preview) md.appendCodeblock(preview, "yaml");

        const openArgs = encodeURIComponent(JSON.stringify([
            vscode.Uri.file(entry.filePath).toString(),
            {
                selection: {
                    start: { line: entry.hidLine, character: 0 },
                    end: { line: entry.hidLine, character: 0 },
                },
            },
        ]));
        md.appendMarkdown(`\n[Open ${relativePath(entry.filePath)}](command:vscode.open?${openArgs})`);

        return new vscode.Hover(md, range);
    }
}

function findHidAtPosition(lineText: string, character: number): { value: string; start: number; end: number } | undefined {
    for (const m of findHids(lineText)) {
        if (character >= m.start && character <= m.end) {
            return { value: m.hid.raw, start: m.start, end: m.end };
        }
    }
    return undefined;
}

function readPreview(fsPath: string, maxLines: number): string | undefined {
    try {
        const content = fs.readFileSync(fsPath, "utf8");
        const lines = content.split(/\r?\n/);
        const slice = lines.slice(0, maxLines).join("\n");
        return lines.length > maxLines ? slice + "\n…" : slice;
    } catch {
        return undefined;
    }
}
