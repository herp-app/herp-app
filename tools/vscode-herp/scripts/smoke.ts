/**
 * Standalone smoke test: walks the configurations tree, parses every yml,
 * and reports stats + a sample of cross-references that resolve / fail.
 *
 * Usage:  npx tsx tools/vscode-herp/scripts/smoke.ts
 */
import * as fs from "fs";
import * as path from "path";
import * as yaml from "js-yaml";
import { findHids, parseHid, hidPrefixForType } from "../src/index/HidParser";

const ROOT = path.resolve(__dirname, "../../../apps/api/configurations");

interface Entry {
    hid: string;
    type: string;
    typePrefix: string;
    name?: string;
    filePath: string;
}

function walk(dir: string, out: string[] = []): string[] {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(p, out);
        else if (entry.isFile() && /\.ya?ml$/i.test(entry.name)) out.push(p);
    }
    return out;
}

function main() {
    const t0 = Date.now();
    const files = walk(ROOT);
    const byHid = new Map<string, Entry>();
    let parsedCount = 0;

    for (const f of files) {
        let docs: any[];
        try {
            docs = yaml.loadAll(fs.readFileSync(f, "utf8"));
        } catch {
            continue;
        }
        for (const parsed of docs) {
            if (!parsed || typeof parsed !== "object") continue;
            const type = parsed.type;
            const hid = parsed._hid;
            if (typeof type !== "string" || typeof hid !== "string") continue;
            parsedCount++;
            byHid.set(hid, {
                hid,
                type,
                typePrefix: hidPrefixForType(type, parsed.fieldType),
                name: parsed.name,
                filePath: f,
            });
        }
    }

    // Validate every detected reference inside every parsed config.
    let refsTotal = 0;
    let refsResolved = 0;
    const unresolvedSample: string[] = [];
    for (const entry of byHid.values()) {
        const text = fs.readFileSync(entry.filePath, "utf8");
        for (const m of findHids(text)) {
            if (m.hid.raw === entry.hid) continue;
            refsTotal++;
            if (byHid.has(m.hid.raw)) refsResolved++;
            else if (unresolvedSample.length < 5) unresolvedSample.push(`${m.hid.raw} (in ${path.relative(ROOT, entry.filePath)})`);
        }
    }

    console.log("=".repeat(64));
    console.log(`Files scanned:        ${files.length}`);
    console.log(`Configs parsed:       ${parsedCount}`);
    console.log(`Unique _hids:         ${byHid.size}`);
    console.log(`References found:     ${refsTotal}`);
    console.log(`References resolved:  ${refsResolved}  (${((refsResolved / refsTotal) * 100).toFixed(1)}%)`);
    console.log(`Took:                 ${Date.now() - t0}ms`);

    // Distribution of typePrefix.
    const buckets = new Map<string, number>();
    for (const e of byHid.values()) buckets.set(e.typePrefix, (buckets.get(e.typePrefix) ?? 0) + 1);
    console.log("\nTop typePrefixes:");
    [...buckets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).forEach(([k, v]) => {
        console.log(`  ${k.padEnd(28)} ${v}`);
    });

    if (unresolvedSample.length) {
        console.log("\nSample unresolved references:");
        unresolvedSample.forEach((s) => console.log("  - " + s));
    }

    // Sanity: parse a couple of real _hid strings.
    const samples = ["FieldWidget.69c12ac2fac5d8a0cfedd30a", "Field__number.640708fe558ee1e18d8e0dce", "Bundle.6179165c20b32aa362bfba11"];
    console.log("\nParser samples:");
    for (const s of samples) console.log("  ", JSON.stringify(parseHid(s)));
}

main();
