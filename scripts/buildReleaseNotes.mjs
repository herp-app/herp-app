/**
 * Assemble the in-product release notes of every release unit from the pending changesets.
 *
 * Run this BEFORE `pnpm changeset version` (which consumes the changesets): it reads the pending
 * `.changeset/*.md`, sorts their entries by the unit they belong to — the core (api/web) and every
 * installable app — groups each unit's summaries by the audience tag in the body (`user:` /
 * `admin:` / `dev:`) and writes `<unit>/releases/<version>.md`, the audience-split notes the
 * running core and the app review show.
 *
 * A unit is what carries a `manifest.yml` and a `releases/` folder: `apps/api` for the core, and
 * every app under `apps/` for itself. Which one a changeset belongs to is decided by the package
 * names in its frontmatter, so a changeset touching an app and the core files its entries in both.
 *
 * Audience convention (see docs/RELEASING.md): each summary line starts with a tag — one changeset
 * may carry several lines, each filed on its own —
 *   user:  end-user visible        → "For users"
 *   admin: admins / app-builders    → "For admins & app-builders"
 *   dev:   internal only            → kept in CHANGELOG, hidden from the product notes
 * An untagged changeset is filed under "admin" with a warning, never silently dropped.
 *
 * Version: the first argument sets the CORE's version (recommended, matches the release you are
 * cutting); every other unit computes its own from its package.json plus the highest pending bump,
 * because apps are versioned independently. `syncAppManifests.mjs` writes those numbers into the
 * app manifests after `changeset version` has bumped the package.json files.
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as Path from 'node:path';

const root = Path.resolve(Path.dirname(fileURLToPath(import.meta.url)), '..');
const changesetDir = Path.join(root, '.changeset');

const CORE_PACKAGES = ['api', 'web'];
const BUMP_RANK = { patch: 1, minor: 2, major: 3 };

/** Never walked: build output, and islands. An island is a folder with a `pnpm-workspace.yaml` of
 *  its own (its own lockfile, often its own repository), which the herp workspace excludes for the
 *  same reason — it releases itself. */
const SKIP = ['node_modules', 'build', 'dist', '.git'];

/** Whether a folder is an island: it carries its own pnpm workspace. */
const isIsland = (dir) => existsSync(Path.join(dir, 'pnpm-workspace.yaml'));

function parseChangeset(text) {
    const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (!m) return null;
    const releases = {};
    for (const line of m[1].split('\n')) {
        const lm = line.match(/^\s*["']?([^"':]+)["']?\s*:\s*(patch|minor|major)\s*$/);
        if (lm) releases[lm[1].trim()] = lm[2];
    }
    return { releases, body: m[2].trim() };
}

/** Opens a new entry: an audience tag, optionally behind a markdown list marker. */
const ENTRY_TAG = /^[ \t]*(?:[-*+]\s+)?(user|admin|dev)\s*:\s*/i;

/**
 * Split a changeset body into the entries it carries. A changeset may hold more
 * than one — a release assembled by hand from many commits ends up in a single
 * file — so every tagged line becomes its own note under its own heading
 * instead of collapsing into one run-on sentence.
 *
 * A line without a tag continues the entry above it, so wrapped text stays
 * together; a body with no tag at all stays one entry, which the caller files
 * under "admin". Nothing is dropped either way.
 */
function parseEntries(body) {
    const entries = [];
    for (const line of body.split('\n')) {
        const tag = line.match(ENTRY_TAG);
        if (tag) {
            entries.push({ audience: tag[1].toLowerCase(), text: line.slice(tag[0].length) });
        } else if (entries.length > 0) {
            entries[entries.length - 1].text += ' ' + line;
        } else if (line.trim()) {
            entries.push({ audience: null, text: line });
        }
    }
    return entries
        .map((entry) => ({ audience: entry.audience, text: entry.text.trim().replace(/\s+/g, ' ') }))
        .filter((entry) => entry.text);
}

/**
 * Every app in the tree: a folder holding both a package.json and a manifest.yml.
 *
 * Found by walking rather than by a list, because an app is a folder somebody adds — a list here
 * would silently leave the newest one out of its own release. The core is not among them: its
 * manifest is generated at build time from a template, so it is added by hand below.
 */
function discoverApps(directory, depth = 0) {
    if (depth > 3) return [];
    const found = [];
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (!entry.isDirectory() || SKIP.includes(entry.name)) continue;
        const dir = Path.join(directory, entry.name);
        if (isIsland(dir)) continue;
        if (existsSync(Path.join(dir, 'package.json')) && existsSync(Path.join(dir, 'manifest.yml'))) {
            const name = JSON.parse(readFileSync(Path.join(dir, 'package.json'), 'utf8')).name;
            found.push({ label: name, packages: [name], dir });
            continue;
        }
        found.push(...discoverApps(dir, depth + 1));
    }
    return found;
}

/** The release units: the core first, then every app, each with the folder its notes live in. */
const units = [
    { label: 'core', packages: CORE_PACKAGES, dir: Path.join(root, 'apps', 'api'), version: process.argv[2] },
    ...discoverApps(Path.join(root, 'apps')),
];

const nextVersion = (dir, maxBump) => {
    const current = JSON.parse(readFileSync(Path.join(dir, 'package.json'), 'utf8')).version;
    const [maj, min, pat] = current.split('.').map(Number);
    return maxBump === 3 ? `${maj + 1}.0.0` : maxBump === 2 ? `${maj}.${min + 1}.0` : `${maj}.${min}.${pat + 1}`;
};

const changesets = readdirSync(changesetDir)
    .filter((f) => f.endsWith('.md') && f !== 'README.md')
    .map((file) => ({ file, parsed: parseChangeset(readFileSync(Path.join(changesetDir, file), 'utf8')) }))
    .filter((entry) => entry.parsed);

let matched = 0;
let written = 0;

for (const unit of units) {
    const entries = { user: [], admin: [] };
    let maxBump = 0;
    let devHidden = 0;

    for (const { file, parsed } of changesets) {
        const relevant = Object.keys(parsed.releases).filter((p) => unit.packages.includes(p));
        if (relevant.length === 0) continue;
        matched++;

        for (const p of relevant) maxBump = Math.max(maxBump, BUMP_RANK[parsed.releases[p]] ?? 0);

        for (const entry of parseEntries(parsed.body)) {
            if (entry.audience === 'dev') { devHidden++; continue; }
            if (!entry.audience) console.warn(`changeset ${file} has an entry without a user:/admin:/dev: tag — filed under "For admins & app-builders".`);
            entries[entry.audience ?? 'admin'].push(entry.text);
        }
    }

    if (maxBump === 0) continue; // nothing pending for this unit

    if (entries.user.length === 0 && entries.admin.length === 0) {
        console.log(`${unit.label}: ${devHidden} dev-only entr${devHidden === 1 ? 'y' : 'ies'} — no product notes to write.`);
        continue;
    }

    const version = unit.version ?? nextVersion(unit.dir, maxBump);
    if (!/^\d+\.\d+\.\d+/.test(version)) {
        console.error(`"${version}" is not a semantic version.`);
        process.exit(1);
    }

    const section = (title, items) => (items.length ? `## ${title}\n\n${items.map((i) => `- ${i}`).join('\n')}\n` : '');
    const date = new Date().toISOString().slice(0, 10);
    const title = unit.label === 'core' ? `herp ${version}` : `${unit.label} ${version}`;
    const doc = `---\ntitle: ${title}\ndate: ${date}\n---\n\n`
        + [section('For users', entries.user), section('For admins & app-builders', entries.admin)].filter(Boolean).join('\n');

    const releasesDir = Path.join(unit.dir, 'releases');
    mkdirSync(releasesDir, { recursive: true });
    const outPath = Path.join(releasesDir, `${version}.md`);
    writeFileSync(outPath, doc.trimEnd() + '\n');
    written++;
    console.log(`Wrote ${Path.relative(root, outPath)} — ${entries.user.length} user, ${entries.admin.length} admin${devHidden ? `, ${devHidden} dev hidden` : ''}.`);
}

if (matched === 0) {
    console.error('No pending changeset names a release unit (the core or an app) — nothing to assemble.');
    process.exit(1);
}
if (written === 0) {
    console.log('Nothing user-facing pending — the changesets carry dev-only entries.');
}
