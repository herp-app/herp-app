import * as vscode from "vscode";
import { ConfigIndex, relativePath } from "../index/ConfigIndex";
import { findOrphans, DEFAULT_ENTRY_POINT_TYPES } from "../index/findOrphans";

interface OrphanQuickPickItem extends vscode.QuickPickItem {
    filePath: string;
    line: number;
}

/**
 * @file Scans the workspace for configs whose `_hid` isn't referenced anywhere else
 * and opens a QuickPick. Selecting an item reveals the file at the `_hid:` line.
 *
 * Entry-point types (DEFAULT_ENTRY_POINT_TYPES) are excluded — they're top-level
 * and not expected to be referenced from elsewhere. Override via the
 * `herp.orphans.excludedTypes` setting. A feature stays a root even when that
 * setting lacks it: findOrphans adds ALWAYS_ROOT_TYPES to every list.
 */
export async function listOrphansCommand(index: ConfigIndex): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("herp");
    const configured = cfg.get<string[]>("orphans.excludedTypes", [...DEFAULT_ENTRY_POINT_TYPES]);
    const exclude = new Set(configured);

    const orphans = findOrphans(index, { excludeTypes: exclude });
    if (orphans.length === 0) {
        vscode.window.showInformationMessage("Herp: no orphaned configurations found.");
        return;
    }

    const items: OrphanQuickPickItem[] = orphans.map((o) => {
        const bundleName = index.bundleName(o.bundleHid) ?? o.bundleHid ?? "—";
        return {
            label: `$(file) ${o.name ?? o.hid}`,
            description: `${o.typePrefix} · ${bundleName}`,
            detail: relativePath(o.filePath),
            filePath: o.filePath,
            line: o.hidLine,
        };
    });

    const grouped = groupByType(orphans);
    const summary = Object.entries(grouped)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([type, count]) => `${type}: ${count}`)
        .join(", ");

    const pick = await vscode.window.showQuickPick(items, {
        placeHolder: `${orphans.length} orphaned configs (${summary}) — pick one to open`,
        matchOnDescription: true,
        matchOnDetail: true,
    });
    if (!pick) return;

    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(pick.filePath));
    const editor = await vscode.window.showTextDocument(doc);
    const pos = new vscode.Position(pick.line, 0);
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
}

function groupByType(orphans: ReturnType<typeof findOrphans>): Record<string, number> {
    const out: Record<string, number> = {};
    for (const o of orphans) out[o.type] = (out[o.type] ?? 0) + 1;
    return out;
}
