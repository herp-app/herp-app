#!/usr/bin/env node
/**
 * @file What still has to be published — the plan step of the release pipeline.
 *
 * The release itself is cut by hand (release notes, `changeset version`, `syncAppManifests`), so by
 * the time this runs every version number is already in the repository. The only open question is
 * which of those versions the world has not seen yet, and that is asked of the registries
 * themselves: an image tag that Docker Hub already serves is done, a package version npm already
 * has is done. Nothing else decides it — no tags, no commit parsing, no state carried between runs.
 *
 * That makes the whole pipeline idempotent: a push to main that is not a release finds nothing to
 * do, a run that half failed can simply be started again, and a unit can be rebuilt by deleting
 * nothing and bumping nothing. It also means the plan is honest about a release that was only
 * partly pushed, which is exactly the case a human loses track of.
 *
 * Usage:
 *   node scripts/releaseMatrix.mjs images   [--only core,email] [--github-output]
 *   node scripts/releaseMatrix.mjs packages [--only herp-app]   [--github-output]
 *
 * `--github-output` writes `matrix` (a json array for one matrix axis) and `count` to
 * $GITHUB_OUTPUT, and a table to $GITHUB_STEP_SUMMARY. Without it everything goes to stdout, which
 * is how you ask the question locally.
 */
import { readFileSync, existsSync, appendFileSync, readdirSync } from 'node:fs';
import * as Path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = Path.resolve(Path.dirname(fileURLToPath(import.meta.url)), '..');

/** The Docker Hub namespace every image of this repository lives in. */
const NAMESPACE = 'herpapp';

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** The manifest's version, read without a yaml parser: CI has no install behind it. */
function manifestVersion(file) {
    const match = readFileSync(file, 'utf8').match(/^version:\s*["']?([^"'\s#]+)/m);
    return match?.[1];
}


/**
 * The client of the backup app: it runs on every machine that is backed up, so it is an image of its
 * own without being an app. It stands outside the workspace build, so its folder is its context.
 */
function backupClientUnit() {
    const folder = 'apps/herp-apps/backup/client';
    const version = json(Path.join(ROOT, folder, 'package.json')).version;
    // The client reports the constant to the app, the image is tagged with the package version.
    const reported = readFileSync(Path.join(ROOT, folder, 'src/config.ts'), 'utf8').match(/CLIENT_VERSION = "([^"]+)"/)?.[1];
    if (reported !== version) {
        fail(`backup-client: CLIENT_VERSION says ${reported}, package.json says ${version}`);
    }
    return { name: 'backup-client', image: `${NAMESPACE}/backup-client`, dockerfile: `${folder}/Dockerfile`, context: folder, version };
}


/**
 * Every image this repository ships: the core, the backup client, and each app that carries a
 * manifest next to a Dockerfile. The apps are found by walking, not listed by hand — a new app is in
 * the pipeline the moment it has the two files. The enterprise apps in `apps/herp-ee` are not looked
 * at: their images do not go to the public namespace.
 */
function imageUnits() {
    const units = [{
        name: 'core',
        image: `${NAMESPACE}/herp-app`,
        dockerfile: 'apps/api/Dockerfile',
        context: '.',
        version: json(Path.join(ROOT, 'apps/api/package.json')).version,
    }, backupClientUnit()];

    const appsRoot = Path.join(ROOT, 'apps/herp-apps');
    for (const folder of readdirSync(appsRoot, { withFileTypes: true })) {
        if (!folder.isDirectory() || folder.name.startsWith('_')) {
            continue;
        }
        // The manifest sits in the app folder, or one level below it when the app ships more than
        // one piece (backup has a server and a client; only the server is the app).
        const candidates = [folder.name, ...readdirSync(Path.join(appsRoot, folder.name), { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => `${folder.name}/${entry.name}`)];

        for (const candidate of candidates) {
            const directory = Path.join(appsRoot, candidate);
            if (!existsSync(Path.join(directory, 'manifest.yml')) || !existsSync(Path.join(directory, 'Dockerfile'))) {
                continue;
            }
            const version = json(Path.join(directory, 'package.json')).version;
            const inManifest = manifestVersion(Path.join(directory, 'manifest.yml'));
            // The manifest version is what a core compares an update against, the package version is
            // what changesets bumps. They drift exactly when syncAppManifests was forgotten, and a
            // release built from that drift installs an app that reports the wrong version forever.
            if (inManifest !== version) {
                fail(`${candidate}: manifest.yml says ${inManifest}, package.json says ${version} — run "node scripts/syncAppManifests.mjs"`);
            }
            units.push({
                name: folder.name,
                // The marketplace catalog on herp.app names the images the same way.
                image: `${NAMESPACE}/${folder.name}`,
                dockerfile: `apps/herp-apps/${candidate}/Dockerfile`,
                context: '.',
                version,
            });
            break;
        }
    }

    return units;
}


/** Every package that may go to npm: the workspace packages that are not marked private. */
function packageUnits() {
    const packagesRoot = Path.join(ROOT, 'packages');
    return readdirSync(packagesRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && existsSync(Path.join(packagesRoot, entry.name, 'package.json')))
        .map((entry) => ({ directory: entry.name, ...json(Path.join(packagesRoot, entry.name, 'package.json')) }))
        .filter((pkg) => pkg.private !== true)
        .map((pkg) => ({ name: pkg.name, version: pkg.version, directory: `packages/${pkg.directory}` }));
}


/** Does Docker Hub already serve this tag? */
async function imagePublished(unit) {
    const response = await fetch(`https://hub.docker.com/v2/repositories/${unit.image}/tags/${unit.version}/`);
    if (response.status === 200 || response.status === 404) {
        return response.status === 200;
    }
    fail(`Docker Hub answered ${response.status} for ${unit.image}:${unit.version}`);
}


/** Does npm already have this version? */
async function packagePublished(unit) {
    const response = await fetch(`https://registry.npmjs.org/${unit.name}/${unit.version}`);
    if (response.status === 200 || response.status === 404) {
        return response.status === 200;
    }
    fail(`npm answered ${response.status} for ${unit.name}@${unit.version}`);
}


function fail(message) {
    console.error(`releaseMatrix: ${message}`);
    process.exit(1);
}


const [kind, ...rest] = process.argv.slice(2);
if (kind !== 'images' && kind !== 'packages') {
    fail('say "images" or "packages"');
}
const onlyIndex = rest.indexOf('--only');
const only = onlyIndex >= 0 ? (rest[onlyIndex + 1] ?? '').split(',').map((name) => name.trim()).filter(Boolean) : [];
const toGithub = rest.includes('--github-output');

const all = kind === 'images' ? imageUnits() : packageUnits();
const asked = only.length ? all.filter((unit) => only.includes(unit.name)) : all;
if (only.length) {
    const unknown = only.filter((name) => !all.some((unit) => unit.name === name));
    if (unknown.length) {
        fail(`no such unit: ${unknown.join(', ')} — this repository has ${all.map((unit) => unit.name).join(', ')}`);
    }
}

const published = await Promise.all(asked.map((unit) => (kind === 'images' ? imagePublished(unit) : packagePublished(unit))));
const pending = asked.filter((_, index) => !published[index]);

const rows = asked.map((unit, index) => `| ${unit.name} | ${unit.version} | ${published[index] ? 'published' : '**to build**'} |`);
const table = [`| unit | version | state |`, `| --- | --- | --- |`, ...rows].join('\n');

console.log(table);
console.log(`\n${pending.length} of ${asked.length} to publish${pending.length ? `: ${pending.map((unit) => `${unit.name} ${unit.version}`).join(', ')}` : ''}`);

if (toGithub && process.env.GITHUB_OUTPUT) {
    // A plain array, because it fills one axis of a matrix that also has the architecture.
    appendFileSync(process.env.GITHUB_OUTPUT, `matrix=${JSON.stringify(pending)}\n`);
    appendFileSync(process.env.GITHUB_OUTPUT, `count=${pending.length}\n`);
}
if (toGithub && process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${kind} to publish\n\n${table}\n`);
}
