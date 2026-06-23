import * as vscode from "vscode";
import * as yaml from "js-yaml";
import { ConfigIndex, IndexedConfig } from "../index/ConfigIndex";
import { findHids } from "../index/HidParser";
import { resolveAllTargetTypes } from "../schema/references";
import { requiredFieldsFor } from "../schema/requiredFields";

const SOURCE = "herp";
const DEBOUNCE_MS = 250;

/**
 * Collects diagnostics across the workspace and per-document:
 *  - dangling `_hid` references (unknown to the index, when the type is one we expect to find in YAML)
 *  - reference whose target type doesn't match the rule for the parent yaml key (e.g. a `Bundle.*` under `entity:`)
 *  - duplicate `_hid` declarations (same hid registered in multiple files)
 *  - missing required top-level fields per config type
 */
export class DiagnosticsProvider implements vscode.Disposable {
    private collection: vscode.DiagnosticCollection;
    private timers = new Map<string, NodeJS.Timeout>();
    private subscriptions: vscode.Disposable[] = [];
    private indexedRoots = new Set<string>();

    constructor(private index: ConfigIndex) {
        this.collection = vscode.languages.createDiagnosticCollection("herp");
    }

    activate(): vscode.Disposable {
        this.subscriptions.push(
            vscode.workspace.onDidOpenTextDocument((d) => this.scheduleDoc(d)),
            vscode.workspace.onDidChangeTextDocument((e) => this.scheduleDoc(e.document)),
            vscode.workspace.onDidCloseTextDocument((d) => this.collection.delete(d.uri)),
            this.index.onDidChange(() => this.refreshWorkspace()),
        );
        // Seed: lint already-open editors.
        for (const editor of vscode.window.visibleTextEditors) this.scheduleDoc(editor.document);
        this.refreshWorkspace();
        return this;
    }

    dispose(): void {
        for (const t of this.timers.values()) clearTimeout(t);
        this.timers.clear();
        for (const s of this.subscriptions) s.dispose();
        this.subscriptions = [];
        this.collection.dispose();
    }

    private scheduleDoc(doc: vscode.TextDocument): void {
        if (doc.languageId !== "yaml") return;
        if (!this.isInIndexedRoot(doc.uri.fsPath)) return;
        const key = doc.uri.toString();
        const t = this.timers.get(key);
        if (t) clearTimeout(t);
        this.timers.set(key, setTimeout(() => {
            this.timers.delete(key);
            this.lintDocument(doc);
        }, DEBOUNCE_MS));
    }

    /**
     * Workspace-wide pass: emits duplicate-_hid diagnostics on every file involved in a collision.
     * Also re-lints documents already open so per-doc rules see the updated index.
     */
    private refreshWorkspace(): void {
        // Build duplicate map by walking byPath (via forPathAll on every known file).
        const duplicates = computeDuplicateHids(this.index);
        // Wipe-and-rewrite: clear the collection so stale diagnostics don't linger.
        this.collection.clear();
        for (const [hid, entries] of duplicates) {
            for (const entry of entries) {
                const range = new vscode.Range(entry.hidLine, 0, entry.hidLine, Number.MAX_SAFE_INTEGER);
                const others = entries
                    .filter((e) => e !== entry)
                    .map((e) => vscode.workspace.asRelativePath(e.filePath))
                    .join(", ");
                const diag = new vscode.Diagnostic(
                    range,
                    `Duplicate _hid ${hid} (also in: ${others})`,
                    vscode.DiagnosticSeverity.Error,
                );
                diag.source = SOURCE;
                diag.code = "duplicate-hid";
                this.appendDiagnostic(vscode.Uri.file(entry.filePath), diag);
            }
        }
        // Re-lint visible docs for ref-type / missing-field rules.
        for (const editor of vscode.window.visibleTextEditors) this.scheduleDoc(editor.document);
    }

    private appendDiagnostic(uri: vscode.Uri, diag: vscode.Diagnostic): void {
        const existing = [...(this.collection.get(uri) ?? [])];
        existing.push(diag);
        this.collection.set(uri, existing);
    }

    private lintDocument(doc: vscode.TextDocument): void {
        const diagnostics: vscode.Diagnostic[] = [];
        const text = doc.getText();

        // Reference rules (per line, per detected hid).
        const docs = safeLoadAll(text);
        const docsWithRanges = computeDocRanges(text, docs);

        for (let lineIdx = 0; lineIdx < doc.lineCount; lineIdx++) {
            const lineText = doc.lineAt(lineIdx).text;
            for (const m of findHids(lineText)) {
                const range = new vscode.Range(lineIdx, m.start, lineIdx, m.end);
                // Skip if this _hid is the document's own _hid (`_hid: <self>`) — that is the declaration, not a reference.
                if (/^\s*_hid\s*:/.test(lineText)) continue;

                const target = this.index.get(m.hid.raw);
                const expectedTypes = inferExpectedTargetTypes(text, lineIdx, m.start, docsWithRanges);

                if (!target) {
                    if (this.shouldWarnDangling(m.hid.type)) {
                        diagnostics.push(this.diag(
                            range,
                            `Unresolved reference ${m.hid.raw} (no config with this _hid in the index).`,
                            vscode.DiagnosticSeverity.Warning,
                            "dangling-ref",
                        ));
                    }
                    continue;
                }

                // Mismatch diagnostic only fires when the position has a small, well-defined
                // set of accepted types AND the actual target matches none of them. Positions
                // like layout `slots[].element` legitimately accept any Field subtype plus
                // LayoutEmbedded — we suppress the warning there to avoid false positives.
                if (expectedTypes.length > 0 && expectedTypes.length <= 3) {
                    if (!expectedTypes.some((expected) => typeMatches(target, expected))) {
                        diagnostics.push(this.diag(
                            range,
                            `Reference points to ${target.typePrefix} but ${expectedTypes.join(" or ")} was expected at this position.`,
                            vscode.DiagnosticSeverity.Warning,
                            "wrong-target-type",
                        ));
                    }
                }
            }
        }

        // Required-field rules per doc.
        for (const { doc: parsed, startLine } of docsWithRanges) {
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
            const obj = parsed as Record<string, unknown>;
            if (typeof obj.type !== "string") continue;
            const required = requiredFieldsFor(obj.type as string, typeof obj.fieldType === "string" ? (obj.fieldType as string) : undefined);
            for (const field of required) {
                if (!(field in obj) || obj[field] === undefined || obj[field] === null) {
                    const range = new vscode.Range(startLine, 0, startLine, Number.MAX_SAFE_INTEGER);
                    diagnostics.push(this.diag(
                        range,
                        `Missing required field \`${field}\` for type \`${obj.type}\`.`,
                        vscode.DiagnosticSeverity.Warning,
                        "missing-field",
                    ));
                }
            }
        }

        // Merge with any workspace-level diagnostics already attached (duplicate-_hid).
        const existing = (this.collection.get(doc.uri) ?? []).filter((d) => d.code === "duplicate-hid");
        this.collection.set(doc.uri, [...existing, ...diagnostics]);
    }

    private shouldWarnDangling(typePrefix: string): boolean {
        // If the index has at least one entry with the same prefix root, that type really should be present in YAML.
        // Otherwise we treat it as system-managed (e.g. FieldWidgetType, FieldWidgetConfiguration) and stay quiet.
        const root = typePrefix.split("__")[0];
        return this.index.listByRoot(root).length > 0;
    }

    private diag(range: vscode.Range, message: string, severity: vscode.DiagnosticSeverity, code: string): vscode.Diagnostic {
        const d = new vscode.Diagnostic(range, message, severity);
        d.source = SOURCE;
        d.code = code;
        return d;
    }

    private isInIndexedRoot(fsPath: string): boolean {
        // Lazily compute the set of root prefixes from the workspace settings on first use.
        if (this.indexedRoots.size === 0) {
            const folders = vscode.workspace.workspaceFolders ?? [];
            const sub = vscode.workspace.getConfiguration("herp").get<string>("configurationsRoot", "apps/api/configurations");
            for (const f of folders) this.indexedRoots.add(vscode.Uri.joinPath(f.uri, sub).fsPath);
        }
        for (const root of this.indexedRoots) if (fsPath.startsWith(root)) return true;
        return false;
    }
}

interface DocRange { doc: unknown; startLine: number; endLine: number; }

/**
 * Splits the YAML text into content segments between `---` separators. The `---`
 * line itself belongs to no segment — including it shifts doc-attribution off by
 * one when the file starts with a leading `---` (common in multi-doc field files).
 */
function computeDocRanges(text: string, docs: unknown[]): DocRange[] {
    const lines = text.split(/\r?\n/);
    const segments: Array<{ start: number; end: number }> = [];
    let cursor = 0;
    for (let i = 0; i < lines.length; i++) {
        if (/^---\s*$/.test(lines[i])) {
            if (i > cursor) segments.push({ start: cursor, end: i - 1 });
            cursor = i + 1;
        }
    }
    if (cursor < lines.length) segments.push({ start: cursor, end: lines.length - 1 });

    const nonEmpty = segments.filter((s) => lines.slice(s.start, s.end + 1).join("\n").trim().length > 0);
    const ranges: DocRange[] = [];
    const count = Math.min(nonEmpty.length, docs.length);
    for (let i = 0; i < count; i++) {
        ranges.push({ doc: docs[i], startLine: nonEmpty[i].start, endLine: nonEmpty[i].end });
    }
    return ranges;
}

function inferExpectedTargetTypes(
    text: string,
    line: number,
    column: number,
    docRanges: DocRange[],
): string[] {
    const lines = text.split(/\r?\n/);
    const currentLine = lines[line] ?? "";
    const before = currentLine.slice(0, column);
    const inlineKey = /(?:^|\s|-)\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*$/.exec(before);
    if (inlineKey) {
        return resolveAllTargetTypes(inlineKey[1], configTypeAtLine(docRanges, line));
    }
    const isHyphen = /^\s*-\s*$/.test(before);
    if (isHyphen) {
        const indent = leadingSpaces(currentLine);
        for (let i = line - 1; i >= 0; i--) {
            const t = lines[i];
            const ind = leadingSpaces(t);
            if (ind >= indent) continue;
            const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*$/.exec(t);
            if (m) return resolveAllTargetTypes(m[1], configTypeAtLine(docRanges, line));
            return [];
        }
    }
    return [];
}

function configTypeAtLine(docRanges: DocRange[], line: number): string | undefined {
    for (const r of docRanges) {
        if (line >= r.startLine && line <= r.endLine) {
            const obj = r.doc as Record<string, unknown> | undefined;
            const t = obj?.["type"];
            if (typeof t === "string") return t;
            return undefined;
        }
    }
    return undefined;
}

function leadingSpaces(text: string): number {
    const m = /^(\s*)/.exec(text);
    return m ? m[1].length : 0;
}

function typeMatches(target: IndexedConfig, expected: string): boolean {
    if (expected === target.typePrefix) return true;
    // For field references, expected="Field" matches any Field__sub.
    if (expected === "Field" && target.typePrefix.startsWith("Field__")) return true;
    if (expected === "Form" && (target.typePrefix === "View" || target.typePrefix === "Display")) {
        // Menu actions accept Form/View/Display; the rule lists "Form" as the canonical target.
        return true;
    }
    return false;
}

function safeLoadAll(text: string): unknown[] {
    try {
        return yaml.loadAll(text);
    } catch {
        try {
            const single = yaml.load(text);
            return [single];
        } catch {
            return [];
        }
    }
}

function computeDuplicateHids(index: ConfigIndex): Map<string, IndexedConfig[]> {
    // ConfigIndex dedupes byHid, so cross-file duplicates only show up by walking every path
    // and accumulating entries by `_hid`.
    const seen = new Map<string, IndexedConfig[]>();
    for (const fsPath of index.paths()) {
        for (const entry of index.forPathAll(fsPath)) {
            const list = seen.get(entry.hid) ?? [];
            list.push(entry);
            seen.set(entry.hid, list);
        }
    }
    const dupes = new Map<string, IndexedConfig[]>();
    for (const [hid, entries] of seen) if (entries.length > 1) dupes.set(hid, entries);
    return dupes;
}
