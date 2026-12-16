/**
 * Carry the version changesets just wrote into each app's manifest.yml.
 *
 * Run this AFTER `pnpm changeset version`. Changesets knows package.json; herp knows manifest.yml —
 * that is the version an app registers under, the one the core compares against what is installed,
 * and the one an update's migrations and release notes are keyed by. Nothing else reads the app's
 * package.json version at runtime, so leaving the two apart means bumping a number that changes
 * nothing an operator can see.
 *
 * The core is deliberately not touched: its manifest is generated at build time from
 * `apps/api/manifest.template.yml`. Apps ship their manifest as the author wrote it, so this
 * rewrites the one line and leaves the file — comments, order, spacing — exactly as it was.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as Path from 'node:path';

const root = Path.resolve(Path.dirname(fileURLToPath(import.meta.url)), '..');

/** Never walked: build output, and islands. An island is a folder with a `pnpm-workspace.yaml` of
 *  its own (its own lockfile, often its own repository), which the herp workspace excludes for the
 *  same reason — it releases itself. */
const SKIP = ['node_modules', 'build', 'dist', '.git'];

/** Whether a folder is an island: it carries its own pnpm workspace. */
const isIsland = (dir) => existsSync(Path.join(dir, 'pnpm-workspace.yaml'));

/** Ordered comparison, so a sync can tell "not yet carried over" from "drifted the wrong way". */
const compare = (a, b) => {
    const parts = (v) => v.split('-')[0].split('.').map(Number);
    const [x, y] = [parts(a), parts(b)];
    for (let i = 0; i < 3; i++) {
        if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0) ? 1 : -1;
    }
    return 0;
};

/** Every app in the tree: a folder holding both a package.json and a manifest.yml. */
function discoverApps(directory, depth = 0) {
    if (depth > 3) return [];
    const found = [];
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (!entry.isDirectory() || SKIP.includes(entry.name)) continue;
        const dir = Path.join(directory, entry.name);
        if (isIsland(dir)) continue;
        if (existsSync(Path.join(dir, 'package.json')) && existsSync(Path.join(dir, 'manifest.yml'))) {
            found.push(dir);
            continue;
        }
        found.push(...discoverApps(dir, depth + 1));
    }
    return found;
}

let changed = 0;
let failed = false;

for (const dir of discoverApps(Path.join(root, 'apps'))) {
    const relative = Path.relative(root, dir);
    const packageJson = JSON.parse(readFileSync(Path.join(dir, 'package.json'), 'utf8'));
    const version = String(packageJson.version ?? '');
    if (!/^\d+\.\d+\.\d+/.test(version)) {
        console.error(`${relative}: package.json version "${version}" is not semantic — manifest left alone.`);
        failed = true;
        continue;
    }

    const manifestPath = Path.join(dir, 'manifest.yml');
    const manifest = readFileSync(manifestPath, 'utf8');
    const line = manifest.match(/^version:[ \t]*(.*)$/m);
    if (!line) {
        console.error(`${relative}: manifest.yml has no "version:" line — an app without one cannot be installed.`);
        failed = true;
        continue;
    }

    const current = line[1].trim().replace(/^['"]|['"]$/g, '');
    if (current === version) {
        continue;
    }
    if (/^\d+\.\d+\.\d+/.test(current) && compare(current, version) > 0) {
        // The manifest is what an installed instance compares against, so it is the number that
        // actually shipped. A package.json behind it means the app was versioned by hand before it
        // joined this flow — seed package.json from the manifest once, rather than downgrading it.
        console.error(`${relative}: manifest.yml is at ${current}, package.json at ${version} — refusing to move the manifest backwards. Set package.json to ${current} once, then release from there.`);
        failed = true;
        continue;
    }

    writeFileSync(manifestPath, manifest.replace(/^version:[ \t]*.*$/m, `version: ${version}`));
    changed++;
    console.log(`${relative}: manifest.yml ${current || '(empty)'} → ${version}`);

    // The notes are written before the bump, from the version this run just confirmed. A missing
    // file is not fatal — a dev-only release ships none — but it is worth seeing at release time.
    if (!existsSync(Path.join(dir, 'releases', `${version}.md`))) {
        console.warn(`${relative}: no releases/${version}.md — the update review will show this version without notes.`);
    }
}

if (!changed) {
    console.log('App manifests already carry their package.json version.');
}
process.exit(failed ? 1 : 0);
