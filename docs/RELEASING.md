# Releasing herp

How versions, changelogs and release notes work in this monorepo — and what you do on every
PR. Read the first two sections once; the rest is reference for whoever cuts a release.

## Release units

The repo releases two kinds of independently-versioned things. They are versioned differently on
purpose — don't force one scheme onto both.

| Unit | What | Version source | Notes shown to | Published as |
| --- | --- | --- | --- | --- |
| **herp core** | `apps/api` + `apps/web`, bundled into **one** image | Changesets → `package.json` (api & web in lockstep) → build injects into `manifest.yml` | operators / users, in-product | Docker image |
| **SDK packages** | `packages/herp-connect`, `packages/herp-app` | Changesets, independent semver | integrators | npm / registry |
| **Apps** | every folder under `apps/` with a `manifest.yml` (backup, webdav, invoice, …) | Changesets → `package.json` → `syncAppManifests.mjs` writes it into `manifest.yml` | operators, in the install/update review | Docker image per app |

An app is its own release unit: it carries its own version, its own `releases/<version>.md` and its
own image, and it is released whenever it changes — independently of the core. What makes a folder
one is the `manifest.yml` next to its `package.json`; nothing has to be registered anywhere.

The packages below the SDKs have no release of their own with notes. `herp-types`, `herp-expressions`
and `herp-times` go to npm because the SDKs depend on them; `herp-core`, `herp-context` and `herp-mcp`
stay private and are compiled into the core and the apps.

## Day-to-day: add a changeset with every PR

A changeset is a small file describing what your PR changes and how it bumps versions. Adding one
per PR is what lets the release be assembled without archaeology over the git log later.

```bash
pnpm changeset
```

Pick the affected packages, choose the bump, write a one-line summary. Bump rules:

- **minor** — a new feature.
- **patch** — a bug fix or internal-only change.
- **major** — reserved; we are pre-1.0 for the core, so avoid it unless intentionally breaking.

### Audience convention in the summary

The core's user-facing release notes are split by audience. Encode that in the **summary body**
(changeset frontmatter can only hold `package: bump`, so it must go in the text) with a leading
tag:

```markdown
---
"api": minor
"web": minor
---
user: Filters can now be saved and reused from a saved-filter menu.
```

- `user:` — end-user visible. Lands under **For users**.
- `admin:` — for admins / app-builders (designers, config, permissions, services). Lands under **For admins & app-builders**.
- `dev:` — internal only. Kept in `CHANGELOG.md`, **not** shown in the product notes.

One changeset per PR, one audience — narrow PRs make the split accurate. An emoji in front of the
summary is welcome (see the 0.6.0 entries for the theme→emoji set).

### Several notes in one changeset

A release assembled by hand from many commits does not fit that shape, so a changeset may also
carry **one note per line**, each with its own tag — they are filed independently:

```markdown
---
"api": patch
"web": patch
---
user: 🕒 The timeline shows what actually changed.
admin: 🔀 Workflow designer saves dialog-button changes.
dev: 🧹 Split the apps module into per-concern files.
```

A leading `-` / `*` list marker is allowed. A line **without** a tag continues the note above it,
so wrapped text stays one entry — which means a line meant as its own note must carry its own tag.
A body with no tag at all stays one note and is filed under **For admins & app-builders** with a
warning; nothing is ever dropped. Note that the generated `CHANGELOG.md` still shows the body as
written — the per-line split only shapes the in-product notes.

## Cutting a release

1. **Assemble the in-product notes** — before the changesets are consumed. From the repo root:
   ```bash
   node scripts/buildReleaseNotes.mjs <version>
   ```
   It reads the pending changesets, sorts their entries by release unit, groups each unit's
   summaries by the `user:` / `admin:` / `dev:` tag and writes `<unit>/releases/<version>.md`, split
   into **For users** / **For admins & app-builders** (`dev:` entries stay in the CHANGELOG only).
   This is what the running core shows in its about/update views and what an operator reads before
   an app update — review it. The argument sets the **core's** version; each app computes its own
   from its `package.json` plus the highest bump pending for it, because apps version independently.
   A unit whose pending changesets are all `dev:` gets no notes file, which is not an error.

2. **Bump + changelog.**
   ```bash
   pnpm changeset version
   ```
   This consumes the pending changesets, bumps `api`/`web` (and any SDK or app package that had
   changesets) and writes each package's `CHANGELOG.md`. The core's `api` and `web` land on the same
   number — they are a `fixed` group in `.changeset/config.json`, so a changeset naming only one of
   them still bumps both. Which packages changesets even offers comes from `pnpm-workspace.yaml`;
   the root `package.json` must carry **no** `workspaces` field, or the tool reads that instead and
   the apps disappear from the list.

3. **Carry the app versions into their manifests.**
   ```bash
   node scripts/syncAppManifests.mjs
   ```
   Changesets knows `package.json`; herp knows `manifest.yml` — that is the version an app registers
   under and the one the core compares against what is installed. This writes the one line and warns
   about an app version that has no release notes. It refuses to move a manifest **backwards**: a
   manifest ahead of its `package.json` means the app was versioned by hand before it joined this
   flow, and the fix is to seed `package.json` from the manifest once — never to downgrade what
   already shipped. The core is not touched: its manifest is built from a template. Commit the
   result together with the bump.

4. **Build.** `apps/api`'s build injects the `package.json` version into `manifest.yml`
   (`scripts/buildManifest.mjs`), bundles the web SPA into the image and copies `releases/` along.
   That step also refuses to build when `api` and `web` carry different versions, so a drifted
   state can never reach an image.
   The running core reads its version from `manifest.yml`
   (`apps/api/src/system/coreUpdate/CoreIdentityService.ts`); `package.json` is only the dev fallback.

5. **Ship.** Push to `main`, the pipeline below builds the images and puts them on Docker Hub.
   Instances then find the new versions by themselves. [DEPLOY.md](DEPLOY.md) shows how to build an
   image by hand.

## The pipeline on GitHub

Steps 1 to 3 stay by hand — the notes and the version numbers are editorial work. What follows them
is mechanical, and that is what the workflows in `.github/workflows` do.

`scripts/releaseMatrix.mjs` is the whole decision: it reads every unit's version out of the tree and
asks the registries which of them are already served. Docker Hub answers for the images, npm for the
packages, and only what is missing gets built. No tags, no commit parsing, nothing remembered
between runs — a push that is not a release finds nothing to do, a half-failed release can be
started again, and you can always ask the same question locally:

```bash
node scripts/releaseMatrix.mjs images
node scripts/releaseMatrix.mjs packages
```

The backup client is the one image that is neither the core nor an app. Its version stands in
`apps/herp-apps/backup/client/package.json` and in `CLIENT_VERSION` in its `src/config.ts`, raise
both together.

Packages with `private: true` (`herp-core`, `herp-mcp`, `herp-context`) never go to npm, and the
enterprise apps in `apps/herp-ee` are not looked at.

| Workflow | When | What it does |
| --- | --- | --- |
| `release-images.yml` | push to `main`, or by hand | Gate, then per unit one amd64 and one arm64 job that push by digest, then one manifest list carrying `<version>` and `latest` |
| `release-packages.yml` | by hand | Packs and publishes the packages npm does not have |
| `release-vscode.yml` | by hand | Regenerates the schema dump, builds the `.vsix` and publishes it when `publish` is ticked |
| `pull-request.yaml` | every pull request | Build, type-check, tests, lint, the generated-files check and the phone app |

`main` only ever receives release commits, which is why the push is the signal. The architectures
are built in separate jobs on purpose: both in one job runs two web builds at once and dies on
memory, and the native arm64 runner costs nothing on a public repository. The tags appear only in
the merge job, so a half-finished release never leaves `latest` pointing at one architecture.

While the repository is private a push to `main` does nothing (the plan job checks it), so nothing
eats the small included Actions allowance by accident.

### Set up once

**Docker Hub.** Two repository secrets: `DOCKERHUB_USERNAME` is the personal login of someone who may
create repositories in the organisation `herpapp`, `DOCKERHUB_TOKEN` a personal access token of that
account with read and write. New repositories of the organisation have to be public by default.

**npm.** No token is stored, npm trusts the workflow file itself. That trust is a setting of a
package, so the very first version of each package goes out by hand:

```bash
pnpm install --frozen-lockfile
pnpm --filter herp-ui tokens
pnpm turbo run build --filter='./packages/**'
npm login
pnpm -r --filter './packages/**' publish --access public --no-git-checks
```

Then, for every package on npmjs.com under Settings → Trusted publishing: organisation `herp-app`,
repository `herp-app`, workflow `release-packages.yml`, and tick that `npm publish` is allowed. npm
drops a new entry that is not used within two days, so do this right before the next release of the
packages.

**VS Code marketplace.** No token either. On marketplace.visualstudio.com/manage open the publisher
`herp`, then Trusted Publishing → Create: owner `herp-app`, repository `herp-app`, workflow
`release-vscode.yml`.

## Where the pieces live

| Path | Purpose |
| --- | --- |
| `.changeset/*.md` | pending, unreleased changesets (one per PR) |
| `.changeset/config.json` | changesets config — `fixed` holds the api/web lockstep, `ignore` lists units it must **not** version |
| `.changeset/changelog-herp.cjs` | changelog formatter — the stock one, with the audience tags stripped out |
| `apps/api/package.json`, `apps/web/package.json` | the core's version (kept in lockstep) |
| `apps/api/CHANGELOG.md`, `apps/web/CHANGELOG.md` | generated technical changelog, grouped by bump |
| `apps/api/manifest.template.yml` | the manifest the build fills with the version (`version:` is a placeholder) |
| `apps/api/scripts/buildManifest.mjs` | writes `build/manifest.yml` from the template + `package.json` version; fails on api/web version drift |
| `scripts/buildReleaseNotes.mjs` | assembles `<unit>/releases/<version>.md` from the tagged changesets, for the core and every app |
| `scripts/syncAppManifests.mjs` | writes each app's bumped `package.json` version into its `manifest.yml` |
| `scripts/releaseMatrix.mjs` | asks Docker Hub and npm which versions in the tree are not published yet, and hands the rest to the build |
| `.github/workflows/gate.yml` | build, type-check and tests, called by every pull request and by the image release. The api and web tests run in shards side by side |
| `.github/workflows/release-images.yml` | the image half of a release: gate, per-architecture build, manifest list |
| `.github/workflows/release-packages.yml` | the npm half of a release |
| `.github/workflows/release-vscode.yml` | the vscode extension |
| `apps/api/releases/<version>.md` | in-product release notes, audience-split, shipped in the image |
| `apps/herp-apps/<app>/manifest.yml` | an app's version of record — what it registers under and what updates compare |
| `apps/herp-apps/<app>/releases/<version>.md` | an app's release notes, shown in its install/update review |

## Why not one tool for everything

Changesets is kept for what it is good at: per-PR accumulation and independent semver for the
publishable SDK packages. It cannot express the audience split or write a single product-facing
notes file — that rendering is domain-specific and small, so it lives in our own release step. The
core's version of record is `manifest.yml` (read at runtime); changesets simply drives the
`package.json` number the build injects into it.
