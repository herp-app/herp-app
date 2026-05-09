/**
 * Helper: lists configs sharing the same _hid.
 */
import * as fs from "fs";
import * as path from "path";
import * as yaml from "js-yaml";

const ROOT = path.resolve(__dirname, "../../../apps/api/configurations");

function walk(dir: string, out: string[] = []): string[] {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(p, out);
        else if (entry.isFile() && /\.ya?ml$/i.test(entry.name)) out.push(p);
    }
    return out;
}

const buckets = new Map<string, string[]>();
for (const f of walk(ROOT)) {
    let parsed: any;
    try { parsed = yaml.load(fs.readFileSync(f, "utf8")); } catch { continue; }
    const hid = parsed?._hid;
    if (typeof hid !== "string") continue;
    const list = buckets.get(hid) ?? [];
    list.push(f);
    buckets.set(hid, list);
}
for (const [hid, files] of buckets) {
    if (files.length > 1) {
        console.log(hid);
        for (const f of files) console.log("  " + path.relative(ROOT, f));
    }
}
