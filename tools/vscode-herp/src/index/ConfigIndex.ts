import * as vscode from "vscode";
import * as path from "path";
import * as yaml from "js-yaml";
import { hidPrefixForType } from "./HidParser";

export interface IndexedConfig {
    hid: string;
    type: string;            // raw lowercase yaml type, e.g. "fieldWidget"
    typePrefix: string;      // _hid prefix, e.g. "FieldWidget" or "Field__number"
    name?: string;
    label?: string;
    bundleHid?: string;      // raw bundle reference if any
    fieldType?: string;      // for type=field
    filePath: string;
    hidLine: number;         // 0-based line where this entry's `_hid:` appears
    docIndex: number;        // 0-based index of the YAML doc within the file
    raw: Record<string, unknown>;
}

export interface IndexStats {
    fileCount: number;
    indexedCount: number;
    durationMs: number;
}

type Listener = () => void;

export class ConfigIndex {
    private byHid = new Map<string, IndexedConfig>();
    private byPath = new Map<string, IndexedConfig[]>();
    private byType = new Map<string, IndexedConfig[]>();
    private bundleHidToName = new Map<string, string>();
    private listeners = new Set<Listener>();
    private watcher?: vscode.FileSystemWatcher;
    private rebuildTimer?: NodeJS.Timeout;

    constructor(private rootUris: vscode.Uri[]) {}

    onDidChange(listener: Listener): vscode.Disposable {
        this.listeners.add(listener);
        return new vscode.Disposable(() => this.listeners.delete(listener));
    }

    private notify() {
        for (const fn of this.listeners) {
            try { fn(); } catch { /* ignore */ }
        }
    }

    async initialize(): Promise<IndexStats> {
        const stats = await this.rebuildAll();
        this.installWatcher();
        return stats;
    }

    dispose() {
        this.watcher?.dispose();
        if (this.rebuildTimer) clearTimeout(this.rebuildTimer);
    }

    private installWatcher() {
        const patterns = this.rootUris.map(
            (uri) => new vscode.RelativePattern(uri, "**/*.{yml,yaml}"),
        );
        const disposables: vscode.Disposable[] = [];
        for (const pattern of patterns) {
            const w = vscode.workspace.createFileSystemWatcher(pattern);
            w.onDidChange((u) => this.scheduleSingle(u));
            w.onDidCreate((u) => this.scheduleSingle(u));
            w.onDidDelete((u) => this.removeFile(u.fsPath));
            disposables.push(w);
        }
        this.watcher = vscode.Disposable.from(...disposables) as unknown as vscode.FileSystemWatcher;
    }

    private scheduleSingle(uri: vscode.Uri) {
        if (this.rebuildTimer) clearTimeout(this.rebuildTimer);
        this.rebuildTimer = setTimeout(async () => {
            await this.indexFile(uri.fsPath);
            this.notify();
        }, 100);
    }

    async rebuildAll(): Promise<IndexStats> {
        const start = Date.now();
        this.byHid.clear();
        this.byPath.clear();
        this.byType.clear();
        this.bundleHidToName.clear();

        const files: vscode.Uri[] = [];
        for (const root of this.rootUris) {
            const found = await vscode.workspace.findFiles(
                new vscode.RelativePattern(root, "**/*.{yml,yaml}"),
                "**/node_modules/**",
            );
            files.push(...found);
        }

        let indexed = 0;
        // Two passes: bundles first so we can resolve bundle names for everything else.
        const bundleFiles: vscode.Uri[] = [];
        const otherFiles: vscode.Uri[] = [];
        for (const f of files) {
            if (f.fsPath.endsWith(".bundle.yml")) bundleFiles.push(f);
            else otherFiles.push(f);
        }
        for (const f of bundleFiles) indexed += await this.indexFile(f.fsPath);
        for (const f of otherFiles) indexed += await this.indexFile(f.fsPath);

        const stats: IndexStats = {
            fileCount: files.length,
            indexedCount: indexed,
            durationMs: Date.now() - start,
        };
        this.notify();
        return stats;
    }

    /**
     * Parses every YAML document inside a file (handles `---` multi-doc files like `*.block.yml`)
     * and registers each one that has both `type` and `_hid`. Returns the count of newly indexed docs.
     */
    private async indexFile(fsPath: string): Promise<number> {
        try {
            const data = await vscode.workspace.fs.readFile(vscode.Uri.file(fsPath));
            const text = Buffer.from(data).toString("utf8");
            const docs = safeLoadAll(text);
            // Drop any prior entries for this path; we re-register from scratch.
            this.removeFile(fsPath);

            const fileEntries: IndexedConfig[] = [];
            let count = 0;
            for (let i = 0; i < docs.length; i++) {
                const parsed = docs[i];
                if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
                const obj = parsed as Record<string, unknown>;
                const type = obj["type"];
                const hid = obj["_hid"];
                if (typeof type !== "string" || typeof hid !== "string") continue;

                const fieldType = typeof obj["fieldType"] === "string" ? (obj["fieldType"] as string) : undefined;
                const name = typeof obj["name"] === "string" ? (obj["name"] as string) : undefined;
                const label = typeof obj["label"] === "string" ? (obj["label"] as string) : undefined;
                const bundleHid = typeof obj["bundle"] === "string" ? (obj["bundle"] as string) : undefined;

                const entry: IndexedConfig = {
                    hid,
                    type,
                    typePrefix: hidPrefixForType(type, fieldType),
                    name,
                    label,
                    bundleHid,
                    fieldType,
                    filePath: fsPath,
                    hidLine: locateHidLine(text, hid),
                    docIndex: i,
                    raw: obj,
                };

                this.byHid.set(entry.hid, entry);
                fileEntries.push(entry);
                const typeBucket = this.byType.get(entry.typePrefix) ?? [];
                const existing = typeBucket.findIndex((e) => e.hid === entry.hid);
                if (existing >= 0) typeBucket[existing] = entry; else typeBucket.push(entry);
                this.byType.set(entry.typePrefix, typeBucket);

                if (entry.type === "bundle" && entry.name) {
                    this.bundleHidToName.set(entry.hid, entry.name);
                }
                count++;
            }
            if (fileEntries.length > 0) this.byPath.set(fsPath, fileEntries);
            return count;
        } catch {
            this.removeFile(fsPath);
            return 0;
        }
    }

    private removeFile(fsPath: string) {
        const prev = this.byPath.get(fsPath);
        if (!prev) return;
        this.byPath.delete(fsPath);
        for (const entry of prev) this.removeHid(entry.hid);
    }

    private removeHid(hid: string) {
        const prev = this.byHid.get(hid);
        if (!prev) return;
        this.byHid.delete(hid);
        const bucket = this.byType.get(prev.typePrefix);
        if (bucket) {
            const next = bucket.filter((e) => e.hid !== hid);
            if (next.length) this.byType.set(prev.typePrefix, next);
            else this.byType.delete(prev.typePrefix);
        }
        if (prev.type === "bundle") this.bundleHidToName.delete(hid);
    }

    get(hid: string): IndexedConfig | undefined {
        return this.byHid.get(hid);
    }

    bundleName(hid: string | undefined): string | undefined {
        if (!hid) return undefined;
        return this.bundleHidToName.get(hid);
    }

    listByType(typePrefix: string): IndexedConfig[] {
        return this.byType.get(typePrefix) ?? [];
    }

    listByRoot(root: string): IndexedConfig[] {
        const out: IndexedConfig[] = [];
        for (const [prefix, bucket] of this.byType.entries()) {
            if (prefix === root || prefix.startsWith(root + "__") || prefix.startsWith(root + "_")) {
                out.push(...bucket);
            }
        }
        return out;
    }

    size(): number {
        return this.byHid.size;
    }

    /**
     * Returns the config doc for a given file. For multi-document files, picks the doc whose
     * `_hid:` line is closest at-or-above the given line, falling back to the first doc.
     */
    forPath(fsPath: string, line?: number): IndexedConfig | undefined {
        const entries = this.byPath.get(fsPath);
        if (!entries || entries.length === 0) return undefined;
        if (line === undefined) return entries[0];
        let best = entries[0];
        for (const e of entries) {
            if (e.hidLine <= line && e.hidLine >= best.hidLine) best = e;
        }
        return best;
    }

    forPathAll(fsPath: string): IndexedConfig[] {
        return this.byPath.get(fsPath) ?? [];
    }

    paths(): IterableIterator<string> {
        return this.byPath.keys();
    }
}

/**
 * Locates the 0-based line of `_hid: <value>` in a file's text. Each _hid is globally
 * unique, so this disambiguates docs in multi-document YAML files.
 */
function locateHidLine(text: string, hid: string): number {
    const lines = text.split(/\r?\n/);
    const needle = new RegExp(`^\\s*_hid\\s*:\\s*${escapeRegex(hid)}\\s*$`);
    for (let i = 0; i < lines.length; i++) {
        if (needle.test(lines[i])) return i;
    }
    // Fallback: first _hid line at all.
    for (let i = 0; i < lines.length; i++) {
        if (/^\s*_hid\s*:/.test(lines[i])) return i;
    }
    return 0;
}

function escapeRegex(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * `yaml.loadAll` raises on malformed docs; wrap it so a single bad doc doesn't blank the file.
 */
function safeLoadAll(text: string): unknown[] {
    try {
        return yaml.loadAll(text);
    } catch {
        // Try single-doc as a fallback for files with unusual front matter.
        try {
            const single = yaml.load(text);
            return [single];
        } catch {
            return [];
        }
    }
}

export function configurationRoots(): vscode.Uri[] {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const cfg = vscode.workspace.getConfiguration("herp");
    const sub = cfg.get<string>("configurationsRoot", "apps/api/configurations");
    return folders.map((f) => vscode.Uri.joinPath(f.uri, sub));
}

export async function rootsExist(roots: vscode.Uri[]): Promise<vscode.Uri[]> {
    const present: vscode.Uri[] = [];
    for (const r of roots) {
        try {
            const stat = await vscode.workspace.fs.stat(r);
            if (stat.type & vscode.FileType.Directory) present.push(r);
        } catch { /* missing */ }
    }
    return present;
}

export function relativePath(fsPath: string): string {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) return fsPath;
    return path.relative(folder.uri.fsPath, fsPath);
}
