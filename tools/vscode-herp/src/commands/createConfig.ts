import * as vscode from "vscode";
import * as path from "path";
import { ObjectId } from "bson";
import { ConfigIndex, IndexedConfig } from "../index/ConfigIndex";
import { SCAFFOLDS, findScaffold } from "../schema/scaffolds";

/**
 * Workflow:
 *  1) pick a config type
 *  2) pick a target bundle (from the index)
 *  3) prompt for the new config's name
 *  4) write the file at <root>/<bundleName>/<folder>/<name>.<typeSuffix> with a fresh _hid + filled bundle
 */
export async function createConfigCommand(index: ConfigIndex): Promise<void> {
    const typePick = await vscode.window.showQuickPick(
        SCAFFOLDS.map((s) => ({ label: s.type, description: s.description, value: s })),
        { placeHolder: "Pick the type of config to create" },
    );
    if (!typePick) return;
    const scaffold = typePick.value;

    let bundleEntry: IndexedConfig | undefined;
    if (scaffold.type !== "bundle") {
        const bundles = index.listByType("Bundle").sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
        if (bundles.length === 0) {
            vscode.window.showErrorMessage("No bundles found in the index. Create a bundle first.");
            return;
        }
        const bundlePick = await vscode.window.showQuickPick(
            bundles.map((b) => ({ label: b.name ?? b.hid, description: b.label ?? "", detail: b.hid, value: b })),
            { placeHolder: "Pick the bundle to add this config to" },
        );
        if (!bundlePick) return;
        bundleEntry = bundlePick.value;
    }

    const name = await vscode.window.showInputBox({
        prompt: `Name for the new ${scaffold.type}`,
        validateInput: (v) => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(v) ? undefined : "Use a camelCase identifier (a-z, A-Z, 0-9, _, -).",
    });
    if (!name) return;

    const targetPath = await resolveTargetPath(scaffold, name, bundleEntry);
    if (!targetPath) return;
    const targetUri = vscode.Uri.file(targetPath);
    const targetDir = path.dirname(targetPath);

    try {
        await vscode.workspace.fs.stat(targetUri);
        vscode.window.showErrorMessage(`File already exists: ${targetPath}`);
        return;
    } catch { /* good — does not exist */ }

    await vscode.workspace.fs.createDirectory(vscode.Uri.file(targetDir));

    const content = renderScaffold(scaffold, name, bundleEntry);
    await vscode.workspace.fs.writeFile(targetUri, Buffer.from(content, "utf8"));

    const doc = await vscode.workspace.openTextDocument(targetUri);
    await vscode.window.showTextDocument(doc);
}

async function resolveTargetPath(
    scaffold: { type: string; folder: string; fileSuffix: string },
    name: string,
    bundle?: IndexedConfig,
): Promise<string | undefined> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (folders.length === 0) {
        vscode.window.showErrorMessage("Open a workspace folder first.");
        return undefined;
    }
    const cfg = vscode.workspace.getConfiguration("herp");
    const root = vscode.Uri.joinPath(folders[0].uri, cfg.get<string>("configurationsRoot", "apps/api/configurations")).fsPath;
    const file = `${name}${scaffold.fileSuffix}`;

    if (scaffold.type === "bundle") {
        return path.join(root, name, file);
    }
    if (!bundle?.name) return undefined;
    return path.join(root, bundle.name, scaffold.folder, file);
}

function renderScaffold(scaffold: { type: string; snippet: string }, name: string, bundle?: IndexedConfig): string {
    // Pure text version: strip snippet placeholders and substitute real values.
    const hex = () => new ObjectId().toHexString();
    let content = scaffold.snippet
        // Replace `${HID:Type}` and `${HID:Field__$1}` first.
        .replace(/\$\{HID:Field__\$1\}/g, `Field__$1.${hex()}`)
        .replace(/\$\{HID:([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, prefix) => `${prefix}.${hex()}`);

    // Replace bundle placeholder.
    if (bundle?.hid) {
        content = content.replace(/Bundle\.<bundleHid>/g, bundle.hid);
    }

    // Replace tabstops with sensible defaults so the saved file is valid YAML.
    // Order matters: handle choice tabstops `${1|a,b,c|}` first.
    content = content
        .replace(/\$\{[0-9]+\|([^|]+)\|\}/g, (_, opts) => opts.split(",")[0])
        .replace(/\$\{[0-9]+:([^}]+)\}/g, (_, def) => def)
        .replace(/\$[0-9]+/g, "");

    // For everything that defines a `name:` field, replace placeholder name with the real one.
    content = content.replace(/^name:.*$/m, `name: ${name}`);
    return content;
}

// Keep findScaffold exported transitively so external callers stay slim.
export { findScaffold };
