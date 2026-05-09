import * as vscode from "vscode";
import * as yaml from "js-yaml";
import { ObjectId } from "bson";
import { hidPrefixForType } from "../index/HidParser";

/**
 * Generates a fresh _hid for the active YAML editor based on its `type:` value
 * (and `fieldType:` for type=field). If a `_hid:` line already exists it is
 * replaced; otherwise a new line is inserted at the top of the file.
 */
export async function generateHidCommand(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.languageId !== "yaml") {
        vscode.window.showWarningMessage("Open a YAML configuration file first.");
        return;
    }

    const text = editor.document.getText();
    let parsed: Record<string, unknown> | undefined;
    try {
        parsed = yaml.load(text) as Record<string, unknown> | undefined;
    } catch (e) {
        vscode.window.showErrorMessage(`Cannot parse YAML: ${(e as Error).message}`);
        return;
    }

    const type = typeof parsed?.["type"] === "string" ? (parsed["type"] as string) : await promptForType();
    if (!type) return;

    let fieldType: string | undefined;
    if (type === "field") {
        fieldType = typeof parsed?.["fieldType"] === "string"
            ? (parsed["fieldType"] as string)
            : await promptForFieldType();
        if (!fieldType) return;
    }

    const prefix = hidPrefixForType(type, fieldType);
    const newHid = `${prefix}.${new ObjectId().toHexString()}`;

    await editor.edit((edit) => {
        const hidLine = locateLineMatching(editor.document, /^\s*_hid\s*:/);
        if (hidLine !== -1) {
            const range = editor.document.lineAt(hidLine).range;
            edit.replace(range, `_hid: ${newHid}`);
        } else {
            edit.insert(new vscode.Position(0, 0), `_hid: ${newHid}\n`);
        }
    });

    vscode.window.showInformationMessage(`Generated ${newHid}`);
}

async function promptForType(): Promise<string | undefined> {
    return vscode.window.showQuickPick(
        ["bundle", "entity", "field", "fieldWidget", "form", "view", "display", "menu", "layout", "persona", "microservice"],
        { placeHolder: "Select config type for the new _hid" },
    );
}

async function promptForFieldType(): Promise<string | undefined> {
    return vscode.window.showQuickPick(
        ["string", "number", "date", "boolean", "reference", "referenceMultiple", "multiple", "block", "enumeration", "keyValue", "serial", "password", "filter", "documents", "hid"],
        { placeHolder: "Select fieldType for Field__<sub>" },
    );
}

function locateLineMatching(document: vscode.TextDocument, regex: RegExp): number {
    for (let i = 0; i < document.lineCount; i++) {
        if (regex.test(document.lineAt(i).text)) return i;
    }
    return -1;
}
