/**
 * Assemble the core's in-product release notes from the pending changesets.
 *
 * Run this BEFORE `pnpm changeset version` (which consumes the changesets): it reads the pending
 * `.changeset/*.md`, keeps the ones that bump the core (api/web), groups their summaries by the
 * audience tag in the body (`user:` / `admin:` / `dev:`) and writes
 * `apps/api/releases/<version>.md` — the audience-split notes the running core shows.
 *
 * Audience convention (see docs/RELEASING.md): each summary line starts with a tag — one changeset
 * may carry several lines, each filed on its own —
 *   user:  end-user visible        → "For users"
 *   admin: admins / app-builders    → "For admins & app-builders"
 *   dev:   internal only            → kept in CHANGELOG, hidden from the product notes
 * An untagged core changeset is filed under "admin" with a warning, never silently dropped.
 *
 * Version: pass it as the first argument (recommended, matches the release you are cutting);
 * otherwise it is computed from apps/api/package.json plus the highest pending bump.
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as Path from 'node:path';

const root = Path.resolve(Path.dirname(fileURLToPath(import.meta.url)), '..');
const changesetDir = Path.join(root, '.changeset');
const releasesDir = Path.join(root, 'apps', 'api', 'releases');

const CORE_PACKAGES = new Set(['api', 'web']);
const BUMP_RANK = { patch: 1, minor: 2, major: 3 };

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

const files = readdirSync(changesetDir).filter((f) => f.endsWith('.md') && f !== 'README.md');
const entries = { user: [], admin: [] };
let maxBump = 0;
let devHidden = 0;

for (const file of files) {
    const parsed = parseChangeset(readFileSync(Path.join(changesetDir, file), 'utf8'));
    if (!parsed) continue;
    const corePackages = Object.keys(parsed.releases).filter((p) => CORE_PACKAGES.has(p));
    if (corePackages.length === 0) continue; // SDK-only changeset — not a core note.

    for (const p of corePackages) maxBump = Math.max(maxBump, BUMP_RANK[parsed.releases[p]] ?? 0);

    for (const entry of parseEntries(parsed.body)) {
        if (entry.audience === 'dev') { devHidden++; continue; }
        if (!entry.audience) console.warn(`changeset ${file} has an entry without a user:/admin:/dev: tag — filed under "For admins & app-builders".`);
        entries[entry.audience ?? 'admin'].push(entry.text);
    }
}

let version = process.argv[2];
if (!version) {
    const current = JSON.parse(readFileSync(Path.join(root, 'apps', 'api', 'package.json'), 'utf8')).version;
    const [maj, min, pat] = current.split('.').map(Number);
    version = maxBump === 3 ? `${maj + 1}.0.0` : maxBump === 2 ? `${maj}.${min + 1}.0` : `${maj}.${min}.${pat + 1}`;
}
if (!/^\d+\.\d+\.\d+/.test(version)) {
    console.error(`"${version}" is not a semantic version.`);
    process.exit(1);
}

if (entries.user.length === 0 && entries.admin.length === 0) {
    console.error('No core release notes found in the pending changesets — nothing to assemble.');
    process.exit(1);
}

const section = (title, items) => (items.length ? `## ${title}\n\n${items.map((i) => `- ${i}`).join('\n')}\n` : '');
const date = new Date().toISOString().slice(0, 10);
const doc = `---\ntitle: herp ${version}\ndate: ${date}\n---\n\n`
    + [section('For users', entries.user), section('For admins & app-builders', entries.admin)].filter(Boolean).join('\n');

mkdirSync(releasesDir, { recursive: true });
const outPath = Path.join(releasesDir, `${version}.md`);
writeFileSync(outPath, doc.trimEnd() + '\n');
console.log(`Wrote ${Path.relative(root, outPath)} — ${entries.user.length} user, ${entries.admin.length} admin${devHidden ? `, ${devHidden} dev hidden` : ''}.`);
