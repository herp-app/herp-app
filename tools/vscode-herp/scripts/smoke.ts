import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "js-yaml";
import type { IndexedConfig } from "../src/index/ConfigIndex";
import { findHids, parseHid, hidPrefixForType } from "../src/index/HidParser";
import { ALWAYS_ROOT_TYPES, DEFAULT_ENTRY_POINT_TYPES, findOrphans, type OrphanIndex } from "../src/index/findOrphans";
import { resolveAllTargetTypes, resolveTargetType } from "../src/schema/references";
import { enclosingKeyPath, referenceKeyAt } from "../src/schema/yamlPath";
import packageJson from "../package.json";

/**
 * @file Standalone smoke test: walks the configurations tree, parses every yml,
 * and reports stats + a sample of cross-references that resolve / fail. Then it
 * checks the target type of the keys every config has (`bundle`, `feature`), at
 * the top level and in a `requires` entry only, the key path the providers read
 * at a line, and that the orphan finder takes a feature as a root, in its own
 * list, in the default of its setting and with a user list that lacks it. It
 * exits with code 1 when one of these is wrong.
 *
 * Usage:  npx tsx tools/vscode-herp/scripts/smoke.ts
 */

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
        let docs: unknown[];
        try {
            docs = yaml.loadAll(fs.readFileSync(f, "utf8"));
        } catch {
            continue;
        }
        for (const parsed of docs) {
            if (!parsed || typeof parsed !== "object") continue;
            const doc = parsed as Record<string, unknown>;
            const type = doc.type;
            const hid = doc._hid;
            if (typeof type !== "string" || typeof hid !== "string") continue;
            parsedCount++;
            byHid.set(hid, {
                hid,
                type,
                typePrefix: hidPrefixForType(type, typeof doc.fieldType === "string" ? doc.fieldType : undefined),
                name: typeof doc.name === "string" ? doc.name : undefined,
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

    // The keys every config has point to their type, in a config of any type. A counter has no
    // generated schema, so the hand-curated rule alone answers for it.
    const targets: Array<[key: string, configType: string, expected: string]> = [
        ["bundle", "form", "Bundle"],
        ["feature", "form", "Feature"],
        ["feature", "counter", "Feature"],
    ];
    console.log("\nReference targets:");
    let wrong = 0;
    for (const [key, configType, expected] of targets) {
        const actual = resolveTargetType(key, configType);
        if (actual !== expected) wrong++;
        console.log(`  ${actual === expected ? "ok  " : "FAIL"} ${key} in ${configType} -> ${String(actual)}${actual === expected ? "" : ` (expected ${expected})`}`);
    }
    if (wrong) {
        console.error(`\n${wrong} reference target(s) are wrong.`);
        process.exitCode = 1;
    }

    // A feature is a root of the orphan finder: it is installed by selection, like a bundle, so a
    // feature that no config names yet is no orphan. VS Code hands the command the default of the
    // setting in package.json, so that default has to list the same types as the constant.
    const settingDefault: ReadonlyArray<string> = packageJson.contributes.configuration.properties["herp.orphans.excludedTypes"].default;
    const rootChecks: Array<[title: string, ok: boolean]> = [
        ["DEFAULT_ENTRY_POINT_TYPES lists feature", DEFAULT_ENTRY_POINT_TYPES.some((type) => type === "feature")],
        ["the default of herp.orphans.excludedTypes lists feature", settingDefault.includes("feature")],
        ["both list the same types", [...DEFAULT_ENTRY_POINT_TYPES].join(",") === settingDefault.join(",")],
    ];
    console.log("\nOrphan roots:");
    for (const [title, ok] of rootChecks) {
        console.log(`  ${ok ? "ok  " : "FAIL"} ${title}`);
    }
    const wrongRoots = rootChecks.filter(([, ok]) => !ok).length;
    if (wrongRoots) {
        console.error(`\n${wrongRoots} orphan root check(s) failed.`);
        process.exitCode = 1;
    }

    checkReferencePositions();
    checkOrphansWithUserList();
}

/** The checks of one group: prints each line and sets the exit code when one fails. */
function report(title: string, checks: Array<[title: string, ok: boolean]>): void {
    console.log(`\n${title}:`);
    for (const [line, ok] of checks) console.log(`  ${ok ? "ok  " : "FAIL"} ${line}`);
    const failed = checks.filter(([, ok]) => !ok).length;
    if (failed) {
        console.error(`\n${failed} check(s) of "${title}" failed.`);
        process.exitCode = 1;
    }
}

/**
 * `bundle` and `feature` are references at the top level of a document and in a `requires` entry
 * only. Elsewhere they are plain keys, e.g. a field of an entity named feature. Every check names
 * the line and the column of the value, as the providers see them.
 */
function checkReferencePositions(): void {
    const expectedAt = (text: string, line: number, configType: string): string[] => {
        const lines = text.split("\n");
        const column = lines[line].search(/[A-Z][A-Za-z_]*\.[0-9a-f]{24}/);
        const at = referenceKeyAt(lines, line, column);
        return at ? resolveAllTargetTypes(at.key, configType, at.path) : [];
    };
    const same = (actual: string[], expected: string[]) => actual.join(",") === expected.join(",");
    const HEX = "6b12a0766f38c5e88040e87a";

    const form = `_hid: Form.${HEX}\ntype: form\nbundle: Bundle.${HEX}\nfeature: Feature.${HEX}\nname: f`;
    const featureYml = `_hid: Feature.${HEX}\ntype: feature\nbundle: Bundle.${HEX}\nname: billing\nrequires:\n  - bundle: Bundle.${HEX}\n    # the customers of masterdata\n    feature: Feature.${HEX}\n    label: Masterdata`;
    const flowRequires = `_hid: Bundle.${HEX}\ntype: bundle\nname: b\nrequires: [{ bundle: Bundle.${HEX}, feature: Feature.${HEX} }]`;
    const entity = `_hid: Entity.${HEX}\ntype: entity\nbundle: Bundle.${HEX}\nname: order\nfields:\n  feature: Field__string.${HEX}\n  bundle: Field__string.${HEX}\n  title: Field__string.${HEX}`;
    const entityFlow = `_hid: Entity.${HEX}\ntype: entity\nbundle: Bundle.${HEX}\nname: order\nfields: { feature: Field__string.${HEX} }`;
    const view = `_hid: View.${HEX}\ntype: view\nbundle: Bundle.${HEX}\nname: v\nsettings:\n  - bundle: Bundle.${HEX}`;

    report("Reference positions of bundle and feature", [
        ["feature at the top level of a form expects Feature", same(expectedAt(form, 3, "form"), ["Feature"])],
        ["bundle at the top level of a form expects Bundle", same(expectedAt(form, 2, "form"), ["Bundle"])],
        ["bundle in a requires entry expects Bundle", same(expectedAt(featureYml, 5, "feature"), ["Bundle"])],
        ["feature in a requires entry (after a comment) expects Feature", same(expectedAt(featureYml, 7, "feature"), ["Feature"])],
        ["bundle in a flow requires entry expects Bundle", same(expectedAt(flowRequires, 3, "bundle"), ["Bundle"])],
        ["a field named feature in an entity expects nothing", same(expectedAt(entity, 5, "entity"), [])],
        ["a field named bundle in an entity expects nothing", same(expectedAt(entity, 6, "entity"), [])],
        ["a field named feature in a flow map expects nothing", same(expectedAt(entityFlow, 4, "entity"), [])],
        ["bundle in a list entry of another key expects nothing", same(expectedAt(view, 5, "view"), [])],
        ["another key of an entity stays a reference by key", same(expectedAt(entity, 7, "entity"), resolveAllTargetTypes("title", "entity"))],
        ["completion of feature at the top level offers Feature", resolveTargetType("feature", "form", []) === "Feature"],
        ["completion of feature below fields offers nothing", resolveTargetType("feature", "entity", ["fields"]) === undefined],
    ]);

    const columns = "_hid: View.x\ntype: view\nviewType:\n  table:\n    columns:\n      - field: Field__string.x\n        sortable: true";
    const lines = columns.split("\n");
    report("Key paths at a line", [
        ["a key of a list entry is inside items", enclosingKeyPath(lines, 6, 8).join(".") === "viewType.table.columns.items"],
        ["the key on the hyphen line is inside items too", enclosingKeyPath(lines, 5, 8).join(".") === "viewType.table.columns.items"],
        ["the hyphen column itself is the list (key completion)", enclosingKeyPath(lines, 5, 6).join(".") === "viewType.table.columns"],
        ["a top-level key has no parents", enclosingKeyPath(lines, 1, 0).length === 0],
    ]);
}

/**
 * A feature is a root even when the user's `herp.orphans.excludedTypes` was set before feature
 * joined the default and lacks it: deleting a feature yml that no config names uninstalls it.
 */
function checkOrphansWithUserList(): void {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "herp-orphans-"));
    try {
        const HEX = "6b12a0766f38c5e88040e87a";
        const featureFile = path.join(directory, "billing.feature.yml");
        const formFile = path.join(directory, "lost.form.yml");
        fs.writeFileSync(featureFile, `_hid: Feature.${HEX}\ntype: feature\nbundle: Bundle.${HEX}\nname: billing\n`);
        fs.writeFileSync(formFile, `_hid: Form.${HEX}\ntype: form\nbundle: Bundle.${HEX}\nname: lost\n`);
        const entry = (hid: string, type: string, filePath: string): IndexedConfig =>
            ({ hid, type, typePrefix: hidPrefixForType(type), filePath, hidLine: 0, docIndex: 0, raw: {} });
        const entries = new Map<string, IndexedConfig[]>([
            [featureFile, [entry(`Feature.${HEX}`, "feature", featureFile)]],
            [formFile, [entry(`Form.${HEX}`, "form", formFile)]],
        ]);
        const index: OrphanIndex = {
            paths: () => entries.keys(),
            forPathAll: (filePath) => entries.get(filePath) ?? [],
            get: (hid) => [...entries.values()].flat().find((candidate) => candidate.hid === hid),
        };
        const orphans = findOrphans(index, { excludeTypes: new Set(["bundle", "menu"]) }).map((orphan) => orphan.type);

        report("Orphans with a user list that lacks feature", [
            ["ALWAYS_ROOT_TYPES lists feature", ALWAYS_ROOT_TYPES.some((type) => type === "feature")],
            ["a feature yml no config names is no orphan", !orphans.includes("feature")],
            ["a form no config names still is one", orphans.includes("form")],
        ]);
    } finally {
        fs.rmSync(directory, { recursive: true, force: true });
    }
}

main();
