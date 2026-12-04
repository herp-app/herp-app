import * as fs from "fs";
import * as path from "path";
import * as yaml from "js-yaml";
import { findHids, hidPrefixForType } from "../src/index/HidParser";
import { DEFAULT_ENTRY_POINT_TYPES } from "../src/index/findOrphans";

/**
 * @file Stand-alone orphan finder — replicates the plugin's findOrphans algorithm
 * against the live configurations tree, so you can sanity-check the result
 * without launching VSCode. Its roots are the plugin's DEFAULT_ENTRY_POINT_TYPES
 * (src/index/findOrphans.ts), imported from there.
 *
 * Usage: npx tsx tools/vscode-herp/scripts/findOrphans.ts
 */

const ROOT = path.resolve(__dirname, "../../../apps/api/configurations");
const ENTRY_POINT_TYPES = new Set<string>(DEFAULT_ENTRY_POINT_TYPES);

interface Entry { hid: string; type: string; typePrefix: string; name?: string; bundleHid?: string; filePath: string; }
interface DocRange { hid: string | undefined; startLine: number; endLine: number; }

function walk(dir: string, out: string[] = []): string[] {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(p, out);
        else if (entry.isFile() && /\.ya?ml$/i.test(entry.name)) out.push(p);
    }
    return out;
}

function computeDocRanges(lines: string[], docs: unknown[]): DocRange[] {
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
        const doc = docs[i];
        let hid: string | undefined;
        if (doc && typeof doc === "object" && !Array.isArray(doc)) {
            const h = (doc as Record<string, unknown>)._hid;
            if (typeof h === "string") hid = h;
        }
        ranges.push({ hid, startLine: nonEmpty[i].start, endLine: nonEmpty[i].end });
    }
    return ranges;
}

const files = walk(ROOT);
const byHid = new Map<string, Entry>();
const outgoing = new Map<string, Set<string>>();

for (const f of files) {
    let text: string;
    try { text = fs.readFileSync(f, "utf8"); } catch { continue; }
    let docs: unknown[];
    try { docs = yaml.loadAll(text); } catch { docs = []; }
    const lines = text.split(/\r?\n/);
    const ranges = computeDocRanges(lines, docs);

    for (let i = 0; i < ranges.length; i++) {
        const range = ranges[i];
        const doc = docs[i] as Record<string, unknown> | undefined;
        if (!doc || typeof doc.type !== "string" || typeof doc._hid !== "string") continue;
        const entry: Entry = {
            hid: doc._hid,
            type: doc.type,
            typePrefix: hidPrefixForType(doc.type, typeof doc.fieldType === "string" ? doc.fieldType : undefined),
            name: typeof doc.name === "string" ? doc.name : undefined,
            bundleHid: typeof doc.bundle === "string" ? doc.bundle : undefined,
            filePath: f,
        };
        byHid.set(entry.hid, entry);
    }

    const lineToHid = new Array<string | undefined>(lines.length).fill(undefined);
    for (const r of ranges) {
        if (!r.hid) continue;
        for (let j = r.startLine; j <= r.endLine && j < lines.length; j++) lineToHid[j] = r.hid;
    }
    for (let j = 0; j < lines.length; j++) {
        const line = lines[j];
        if (/^\s*_hid\s*:/.test(line)) continue;
        const owner = lineToHid[j];
        if (!owner) continue;
        for (const m of findHids(line)) {
            if (m.hid.raw === owner) continue;
            let refs = outgoing.get(owner);
            if (!refs) { refs = new Set(); outgoing.set(owner, refs); }
            refs.add(m.hid.raw);
        }
    }
}

const live = new Set<string>();
const queue: string[] = [];
for (const e of byHid.values()) {
    if (ENTRY_POINT_TYPES.has(e.type)) { live.add(e.hid); queue.push(e.hid); }
}
while (queue.length) {
    const n = queue.shift()!;
    const refs = outgoing.get(n);
    if (!refs) continue;
    for (const r of refs) {
        if (live.has(r)) continue;
        if (!byHid.has(r)) continue;
        live.add(r);
        queue.push(r);
    }
}

const orphans: Entry[] = [];
for (const e of byHid.values()) {
    if (ENTRY_POINT_TYPES.has(e.type)) continue;
    if (live.has(e.hid)) continue;
    orphans.push(e);
}
orphans.sort((a, b) => a.type.localeCompare(b.type) || (a.name ?? "").localeCompare(b.name ?? ""));

const grouped: Record<string, Entry[]> = {};
for (const o of orphans) (grouped[o.type] ??= []).push(o);

console.log(`Indexed: ${byHid.size} configs across ${files.length} files`);
console.log(`Live (reachable from roots): ${live.size}`);
console.log(`Roots: ${[...ENTRY_POINT_TYPES].join(", ")}\n`);
console.log(`Orphans: ${orphans.length}\n`);

for (const [type, list] of Object.entries(grouped).sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`  ${type} (${list.length}):`);
    for (const o of list.slice(0, 10)) {
        console.log(`    ${(o.name ?? o.hid).padEnd(46)} ${path.relative(ROOT, o.filePath)}`);
    }
    if (list.length > 10) console.log(`    … ${list.length - 10} more`);
}
