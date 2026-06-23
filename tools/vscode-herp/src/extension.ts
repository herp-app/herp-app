import * as vscode from "vscode";
import { ConfigIndex, configurationRoots, rootsExist } from "./index/ConfigIndex";
import { HerpHoverProvider } from "./providers/HoverProvider";
import { HerpDefinitionProvider } from "./providers/DefinitionProvider";
import { HerpCompletionProvider } from "./providers/CompletionProvider";
import { HerpSnippetCompletionProvider } from "./providers/SnippetCompletionProvider";
import { KeyCompletionProvider } from "./providers/KeyCompletionProvider";
import { DiagnosticsProvider } from "./providers/DiagnosticsProvider";
import { generateHidCommand } from "./commands/generateHid";
import { revealByHidCommand } from "./commands/revealByHid";
import { createConfigCommand } from "./commands/createConfig";
import { listOrphansCommand } from "./commands/listOrphans";

let index: ConfigIndex | undefined;
let statusItem: vscode.StatusBarItem | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
    statusItem.text = "Herp: indexing…";
    statusItem.tooltip = "Herp configuration index";
    statusItem.command = "herp.rebuildIndex";
    statusItem.show();
    context.subscriptions.push(statusItem);

    const roots = await rootsExist(configurationRoots());
    if (roots.length === 0) {
        statusItem.text = "Herp: no config root";
        return;
    }

    index = new ConfigIndex(roots);
    const stats = await index.initialize();
    updateStatus(stats.indexedCount);
    index.onDidChange(() => updateStatus(index!.size()));
    context.subscriptions.push(new vscode.Disposable(() => index?.dispose()));

    const yamlSelector: vscode.DocumentSelector = { language: "yaml" };
    const diagnostics = new DiagnosticsProvider(index);
    context.subscriptions.push(diagnostics.activate());

    context.subscriptions.push(
        vscode.languages.registerHoverProvider(yamlSelector, new HerpHoverProvider(index)),
        vscode.languages.registerDefinitionProvider(yamlSelector, new HerpDefinitionProvider(index)),
        vscode.languages.registerCompletionItemProvider(
            yamlSelector,
            new HerpCompletionProvider(index),
            ":", " ", "\n", "-",
        ),
        vscode.languages.registerCompletionItemProvider(
            yamlSelector,
            new HerpSnippetCompletionProvider(),
        ),
        vscode.languages.registerCompletionItemProvider(
            yamlSelector,
            new KeyCompletionProvider(index),
        ),
        vscode.commands.registerCommand("herp.generateHid", generateHidCommand),
        vscode.commands.registerCommand("herp.revealByHid", () => revealByHidCommand(index!)),
        vscode.commands.registerCommand("herp.createConfig", () => createConfigCommand(index!)),
        vscode.commands.registerCommand("herp.listOrphans", () => listOrphansCommand(index!)),
        vscode.commands.registerCommand("herp.rebuildIndex", async () => {
            if (!index) return;
            statusItem!.text = "Herp: indexing…";
            const s = await index.rebuildAll();
            updateStatus(s.indexedCount);
            vscode.window.showInformationMessage(
                `Herp: indexed ${s.indexedCount} configs from ${s.fileCount} files in ${s.durationMs}ms.`,
            );
        }),
        vscode.workspace.onDidChangeConfiguration(async (e) => {
            if (e.affectsConfiguration("herp.configurationsRoot")) {
                const newRoots = await rootsExist(configurationRoots());
                if (newRoots.length > 0 && index) {
                    // Recreate index against new roots.
                    index.dispose();
                    index = new ConfigIndex(newRoots);
                    const s = await index.initialize();
                    updateStatus(s.indexedCount);
                }
            }
        }),
    );
}

export function deactivate(): void {
    index?.dispose();
}

function updateStatus(count: number) {
    if (!statusItem) return;
    statusItem.text = `Herp: ${count} configs`;
}
