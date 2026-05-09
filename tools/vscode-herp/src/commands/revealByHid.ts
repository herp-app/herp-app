import * as vscode from "vscode";
import { ConfigIndex } from "../index/ConfigIndex";
import { parseHid } from "../index/HidParser";

/**
 * Resolves an _hid (from the current selection, the editor cursor, or a prompt)
 * and opens the corresponding configuration file at the `_hid:` line.
 */
export async function revealByHidCommand(index: ConfigIndex): Promise<void> {
    const initial = pickInitialValue();
    const input = await vscode.window.showInputBox({
        prompt: "Enter the _hid to reveal",
        value: initial,
        placeHolder: "e.g. FieldWidget.69c12ac2fac5d8a0cfedd30a",
        validateInput: (v) => parseHid(v.trim()) ? undefined : "Not a valid _hid",
    });
    if (!input) return;

    const entry = index.get(input.trim());
    if (!entry) {
        vscode.window.showWarningMessage(`No configuration found in the index for ${input.trim()}.`);
        return;
    }
    const uri = vscode.Uri.file(entry.filePath);
    const doc = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(doc);
    const pos = new vscode.Position(entry.hidLine, 0);
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
}

function pickInitialValue(): string | undefined {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return undefined;
    const sel = editor.selection;
    if (!sel.isEmpty) {
        return editor.document.getText(sel).trim();
    }
    // Try the word under the cursor with our HID-friendly definition.
    const range = editor.document.getWordRangeAtPosition(sel.active, /[A-Z][A-Za-z0-9_]*\.[a-f0-9]{24}/);
    if (range) return editor.document.getText(range);
    return undefined;
}
